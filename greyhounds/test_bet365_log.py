"""Tests for bet365_log.py with a fake Supabase (table and Storage in memory).

    python3 -B greyhounds/test_bet365_log.py [rows.json]

rows.json: rows as the Edge Function's test saves them (bet365_log.test.ts rows.json), to export those instead
of the few made up here.
"""
import gzip
import json
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bet365_log  # noqa: E402

failures = 0


def check(what, ok, detail=""):
    global failures
    print("%s %s%s" % ("ok  " if ok else "FAIL", what, "" if ok else " %r" % (detail,)))
    failures += 0 if ok else 1


class FakeStore:
    """The parts of supa.Store the export uses."""

    def __init__(self, rows):
        self.rows = [dict(r) for r in rows]
        self.files = {}
        self.uploads = 0

    def get(self, table, params):
        days = sorted({r["day"] for r in self.rows if r["day"] < params["day"][3:]})
        return [{"day": d} for d in days[:1]]

    def get_all(self, table, params, order):
        day = dict(params)["day"][3:]
        return [dict(r) for r in self.rows if r["day"] == day]

    def delete(self, table, day, check_at):
        day, last = day[3:], check_at[4:]
        self.rows = [r for r in self.rows if not (r["day"] == day and r["check_at"] <= last)]

    def download(self, bucket, name, path):
        if name not in self.files:
            return False
        with open(path, "wb") as f:
            f.write(self.files[name])
        return True

    def upload(self, bucket, name, path, content_type):
        with open(path, "rb") as f:
            self.files[name] = f.read()
        self.uploads += 1

    def file_version(self, bucket, name):
        return "v%d" % self.uploads if name in self.files else None


def tick(day, check_at, race, trap, dog, odds, frac, **more):
    r = {"day": day, "check_at": check_at, "kind": "price", "mv_race_id": race, "trap": trap, "dog": dog,
         "race_id": None, "course": "Valley", "jump_at": "2026-12-10T18:29:00+00:00", "race_no": 3,
         "race_status": "open", "win_frac": frac, "win_odds": odds, "price_ts": "2026-12-10T09:00:10.1",
         "scratched": False, "suspended": False, "fav": False, "pos": None, "sp_frac": None, "sp_odds": None}
    r.update(more)
    return r


def file_rows(store, day):
    return bet365_log.from_gz(store.files[bet365_log.file_name(day)])


if len(sys.argv) > 1:
    with open(sys.argv[1]) as f:
        rows = json.load(f)
    store = FakeStore(rows)
    bet365_log.run(store, today="2026-12-11")
    got = file_rows(store, "2026-12-10")
    check("Edge Function rows: every one is in the file", len(got) == len(rows), (len(got), len(rows)))
    check("Edge Function rows: the table is empty after", not store.rows, len(store.rows))
    check("Edge Function rows: Valley's rows from before the picks get its race_id",
          all(r["race_id"] == "R100" for r in got if r["mv_race_id"] == "900001"))
    check("Edge Function rows: the Irish race stays unmatched", all(r["race_id"] == "" for r in got if r["mv_race_id"] == "900003"))
    print("columns:", ",".join(got[0].keys()))
    for r in got[:3] + [r for r in got if r["kind"] == "result"][:2]:
        print("  ", ",".join(r.values()))
    sys.exit(1 if failures else 0)

D, T = "2026-12-10", "2026-12-11"
rows = [
    tick(D, "2026-12-10T09:01:02+00:00", "900001", 1, "Dog One", 3, "2/1"),
    tick(D, "2026-12-10T09:01:02+00:00", "900001", 2, "Dog Two", 3.5, "5/2"),
    tick(D, "2026-12-10T09:16:02+00:00", "900001", 1, "Dog One", 2.75, "7/4", race_id="R100"),
    tick(D, "2026-12-10T09:16:02+00:00", "900001", 3, "Dog Three", 4, "3/1", race_id="R100", scratched=True),
    tick(D, "2026-12-10T18:31:02+00:00", "900001", 1, "Dog One", 2.75, "7/4", race_id="R100", kind="result", pos=2,
         race_status="result_final", sp_frac="7/4", sp_odds=2.75, fav=True),
    tick(D, "2026-12-10T18:31:02+00:00", "900001", 2, "Dog Two", 3.5, "5/2", race_id="R100", kind="result",
         race_status="result_final", sp_frac="5/2", sp_odds=3.5),  # saved before 11 Dec: a stand-in SP, unplaced
    tick(D, "2026-12-10T09:01:02+00:00", "900003", 1, "Irish One", 2.5, "6/4", course="Shelbourne Park"),
    tick(T, "2026-12-11T09:01:02+00:00", "900010", 1, "Today", 3, "2/1"),  # today's: stays in the table
]

