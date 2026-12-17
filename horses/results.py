"""RESULTS: the horses price log's morning job (Phase 1 of ~/horses/HORSES_SPEC.md). Paper only.

    python horses/results.py                 # yesterday, and any of the 5 days before still missing something
    python horses/results.py --day 2026-12-13
    python horses/results.py --today         # today's races that are over, so the picks settle soon after

For each day's races in horse_races (saved by the horses Edge Function), it adds to horse_results:
  * Sporting Life: finishing position (or PU, F, UR, NR ...), bookmakers' SP, favourite, the in-running comment.
    The race's full name, class and going go on horse_races.
  * Betfair's free daily price files (the file dated D+1 holds day D): BSP for the win and place markets,
    morningwap (the average price matched before 11am, the model's input) and who won and placed.
It also keeps the raw files in Storage (bucket 'horses': raw_sl/..., betfair/...) for the model's history
(horses/history.py), including the results of GB jumps races Betfair didn't list. Betfair's file rows match our races by market and selection id, else by date, name and the
nearest off time within 75 minutes; Sporting Life's by course and off time, then horse name (then saddlecloth).

Run by .github/workflows/horses.yml, started by pg_cron (supabase/horses_jobs_timer.sql): at 07:10 and 09:40 UTC
for the days before, and every 30 minutes from 12:10 to 21:40 UTC with --today. Betfair's files for a day are only
out the next morning, so --today does Sporting Life alone. Safe to run again: a day is only fetched until it's
complete. Needs SUPABASE_URL and SUPABASE_SECRET_KEY, and curl_cffi (Sporting Life refuses plain
requests). Logs show counts only: the run logs are public.
"""
import argparse
import csv
import gzip
import io
import json
import os
import random
import re
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "greyhounds"))  # after ours: it has a history.py and settle.py too
import supa  # noqa: E402  (the greyhound job's Supabase helper)

