"""The bet365 log's daily files.

The Edge Function logs every UK and Irish runner's bet365 price at each quarter-hour check to the Supabase table
gh_bet365_ticks (see supabase/functions/greyhounds-betfair/bet365_log.ts). Once a day is over, the job's first
run writes that day's rows to Storage as one gzipped CSV, greyhounds/bet365/YYYY-MM-DD.csv.gz, then removes them
from the table. None of it goes in greyhounds.db, so it doesn't count towards the 45 MB limit.

A day's file is never made smaller: when one is already there, its rows and the table's are put together, and the
file is replaced only if that gives more rows. The file format is in greyhounds/README.md (bet365 log).
"""
import csv
import gzip
import io
import os
import tempfile
from datetime import date, datetime
from zoneinfo import ZoneInfo

UK = ZoneInfo("Europe/London")
TABLE = "gh_bet365_ticks"
BUCKET = "greyhounds"
MAX_DAYS = 7  # days written in one run at most (a missed week catches up over a few runs)

COLUMNS = ["check_at", "kind", "mv_race_id", "race_id", "course", "jump", "race_no", "race_status", "trap", "dog",
           "win_frac", "win_odds", "price_ts", "scratched", "suspended", "fav", "pos", "sp_frac", "sp_odds"]
KEY = ("check_at", "mv_race_id", "kind", "trap", "dog")  # one row per runner per check


def file_name(day):
    return "bet365/%s.csv.gz" % day


def uk_time(value, fmt):
    """A Supabase timestamp -> UK time as text ('' when there's none)."""
    if not value:
        return ""
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UK).strftime(fmt)


def number(v):
    if v is None or v == "":
        return ""
    v = float(v)
    return str(int(v)) if v.is_integer() else repr(v)


def csv_row(r):
    """A gh_bet365_ticks row -> the file's columns, all text. An SP is only ever bet365's own, from a placing:
    rows saved before 11 Dec 2026 gave a dog that wasn't placed its last price instead, so those are blanked."""
    flag = lambda v: "1" if v else "0"
    text = lambda v: "" if v is None else str(v)
    real_sp = r.get("pos") is not None
    return {
        "check_at": uk_time(r["check_at"], "%Y-%m-%d %H:%M:%S"), "kind": r["kind"], "mv_race_id": text(r["mv_race_id"]),
        "race_id": text(r.get("race_id")), "course": text(r.get("course")),
        "jump": uk_time(r.get("jump_at"), "%Y-%m-%d %H:%M"), "race_no": number(r.get("race_no")),
        "race_status": text(r.get("race_status")), "trap": number(r["trap"]), "dog": text(r.get("dog")),
        "win_frac": text(r.get("win_frac")), "win_odds": number(r.get("win_odds")), "price_ts": text(r.get("price_ts")),
        "scratched": flag(r.get("scratched")), "suspended": flag(r.get("suspended")), "fav": flag(r.get("fav")),
        "pos": number(r.get("pos")), "sp_frac": text(r.get("sp_frac")) if real_sp else "",
        "sp_odds": number(r.get("sp_odds")) if real_sp else "",
    }


def fill_race_ids(rows):
    """A race matched to one of ours at any check gets that race_id on every row, so its early rows (before the
    morning's picks, say) join too. A race matched to two different ones of ours is left as it was."""
    ids = {}
    for r in rows:
        if r.get("race_id"):
            ids.setdefault(r["mv_race_id"], set()).add(r["race_id"])
    for r in rows:
        found = ids.get(r["mv_race_id"])
        if not r.get("race_id") and found and len(found) == 1:
            r["race_id"] = next(iter(found))
    return rows


def to_gz(rows):
    out = io.StringIO()
    w = csv.DictWriter(out, COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    return gzip.compress(out.getvalue().encode("utf-8"), mtime=0)


def from_gz(data):
    return list(csv.DictReader(io.StringIO(gzip.decompress(data).decode("utf-8"))))


def merge(old, new):
    """Every row of both, once each (by runner and check), in check order."""
    rows = {}
    for r in old + new:
        rows.setdefault(tuple(r[k] for k in KEY), r)
    order = lambda r: (r["check_at"], r["jump"], r["mv_race_id"], r["kind"], int(r["trap"] or 0), r["dog"])
    return sorted(rows.values(), key=order)


def write_day(store, day, tmp):
    """Writes one day's file and removes its rows from the table. Returns (rows in the table, rows in the file
    before, rows in the file now)."""
    rows = store.get_all(TABLE, [("select", "*"), ("day", "eq." + day)], "mv_race_id,kind,trap,dog,check_at")
    if not rows:
        return 0, 0, 0
    new = [csv_row(r) for r in fill_race_ids(rows)]
    name = file_name(day)
    path = os.path.join(tmp, day + ".csv.gz")
    old = []
    if store.download(BUCKET, name, path):
        with open(path, "rb") as f:
            old = from_gz(f.read())
    rows_now = merge(old, new)
    if len(rows_now) > len(old):
        with open(path, "wb") as f:
            f.write(to_gz(rows_now))
        store.upload(BUCKET, name, path, "application/gzip")
        if store.file_version(BUCKET, name) is None:
            raise RuntimeError("the day's file didn't save")
    # Only the rows just read: a past day gets no more, but this keeps it to what's in the file.
    last = max(r["check_at"] for r in rows)
    store.delete(TABLE, day="eq." + day, check_at="lte." + last)
    return len(rows), len(old), max(len(rows_now), len(old))


def run(store, today=None):
    """Writes every finished day still in the table (the first run after midnight does yesterday). Counts only."""
    today = today or date.today().isoformat()
    with tempfile.TemporaryDirectory() as tmp:
        for _ in range(MAX_DAYS):
            left = store.get(TABLE, {"select": "day", "day": "lt." + today, "order": "day", "limit": 1})
            if not left:
                break
            day = left[0]["day"]
            n, before, now = write_day(store, day, tmp)
            print("bet365 log: %s written, %d row%s from the table, the file has %d%s." % (
                day, n, "" if n == 1 else "s", now, "" if not before else " (it had %d)" % before))
        else:
            print("bet365 log: more days to write next run.")
