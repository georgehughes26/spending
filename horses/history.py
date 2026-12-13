"""HISTORY: the model's race history in Storage (model/history), a day added each morning (Phase 2 of
~/horses/HORSES_SPEC.md). Paper only.

    python horses/history.py                  # yesterday, and any recent day not yet complete
    python horses/history.py --day 2026-12-13

For each day it reads what horses/results.py keeps in Storage: Sporting Life's list of the day's GB jumps races
(raw_sl/days), each race's result (raw_sl/races) and Betfair's daily win file (betfair/). It parses them as the
research code does (model/build_db.py, model/build_bf.py) and replaces the day's rows in races.parquet and
runners_bf.parquet. A day is complete once every race that wasn't abandoned and Betfair's file are in; days.json
says which are. Days up to the seed's last day (seed_through) are never touched.
The picks build the features from these files each time (horses/picks.py); the monthly job trains on them.

Run by .github/workflows/horses.yml after horses/results.py. The history comes from GitHub's cache when Storage's
copy hasn't changed (horses/stored.py). Needs pandas and pyarrow. Logs show counts only.
"""
import argparse
import gzip
import json
import os
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "model"))
sys.path.insert(0, str(HERE))
sys.path.append(str(HERE / ".." / "greyhounds"))  # after ours: it has a history.py and settle.py too
import stored  # noqa: E402
import supa  # noqa: E402

UK = ZoneInfo("Europe/London")
BUCKET = "horses"
HISTORY = "model/history"
LOOK_BACK_DAYS = 6
MAX_GAP_DAYS = 30


def race_file(day, sl_id):
    return "raw_sl/races/%s/%s_%s.json.gz" % (day.year, day.isoformat(), sl_id)


def bf_file(day):
    return "betfair/dwbfpricesukwin_%s.csv" % (day + timedelta(days=1)).strftime("%d%m%Y")


def day_rows(fetch, day, templates):
    """One day's (races, runners_bf, status) from the stored files, or None if Sporting Life's list isn't there.
    fetch(name) -> bytes or None; templates: the history's (races, runners), for their columns and types."""
    import pandas as pd
    import build_bf
    import build_db
    listing = fetch("raw_sl/days/%s.json" % day.isoformat())
    if listing is None:
        return None
    want = [x for x in json.loads(listing) if not x.get("abandoned")]
    races, runners = [], []
    for x in want:
        content = fetch(race_file(day, x["race_id"]))
        if content is None:
            continue
        race, rows = build_db.parse_race(json.loads(gzip.decompress(content)))
        races.append(race)
        runners += rows
    R, U = pd.DataFrame(races), pd.DataFrame(runners)
    content = fetch(bf_file(day))
    if len(U) and content is not None:
        with tempfile.NamedTemporaryFile(suffix=".csv", delete=False) as f:
            f.write(content)
        try:
            B = build_bf.read_files([f.name])
        finally:
            os.unlink(f.name)
        U, _ = build_bf.match(R, U, B)
    from frames import shaped
    R, U = shaped(R, templates[0]), shaped(U, templates[1])
    status = dict(races=len(want), saved=len(races), betfair=content is not None,
                  runners_priced=int(U.morningwap.notna().sum()) if len(U) else 0)
    status["complete"] = status["betfair"] and status["saved"] == status["races"]
    return R, U, status


def merge(R_hist, U_hist, day, R_day, U_day):
    """The history with `day`'s rows replaced."""
    import pandas as pd
    old = set(R_hist.race_id[R_hist.date == day.isoformat()]) | set(R_day.race_id if len(R_day) else [])
    R = pd.concat([R_hist[~R_hist.race_id.isin(old)], R_day], ignore_index=True)
    U = pd.concat([U_hist[~U_hist.race_id.isin(old)], U_day], ignore_index=True) if len(U_day) else \
        U_hist[~U_hist.race_id.isin(old)]
    return R.sort_values(["date", "time", "race_id"]).reset_index(drop=True), U.reset_index(drop=True)


def days_to_do(manifest, today, last_day):
    """Days after the seed: yesterday, the last few not complete, and any gap since the history's last day."""
    seed = date.fromisoformat(manifest["seed_through"])
    first = max(seed + timedelta(days=1), min(last_day + timedelta(days=1), today - timedelta(days=LOOK_BACK_DAYS)),
                today - timedelta(days=MAX_GAP_DAYS))
    days = []
    d = first
    while d < today:
        if not (manifest["days"].get(d.isoformat()) or {}).get("complete"):
            days.append(d)
        d += timedelta(days=1)
    return days


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--day", help="YYYY-MM-DD: just this day, again")
    args = ap.parse_args()
    import pandas as pd
    store = supa.store()
    work = Path(tempfile.mkdtemp())
    have = {n: stored.get(store, "%s/%s" % (HISTORY, n)) for n in ("races.parquet", "runners_bf.parquet", "days.json")}
    if None in have.values():
        print("Storage has no %s yet, so nothing to add to: upload the seed (horses/README.md)." % HISTORY)
        return 0
    manifest = json.loads(have["days.json"].read_text())
    manifest.setdefault("days", {})
    R_hist = pd.read_parquet(have["races.parquet"])
    U_hist = pd.read_parquet(have["runners_bf.parquet"])
    today = datetime.now(timezone.utc).astimezone(UK).date()
    last_day = date.fromisoformat(max(R_hist.date))
    days = [date.fromisoformat(args.day)] if args.day else days_to_do(manifest, today, last_day)

    def fetch(name):
        p = work / "f"
        return p.read_bytes() if store.download(BUCKET, name, str(p)) else None

    changed = 0
    for day in days:
        if day <= date.fromisoformat(manifest["seed_through"]):
            print("%s: part of the seed, left alone" % day)
            continue
        got = day_rows(fetch, day, (R_hist, U_hist))
        if got is None:
            print("%s: no Sporting Life list in Storage yet" % day)
            continue
        R_day, U_day, status = got
        if not status["saved"]:
            print("%s: %d races listed, none saved yet" % (day, status["races"]))
            continue
        R_hist, U_hist = merge(R_hist, U_hist, day, R_day, U_day)
        manifest["days"][day.isoformat()] = dict(status, at=datetime.now(timezone.utc).isoformat())
        changed += 1
        print("%s: %d of %d races, %d runners (%d with a Betfair morning price)%s" % (
            day, status["saved"], status["races"], len(U_day), status["runners_priced"],
            "" if status["betfair"] else ", Betfair's file not in yet"))
    if not changed:
        print("History unchanged: %d races to %s." % (len(R_hist), max(R_hist.date)))
        return 0
    R_hist.to_parquet(work / "races.parquet")
    U_hist.to_parquet(work / "runners_bf.parquet")
    (work / "days.json").write_text(json.dumps(manifest, indent=1, sort_keys=True))
    for n in ("races.parquet", "runners_bf.parquet", "days.json"):   # days.json last: it says what's in
        stored.put(store, "%s/%s" % (HISTORY, n), work / n,
                   "application/json" if n.endswith(".json") else "application/octet-stream")
    print("History saved: %d races to %s." % (len(R_hist), max(R_hist.date)))
    return 0


if __name__ == "__main__":
    try:
        rc = main()
    finally:
        stored.report()
    sys.exit(rc)