UK = ZoneInfo("Europe/London")
SL = "https://www.sportinglife.com"
BF = "https://promo.betfair.com/betfairsp/prices/dwbfprices{kind}{d}.csv"
BUCKET = "horses"
ON_GITHUB = bool(os.environ.get("GITHUB_ACTIONS"))  # Betfair refuses GitHub's servers: its files come from Storage
LOOK_BACK_DAYS = 5
MATCH_MIN = 10        # a Sporting Life race is ours if it's at the same course within this many minutes
OVER_MIN = 10         # --today: a race is looked for this many minutes after its off
BF_NAME_MIN = 75      # Betfair file rows matched by name: within this many minutes of the off
GB = {"England", "Scotland", "Wales"}
JUMPS = re.compile(r"hurdle|chase|national hunt|\bnh\b|bumper|n\.?h\.? flat|steeplechase", re.I)
NEXT = re.compile(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
HREF = re.compile(r'href="(/racing/results/\d{4}-\d{2}-\d{2}/[^/"#]+/(\d+)/[^"#]*)"')
FELL = {"PulledUp": "PU", "Fell": "F", "UnseatedRider": "UR", "BroughtDown": "BD", "RefusedToRace": "RR",
        "Refused": "REF", "RanOut": "RO", "CarriedOut": "CO", "SlippedUp": "SU", "Disqualified": "DSQ"}


def norm(s):
    """'Kauto Star (FR)' -> 'kautostar'. As ~/horses/live/build_bf.py."""
    s = str(s or "").lower()
    s = re.sub(r"\s*\((?:[a-z]{2,3})\)\s*$", "", s)
    s = re.sub(r"^\d+\.\s*", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def same_place(a, b):
    x, y = norm(a).removeprefix("the"), norm(b).removeprefix("the")
    return len(x) >= 3 and len(y) >= 3 and (x.startswith(y[:6]) or y.startswith(x[:6]))


def frac_to_dec(s):
    s = (s or "").strip().upper().rstrip("FJC").strip()
    if s in ("EVS", "EVENS", "EVEN"):
        return 2.0
    m = re.match(r"(\d+)/(\d+)", s)
    return round(1 + int(m.group(1)) / int(m.group(2)), 4) if m else None


def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x else None


def utc(s):
    return datetime.fromisoformat(str(s).replace("Z", "+00:00"))


class Web:
    """Paced requests that look like a browser (curl_cffi). A refusal waits and retries with a fresh session."""

    def __init__(self, delay=2.0):
        from curl_cffi import Session
        self._Session = Session
        self.delay = delay
        self.s = Session(impersonate="chrome")

    def get(self, url, tries=3):
        for attempt in range(1, tries + 1):
            time.sleep(self.delay + random.uniform(0, self.delay / 2))
            try:
                r = self.s.get(url, timeout=30)
            except Exception:
                time.sleep(5 * attempt)
                continue
            if r.status_code in (403, 406, 429, 503) and attempt < tries:
                time.sleep(20 * attempt)
                self.s = self._Session(impersonate=random.choice(["chrome", "safari", "edge"]))
                continue
            return r.status_code, r.content
        return None, b""


# ---- Betfair's daily files

def bf_rows(content, day):
    """The file's rows for `day` (its event_dt is dd-mm-yyyy HH:MM)."""
    out = []
    text = content.decode("utf-8", "replace")
    for r in csv.DictReader(io.StringIO(text)):
        r = {k.strip().lower(): (v or "").strip() for k, v in r.items() if k}
        try:
            dt = datetime.strptime(r.get("event_dt", ""), "%d-%m-%Y %H:%M")
        except ValueError:
            continue
        if dt.date() == day:
            r["_dt"] = dt.replace(tzinfo=timezone.utc)
            out.append(r)
    return out


def match_file(rows, races, runners, market_of):
    """{(race_id, selection_id): file row}: by market and selection id, else by name and nearest off time."""
    by_id = {(r.get("event_id"), r.get("selection_id")): r for r in rows}
    out = {}
    for x in runners:
        race = races.get(x["race_id"])
        market = market_of(race) if race else None
        if not market:
            continue
        hit = by_id.get((market.removeprefix("1."), x["selection_id"]))
        if hit is None:
            off = utc(race["off_at"])
            near = [r for r in rows if norm(r.get("selection_name")) == norm(x["horse"])
                    and abs((r["_dt"] - off).total_seconds()) <= BF_NAME_MIN * 60]
            near.sort(key=lambda r: abs((r["_dt"] - off).total_seconds()))
            hit = near[0] if near else None
        if hit is not None:
            out[(x["race_id"], x["selection_id"])] = hit
    return out


def stored_file(store, name):
    """A file in our Storage bucket, or None."""
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "file")
        if not store.download(BUCKET, name, path):
            return None
        with open(path, "rb") as f:
            return f.read()


def betfair_files(store, web, day, races, runners, now):
    """Win and place files for `day`. Returns (rows saved, races still without a match, whether the files were
    there). The horses Edge Function saves them to Storage from 06:00 (Betfair blocks GitHub's US servers, so
    asking Betfair from here never worked: until 18 Dec 2026 no file was ever read). Off GitHub, a file not in
    Storage yet is asked of Betfair and kept. A file only counts when it holds rows for `day`: anything else (not
    written yet, or a page that isn't the file) is "not in yet", saved nowhere, and looked for again. A race is only
    marked done once the win file matched one of its runners, so a day can't be closed with no Betfair SPs in it."""
    d = (day + timedelta(days=1)).strftime("%d%m%Y")
    got, fresh = {}, {}
    for kind in ("win", "place"):
        name = "betfair/dwbfpricesuk%s_%s.csv" % (kind, d)
        content = stored_file(store, name)
        if content is None or not bf_rows(content, day):
            if ON_GITHUB:
                return 0, len(races), False
            status, content = web.get(BF.format(kind="uk" + kind, d=d))
            if status != 200 or len(content) < 200:
                return 0, len(races), False
            fresh[name] = content
        got[kind] = bf_rows(content, day)
        if not got[kind]:
            return 0, len(races), False
    for name, content in fresh.items():
        save_file(store, name, content, "text/csv")
    stamp = now.isoformat()
    win = match_file(got["win"], races, runners, lambda r: r["race_id"])
    rows = [{"race_id": k[0], "selection_id": k[1], "bf_file_bsp": num(r.get("bsp")), "morningwap": num(r.get("morningwap")),
             "bf_won": r.get("win_lose") == "1", "file_at": stamp} for k, r in win.items()]
    plc = match_file(got["place"], races, runners, lambda r: r.get("place_market_id"))
    prow = [{"race_id": k[0], "selection_id": k[1], "bf_file_place_bsp": num(r.get("bsp")), "bf_placed": r.get("win_lose") == "1"}
            for k, r in plc.items()]
    store.upsert("horse_results", rows, "race_id,selection_id")
    store.upsert("horse_results", prow, "race_id,selection_id")
    matched = sorted({k[0] for k in win})
    if matched:
        store._call("PATCH", "/rest/v1/horse_races", {"race_id": supa.in_list(matched)}, {"file_done_at": stamp},
                    {"Prefer": "return=minimal"})
    return len(rows), len(races) - len(matched), True


# ---- Sporting Life

def next_data(content):
    m = NEXT.search(content.decode("utf-8", "replace"))
    return json.loads(m.group(1)) if m else None


def sl_day(content):
    """GB jumps races on Sporting Life's results page for a day."""
    nd = next_data(content)
    if nd is None:
        return None
    hrefs = {rid: href for href, rid in HREF.findall(content.decode("utf-8", "replace"))}
    out = []
    for m in (nd.get("props", {}).get("pageProps", {}).get("meetings") or []):
        ms = m.get("meeting_summary") or {}
        course = ms.get("course") or {}
        if (course.get("country") or {}).get("long_name") not in GB:
            continue
        for r in m.get("races") or []:
            name = r.get("name") or ""
            if not JUMPS.search(name):
                continue
            rid = str((r.get("race_summary_reference") or {}).get("id"))
            slug = lambda s: re.sub(r"[^a-z0-9]+", "-", (s or "").lower().replace("'", "")).strip("-")
            out.append({"race_id": rid, "time": r.get("time"), "course": r.get("course_name") or course.get("name"),
                        "name": name, "abandoned": bool(ms.get("abandoned")),
                        "href": hrefs.get(rid) or "/racing/results/%s/%s/%s/%s" % (r.get("date"), slug(r.get("course_name") or course.get("name")), rid, slug(name))})
    return out


def match_races(sl, races):
    """{our race_id: Sporting Life race}: same course, off within MATCH_MIN minutes, one each way."""
    out, claims = {}, {}
    for r in races.values():
        off = utc(r["off_at"]).astimezone(UK)
        mins = off.hour * 60 + off.minute

        def gap(x):
            t = re.match(r"(\d+):(\d+)", x.get("time") or "")
            return abs(int(t.group(1)) * 60 + int(t.group(2)) - mins) if t else 9999
        hit = [x for x in sl if same_place(x["course"], r["course"]) and gap(x) <= MATCH_MIN]
        if len(hit) == 1:
            out[r["race_id"]] = hit[0]
            claims[hit[0]["race_id"]] = claims.get(hit[0]["race_id"], 0) + 1
    return {k: v for k, v in out.items() if claims[v["race_id"]] == 1}


def match_rides(rides, ours):
    """{selection_id: ride}: by name, then by saddlecloth once at least half matched by name."""
    out, used = {}, set()
    for x in ours:
        hit = [i for i, y in enumerate(rides) if norm((y.get("horse") or {}).get("name")) == norm(x["horse"])]
        if len(hit) == 1 and hit[0] not in used:
            out[x["selection_id"]] = rides[hit[0]]
            used.add(hit[0])
    if len(out) * 2 >= len(ours):
        for x in ours:
            if x["selection_id"] in out or x.get("cloth") is None:
                continue
            hit = [i for i, y in enumerate(rides) if i not in used and y.get("cloth_number") == x["cloth"]]
            if len(hit) == 1:
                out[x["selection_id"]] = rides[hit[0]]
                used.add(hit[0])
    return out


def resulted(race):
    return any((y.get("finish_position") or 0) > 0 for y in race.get("rides") or [])


def ride_row(race_id, x, y, stamp):
    status = y.get("ride_status") or ""
    pos = y.get("finish_position") or None
    why = (y.get("casualty") or {}).get("reason")
    if status in ("NONRUNNER", "WITHDRAWN"):
        text = "NR"
    elif why:
        text = FELL.get(why, why)
    else:
        text = str(pos) if pos else None
    sp_frac = (y.get("betting") or {}).get("current_odds") if status not in ("NONRUNNER", "WITHDRAWN") else None
    return {"race_id": race_id, "selection_id": x["selection_id"], "horse": x["horse"], "pos": pos if status == "RUNNER" else None,
            "pos_text": text, "sp_frac": sp_frac, "sp": frac_to_dec(sp_frac), "fav": bool((y.get("betting") or {}).get("favourite")),
            "comment": y.get("ride_description"), "sl_at": stamp}


def waiting(races, now, today):
    """The races still without Sporting Life's result; with `today`, only those that went off OVER_MIN ago."""
    out = {k: r for k, r in races.items() if not r.get("sl_done_at")}
    if today:
        out = {k: r for k, r in out.items() if utc(r["off_at"]) <= now - timedelta(minutes=OVER_MIN)}
    return out


def sporting_life(store, web, day, races, runners, now, today=False):
    """Positions and SPs for the day's races. Returns (races done, races still to come).
    today: only the races that are over, and not the other GB jumps races (the morning run keeps those)."""
    status, content = web.get("%s/racing/results/%s" % (SL, day.isoformat()))
    if status != 200:
        raise RuntimeError("Sporting Life's results page said %s" % status)
    sl = sl_day(content)
    if sl is None:
        raise RuntimeError("Sporting Life's results page had no data")
    save_file(store, "raw_sl/days/%s.json" % day.isoformat(), json.dumps(sl).encode(), "application/json")
    todo = waiting(races, now, today)
    matched = match_races(sl, todo)
    stamp = now.isoformat()
    done = 0
    for race_id, x in matched.items():
        ours = [r for r in runners if r["race_id"] == race_id]
        if x["abandoned"]:
            patch_race(store, race_id, {"sl_race_id": x["race_id"], "sl_name": x["name"], "sl_done_at": stamp, "result_note": "abandoned (Sporting Life)"})
            done += 1
            continue
        status, content = web.get(SL + x["href"])
        nd = next_data(content) if status == 200 else None
        race = ((nd or {}).get("props", {}).get("pageProps", {}) or {}).get("race")
        if not race or not resulted(race):
            continue
        save_file(store, "raw_sl/races/%s/%s_%s.json.gz" % (day.year, day.isoformat(), x["race_id"]),
                  gzip.compress(json.dumps(race, separators=(",", ":")).encode()), "application/gzip")
        rides = match_rides(race.get("rides") or [], ours)
        rows = [ride_row(race_id, r, rides[r["selection_id"]], stamp) for r in ours if r["selection_id"] in rides]
        store.upsert("horse_results", rows, "race_id,selection_id")
        save_silks(store, silk_rows(race_id, rides, ours))
        nr = [{"race_id": race_id, "selection_id": r["selection_id"], "nonrunner": True} for r in rows if r["pos_text"] == "NR"]
        store.upsert("horse_results", nr, "race_id,selection_id")
        rs = race.get("race_summary") or {}
        field = sum(1 for y in race.get("rides") or [] if y.get("ride_status") == "RUNNER")
        patch = {"sl_race_id": x["race_id"], "sl_name": rs.get("name") or x["name"], "sl_class": str(rs.get("race_class") or "") or None,
                 "sl_going": rs.get("going"), "sl_done_at": stamp}
        if races[race_id].get("field_at_off") is None:
            patch["field_at_off"] = field
        patch_race(store, race_id, patch)
        done += 1
    if today:
        return done, len(todo) - done
    # The model's history wants every GB jumps race, so keep the results of races Betfair didn't list too.
    mine = {x["race_id"] for x in matched.values()} | {r.get("sl_race_id") for r in races.values()}
    for x in sl:
        name = "raw_sl/races/%s/%s_%s.json.gz" % (day.year, day.isoformat(), x["race_id"])
        if x["race_id"] in mine or x["abandoned"] or store.file_version(BUCKET, name) is not None:
            continue
        status, content = web.get(SL + x["href"])
        nd = next_data(content) if status == 200 else None
        race = ((nd or {}).get("props", {}).get("pageProps", {}) or {}).get("race")
        if race and resulted(race):
            save_file(store, name, gzip.compress(json.dumps(race, separators=(",", ":")).encode()), "application/gzip")
    return done, len(todo) - done


# ---- Supabase

SILKS = "https://www.sportinglife.com/images/silks/"   # + silk_filename: the page shows each horse's silk


def silk_rows(race_id, rides, ours):
    """horse_runners rows with each runner's silk (Sporting Life's silk_filename), for the rides matched to ours:
    rides = {selection_id: ride}, as match_rides gives."""
    horse = {r["selection_id"]: r["horse"] for r in ours}
    return [{"race_id": race_id, "selection_id": sel, "horse": horse[sel], "silk": y["silk_filename"]}
            for sel, y in rides.items() if sel in horse and y.get("silk_filename")]


def save_silks(store, rows):
    """The silks onto horse_runners. Never stops a job: False if the column isn't there yet."""
    if not rows:
        return True
    try:
        store.upsert("horse_runners", rows, "race_id,selection_id")
        return True
    except supa.Failed:
        print("Silks not saved: horse_runners has no silk column yet (supabase/migration_horses_silks.sql).")
        return False


def patch_race(store, race_id, patch):
    store._call("PATCH", "/rest/v1/horse_races", {"race_id": "eq." + race_id}, patch, {"Prefer": "return=minimal"})


def save_file(store, name, content, content_type):
    with tempfile.NamedTemporaryFile(delete=False) as f:
        f.write(content)
    try:
        store.upload(BUCKET, name, f.name, content_type)
    finally:
        os.unlink(f.name)


def day_races(store, day):
    races = store.get_all("horse_races", {"day": "eq." + day.isoformat(),
                                          "select": "race_id,day,off_at,course,place_market_id,field_at_off,sl_race_id,sl_done_at,file_done_at"}, "race_id")
    races = {r["race_id"]: r for r in races}
    runners = []
    ids = list(races)
    for i in range(0, len(ids), 50):
        runners += store.get_all("horse_runners", {"race_id": supa.in_list(ids[i:i + 50]), "select": "race_id,selection_id,horse,cloth"},
                                 "race_id,selection_id")
    return races, runners


def days_to_do(store, today):
    first = today - timedelta(days=LOOK_BACK_DAYS + 1)
    rows = store.get_all("horse_races", {"day": "gte." + first.isoformat(), "select": "race_id,day,sl_done_at,file_done_at"}, "race_id")
    days = {date.fromisoformat(r["day"]) for r in rows if (not r["sl_done_at"] or not r["file_done_at"])}
    return sorted(d for d in days if d < today)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--day", help="YYYY-MM-DD (default: yesterday and any unfinished day of the last %d)" % LOOK_BACK_DAYS)
    ap.add_argument("--today", action="store_true", help="today's races that are over (Sporting Life only)")
    args = ap.parse_args()
    store = supa.store()
    now = datetime.now(timezone.utc)
    today = now.astimezone(UK).date()
    days = [today] if args.today else [date.fromisoformat(args.day)] if args.day else days_to_do(store, today)
    if not days:
        print("Nothing to do: every day with races has its results.")
        return 0
    web = None
    failed = 0
    for day in days:
        races, runners = day_races(store, day)
        if not races:
            print("%s: no races of ours" % day)
            continue
        line = ["%s: %d races, %d runners" % (day, len(races), len(runners))]
        if args.today and not waiting(races, now, True):
            line.append("no race over and waiting for its result")
        elif waiting(races, now, False):
            web = web or Web()
            try:
                done, left = sporting_life(store, web, day, races, runners, now, args.today)
                line.append("Sporting Life %d in, %d to come" % (done, left))
            except Exception as e:
                failed += 1
                line.append("Sporting Life failed (%s)" % (e if isinstance(e, (RuntimeError, supa.Failed)) else type(e).__name__))
        # --day fetches the files again even if the day was marked done
        if not args.today and (args.day or any(not r.get("file_done_at") for r in races.values())):
            web = web or Web()
            try:
                n, left, ok = betfair_files(store, web, day, races, runners, now)
                line.append(("Betfair files: %d runners" % n + (", %d race%s not matched yet" % (left, "" if left == 1 else "s") if left else ""))
                            if ok else "Betfair files not in yet")
            except Exception as e:
                failed += 1
                line.append("Betfair files failed (%s)" % (e if isinstance(e, supa.Failed) else type(e).__name__))
        print("; ".join(line))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