# The midnight export: yesterday's rows to the file, then out of the table; today's stay.
store = FakeStore(rows)
bet365_log.run(store, today=T)
got = file_rows(store, D)
check("export: yesterday's 7 rows are in bet365/2026-12-10.csv.gz", len(got) == 7, len(got))
check("export: the columns", list(got[0].keys()) == bet365_log.COLUMNS, list(got[0].keys()))
check("export: yesterday's rows are gone from the table, today's stay",
      [r["day"] for r in store.rows] == [T], [r["day"] for r in store.rows])
check("export: nothing written for today", bet365_log.file_name(T) not in store.files)
check("export: in check order", [r["check_at"] for r in got] == sorted(r["check_at"] for r in got))
first = [r for r in got if r["mv_race_id"] == "900001" and r["check_at"].endswith("09:01:02")]
check("export: rows from before the race was matched get its race_id", all(r["race_id"] == "R100" for r in first), first)
check("export: an unmatched race has no race_id", all(r["race_id"] == "" for r in got if r["mv_race_id"] == "900003"))
res = [r for r in got if r["kind"] == "result" and r["trap"] == "1"][0]
check("export: a result row", (res["pos"], res["sp_frac"], res["sp_odds"], res["fav"]) == ("2", "7/4", "2.75", "1"), res)
old = [r for r in got if r["kind"] == "result" and r["trap"] == "2"][0]
check("export: an unplaced dog's old stand-in SP is blanked, its last price kept",
      (old["pos"], old["sp_frac"], old["sp_odds"], old["win_frac"]) == ("", "", "", "5/2"), old)
scr = [r for r in got if r["trap"] == "3"][0]
check("export: flags as 1/0", (scr["scratched"], scr["suspended"]) == ("1", "0"), scr)
check("export: whole odds without .0", [r["win_odds"] for r in got if r["trap"] == "1"][0] == "3")
check("export: times in UK time", got[0]["check_at"] == "2026-12-10 09:01:02" and got[0]["jump"] == "2026-12-10 18:29", got[0])
summer = bet365_log.uk_time("2026-06-10T08:01:02+00:00", "%Y-%m-%d %H:%M:%S")
check("export: in summer, UK time is an hour on", summer == "2026-06-10 09:01:02", summer)
check("export: the file is gzipped CSV", gzip.decompress(store.files[bet365_log.file_name(D)]).startswith(b"check_at,kind,"))

# A second export with fewer rows (two of the day's rows back in the table): the file isn't replaced or shrunk.
uploads = store.uploads
store.rows += [rows[0], rows[2]]
bet365_log.run(store, today=T)
check("second export, fewer rows: the file isn't replaced", store.uploads == uploads, store.uploads - uploads)
check("second export, fewer rows: the file still has 7 rows", len(file_rows(store, D)) == 7, len(file_rows(store, D)))
check("second export, fewer rows: those rows are removed from the table", [r["day"] for r in store.rows] == [T])

# A late row for the same day: the file gets it and keeps the rest.
store.rows.append(tick(D, "2026-12-10T22:46:02+00:00", "900003", 2, "Irish Two", 2.75, "7/4", course="Shelbourne Park"))
bet365_log.run(store, today=T)
check("a late row: the file is replaced with 8 rows", len(file_rows(store, D)) == 8 and store.uploads == uploads + 1,
      len(file_rows(store, D)))

# Nothing left to write: no calls, no changes.
bet365_log.run(store, today=T)
check("nothing to write: the file isn't touched", store.uploads == uploads + 1)

print("all passed" if not failures else "%d failed" % failures)
sys.exit(1 if failures else 0)
