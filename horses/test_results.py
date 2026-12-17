"""Tests for results.py, offline: a fake Supabase, and real saved pages and files from ~/horses (read only):
Sporting Life's results page for 6 Dec 2026 and its Huntingdon 15:00 race, and Betfair's daily files for the day.

    python3 -B horses/test_results.py
"""
import csv
import gzip
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import results  # noqa: E402
import supa  # noqa: E402

H = os.path.expanduser("~/horses")
DAY_PAGE = os.path.join(H, "samples/sportinglife_results_2026-12-06.html")
RACE_PAGE = os.path.join(H, "samples/sportinglife_race_951949.html")
WIN = os.path.join(H, "raw/betfair/dwbfpricesukwin_07122026.csv")
PLACE = os.path.join(H, "raw/betfair/dwbfpricesukplace_07122026.csv")

fails = 0


def check(what, ok, detail=""):
    global fails
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else " %r" % (detail,)))
    if not ok:
        fails += 1


for f in (DAY_PAGE, RACE_PAGE, WIN, PLACE):
    if not os.path.exists(f):
        sys.exit("missing %s" % f)


def read(path):
    with open(path, "rb") as f:
        return f.read()


# ---- our race: Huntingdon 15:00 on 6 Dec, as the Edge Function would have saved it from Betfair
def rows(path):
    with open(path, newline="") as f:
        return [{k.lower(): v for k, v in r.items()} for r in csv.DictReader(f)]


win = [r for r in rows(WIN) if r["menu_hint"].startswith("Hunt") and r["event_dt"] == "06-12-2026 15:00"]
plc = [r for r in rows(PLACE) if r["menu_hint"].startswith("Hunt") and r["event_dt"] == "06-12-2026 15:00"]
assert win and plc, "Huntingdon 15:00 not in the files"
RACE = "1." + win[0]["event_id"]


class FakeStore(supa.Store):
    def __init__(self):
        self.t = {"horse_races": [], "horse_runners": [], "horse_results": []}
        self.files = {}

    def get_all(self, table, params, order):
        out = list(self.t[table])
        for k, v in (params.items() if isinstance(params, dict) else params):
            if k in ("select", "order", "limit", "offset"):
                continue
            op, _, val = v.partition(".")
            if op == "eq":
                out = [r for r in out if str(r.get(k)) == val]
            elif op == "gte":
                out = [r for r in out if str(r.get(k)) >= val]
            elif op == "in":
                vals = [x.strip('"') for x in val.strip("()").split(",")]
                out = [r for r in out if str(r.get(k)) in vals]
        return [dict(r) for r in out]

    def upsert(self, table, rows, on_conflict):
        if rows:
            keys = {tuple(sorted(r)) for r in rows}
            assert len(keys) == 1, "PostgREST needs every row in a batch to have the same keys"
        keys = on_conflict.split(",")
        for r in rows:
            hit = next((x for x in self.t[table] if all(x.get(k) == r[k] for k in keys)), None)
            if hit:
                hit.update(r)
            else:
                self.t[table].append(dict(r))

    def _call(self, method, path, params=None, body=None, headers=None, ok=()):
        assert method == "PATCH" and path == "/rest/v1/horse_races", (method, path)
        (k, v), = params.items()
        op, _, val = v.partition(".")
        vals = [val] if op == "eq" else [x.strip('"') for x in val.strip("()").split(",")]
        for r in self.t["horse_races"]:
            if r[k] in vals:
                r.update(body)
        return 204, {}, b""

    def upload(self, bucket, name, path, content_type="application/octet-stream"):
        self.files[(bucket, name)] = read(path)

    def file_version(self, bucket, name):
        return "v1" if (bucket, name) in self.files else None

    def download(self, bucket, name, path):
        if (bucket, name) not in self.files:
            return False
        with open(path, "wb") as f:
            f.write(self.files[(bucket, name)])
        return True


store = FakeStore()
store.t["horse_races"] = [
    {"race_id": RACE, "day": "2026-12-06", "off_at": "2026-12-06T15:00:00+00:00", "course": "Huntingdon", "place_market_id": "1." + plc[0]["event_id"],
     "field_at_off": None, "sl_done_at": None, "file_done_at": None},
    # a race Sporting Life has no page for in the samples: stays to come
    {"race_id": "1.999", "day": "2026-12-06", "off_at": "2026-12-06T15:35:00+00:00", "course": "Huntingdon", "place_market_id": None,
     "field_at_off": 4, "sl_done_at": None, "file_done_at": None},
]
store.t["horse_runners"] = [{"race_id": RACE, "selection_id": r["selection_id"], "horse": r["selection_name"], "cloth": None} for r in win]
store.t["horse_runners"].append({"race_id": RACE, "selection_id": "777", "horse": "Not In Race", "cloth": None})

calls = []


class FakeWeb:
    def __init__(self, *a, **k):
        pass

    def get(self, url, tries=3):
        calls.append(url)
        if url.endswith("/racing/results/2026-12-06"):
            return 200, read(DAY_PAGE)
        if "/951949/" in url:
            return 200, read(RACE_PAGE)
        if url.endswith("dwbfpricesukwin07122026.csv"):
            return 200, read(WIN)
        if url.endswith("dwbfpricesukplace07122026.csv"):
            return 200, read(PLACE)
        return 404, b""


results.Web = FakeWeb
supa._store = store
sys.argv = ["results.py", "--day", "2026-12-06"]
out = results.main()
check("the run worked", out == 0, out)

res = {r["selection_id"]: r for r in store.t["horse_results"] if r["race_id"] == RACE}
race = json.loads(re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', read(RACE_PAGE).decode(), re.S).group(1))["props"]["pageProps"]["race"]
winner = next(y for y in race["rides"] if y["finish_position"] == 1)
wsel = next(r["selection_id"] for r in win if results.norm(r["selection_name"]) == results.norm(winner["horse"]["name"]))
w = res[wsel]
check("winner: position, SP, favourite, comment", w["pos"] == 1 and w["pos_text"] == "1" and w["sp_frac"] == winner["betting"]["current_odds"] and
      abs(w["sp"] - results.frac_to_dec(winner["betting"]["current_odds"])) < 1e-9 and w["fav"] is True and w["comment"], w)
check("every ride matched by name", sum(1 for r in res.values() if r.get("sl_at")) == len(race["rides"]), len(res))
check("a horse not in the race: no Sporting Life row", "777" not in res or not res["777"].get("sl_at"))
silks = {r["selection_id"]: r.get("silk") for r in store.t["horse_runners"] if r["race_id"] == RACE}
check("silks: each runner's from the race page, kept with its cloth number", silks[wsel] == winner["silk_filename"]
      and sum(1 for v in silks.values() if v) == len(race["rides"]) and silks["777"] is None
      and all("cloth" in r for r in store.t["horse_runners"]), silks)
fw = next(r for r in win if r["selection_id"] == wsel)
check("Betfair file: BSP, morning WAP, won", w["bf_file_bsp"] == float(fw["bsp"]) and w["morningwap"] == float(fw["morningwap"]) and w["bf_won"] is True, w)
placed = [r["selection_id"] for r in plc if r["win_lose"] == "1"]
check("Betfair place file: placed and place BSP", placed and all(res[s]["bf_placed"] is True and res[s]["bf_file_place_bsp"] for s in placed), placed)
r0 = store.t["horse_races"][0]
check("race done: Sporting Life and files", r0["sl_done_at"] and r0["file_done_at"] and r0["sl_race_id"] == "951949" and r0["sl_class"] and r0["field_at_off"] == 6, r0)
check("race with no Sporting Life page and no Betfair row: both still to come",
      store.t["horse_races"][1]["sl_done_at"] is None and store.t["horse_races"][1]["file_done_at"] is None, store.t["horse_races"][1])
names = sorted(n for _, n in store.files)
check("raw files kept", names == ["betfair/dwbfpricesukplace_07122026.csv", "betfair/dwbfpricesukwin_07122026.csv",
                                  "raw_sl/days/2026-12-06.json", "raw_sl/races/2026/2026-12-06_951949.json.gz"], names)
others = [c for c in calls if re.search(r"/racing/results/2026-12-06/[^/]+/\d+/", c) and "/951949/" not in c]
check("the day's other GB jumps races asked for too (for the model's history)", len(others) >= 1, len(others))
check("the saved race JSON reads back", json.loads(gzip.decompress(store.files[("horses", "raw_sl/races/2026/2026-12-06_951949.json.gz")]))["race_summary"]["time"] == "15:00")

# ---- again, for the same day: Betfair's files are read again (--day), from Storage now; the finished race isn't
calls.clear()
for r in store.t["horse_results"]:
    r.pop("bf_file_bsp", None)
results.main()
check("second --day run: the Betfair files again, from Storage, the finished race's page not",
      not any("betfair" in c for c in calls) and res[wsel].get("bf_file_bsp") == float(fw["bsp"])
      and not any("/951949/" in c for c in calls) and any("results/2026-12-06" in c for c in calls), calls)

# ---- on GitHub: the files only from Storage, as the horses Edge Function saves them; Betfair isn't asked
store3 = FakeStore()
store3.t["horse_races"] = [dict(r, sl_done_at="x", file_done_at=None) for r in store.t["horse_races"]]
store3.t["horse_runners"] = list(store.t["horse_runners"])
supa._store = store3
results.ON_GITHUB = True
calls.clear()
results.main()
check("on GitHub, nothing in Storage: Betfair not asked, nothing done", not any("betfair" in c for c in calls)
      and all(r["file_done_at"] is None for r in store3.t["horse_races"]) and not store3.t["horse_results"], calls)
store3.files[("horses", "betfair/dwbfpricesukwin_07122026.csv")] = read(WIN)
store3.files[("horses", "betfair/dwbfpricesukplace_07122026.csv")] = read(PLACE)
results.main()
r3 = {r["selection_id"]: r for r in store3.t["horse_results"]}
check("on GitHub, the files in Storage: matched, Betfair SPs saved, the race done",
      not any("betfair" in c for c in calls) and r3[wsel]["bf_file_bsp"] == float(fw["bsp"])
      and store3.t["horse_races"][0]["file_done_at"] and store3.t["horse_races"][1]["file_done_at"] is None, store3.t["horse_races"])
results.ON_GITHUB = False
supa._store = store

# ---- a Betfair "file" with no rows for the day (not written yet, or a page that isn't the file): not out yet.
# Nothing is saved and no race is marked done, so it's asked for again.
class PageWeb(FakeWeb):
    def get(self, url, tries=3):
        if "betfair" in url:
            calls.append(url)
            return 200, b"<html><body>" + b"Please wait while we check your browser. " * 20 + b"</body></html>"
        return super().get(url, tries)


store2 = FakeStore()
store2.t["horse_races"] = [dict(r, sl_done_at="x", file_done_at=None) for r in store.t["horse_races"]]
store2.t["horse_runners"] = list(store.t["horse_runners"])
results.Web = PageWeb
supa._store = store2
calls.clear()
results.main()
check("a page instead of the file: not out yet, nothing marked done, nothing saved",
      all(r["file_done_at"] is None for r in store2.t["horse_races"]) and not any(n.startswith("betfair/") for _, n in store2.files)
      and not store2.t["horse_results"], (store2.t["horse_races"], store2.files))
results.Web = FakeWeb

# ---- --today: the same day, as if it were the day itself. Only races that went off 10+ minutes ago are looked for,
# Betfair's files aren't (they're out the next morning), nor the day's other races; then the pick settles.
from datetime import datetime as _dt, timezone as _tz  # noqa: E402
import settle  # noqa: E402


class At(_dt):
    t = None

    @classmethod
    def now(cls, tz=None):
        return cls.t if tz is None else cls.t.astimezone(tz)


results.datetime = At
store = FakeStore()
store.t["horse_races"] = [
    {"race_id": RACE, "day": "2026-12-06", "off_at": "2026-12-06T15:00:00+00:00", "course": "Huntingdon", "place_market_id": "1." + plc[0]["event_id"],
     "field_at_off": None, "sl_done_at": None, "file_done_at": None},
    {"race_id": "1.999", "day": "2026-12-06", "off_at": "2026-12-06T15:35:00+00:00", "course": "Huntingdon", "place_market_id": None,
     "field_at_off": 4, "sl_done_at": None, "file_done_at": None},
]
store.t["horse_runners"] = [{"race_id": RACE, "selection_id": r["selection_id"], "horse": r["selection_name"], "cloth": None} for r in win]
supa._store = store
sys.argv = ["results.py", "--today"]

At.t = _dt(2026, 12, 6, 14, 55, tzinfo=_tz.utc)
calls.clear()
out = results.main()
check("today, before any race is over: nothing asked for", out == 0 and calls == [], calls)

At.t = _dt(2026, 12, 6, 15, 20, tzinfo=_tz.utc)
calls.clear()
out = results.main()
race_calls = [c for c in calls if re.search(r"/racing/results/2026-12-06/[^/]+/\d+/", c)]
check("today, 15:20: the day's page and the 15:00 only", out == 0 and len(race_calls) == 1 and "/951949/" in race_calls[0]
      and not any("betfair" in c for c in calls), calls)
r0, r1 = store.t["horse_races"]
check("today: the 15:00 done, the 15:35 not looked for, no Betfair files", r0["sl_done_at"] and r0["field_at_off"] == 6
      and r1["sl_done_at"] is None and not r0["file_done_at"] and not any(n.startswith("betfair/") for _, n in store.files), (r0, r1))
res = [r for r in store.t["horse_results"] if r["race_id"] == RACE]
bet = {"selection_id": wsel, "stake": 1, "b365_price": 3.0, "handicap": False, "field_at_pick": 6}
s = settle.settle(bet, r0, res)
check("today: the pick on the winner settles with units", s and s["result"] == "won" and s["sp"] and s["pl_bog"] > 0
      and s["pl_sp"] is not None, s)

# ---- Betfair SP: the same-day one, else the daily file's
mine = next(r for r in res if r["selection_id"] == wsel)
no_bsp = [dict(r, bsp=None, bf_file_bsp=None) for r in res]
check("no Betfair SP anywhere: none", settle.settle(bet, r0, no_bsp)["pl_bsp_win"] is None)
file_only = [dict(r, bsp=None, bf_file_bsp=(6.4 if r["selection_id"] == wsel else None)) for r in res]
s2 = settle.settle(bet, r0, file_only)
check("no same-day Betfair SP: the daily file's", s2["bsp"] == 6.4 and abs(s2["pl_bsp_win"] - (5.4 * 0.95)) < 1e-9, s2)
both = [dict(r, bsp=(5.0 if r["selection_id"] == wsel else r.get("bsp")), bf_file_bsp=(6.4 if r["selection_id"] == wsel else None)) for r in res]
check("both: the same-day one", settle.settle(bet, r0, both)["bsp"] == 5.0)


# ---- settle_table: a pick settled without a Betfair SP is settled again once there's one, and only then
class SettleStore:
    def __init__(self, bets, results_rows):
        self.t = {"horse_bets": bets, "horse_replay": [], "horse_races": [dict(r0)], "horse_results": results_rows}
        self.patched = []

    def get_all(self, table, params, order):
        return [dict(r) for r in self.t[table]]

    def _call(self, method, path, params=None, body=None, headers=None, ok=()):
        self.patched.append((path, body))
        return 204, {}, b""


old = {"day": "2026-12-06", "pick_time": "0930", "race_id": RACE, "selection_id": wsel, "stake": 1, "b365_price": 3.0,
       "handicap": False, "field_at_pick": 6, "settled_at": "2026-12-06T16:00:00+00:00", "result": "won", "pl_bsp_win": None}
st = SettleStore([dict(old)], no_bsp)
settle.settle_table(st, "horse_bets")
check("settled, still no Betfair SP: left alone", st.patched == [], st.patched)
st = SettleStore([dict(old)], file_only)
done, _ = settle.settle_table(st, "horse_bets")
check("settled, now a Betfair SP from the file: settled again with it", done == 1 and st.patched[0][1]["bsp"] == 6.4
      and st.patched[0][1]["pl_bsp_win"] is not None, st.patched)

# ---- the 09:30 picks count a GB jumps race Betfair's list left out (as Plumpton's 15:30 bumper on 14 Dec)
import picks  # noqa: E402


class DayWeb:
    def __init__(self):
        self.calls = []

    def get(self, url):
        self.calls.append(url)
        return (200, read(DAY_PAGE)) if url.endswith("/racing/results/2026-12-06") else (404, b"")


TIMES = {"Huntingdon": ["12:15", "12:45", "13:18", "13:48", "14:20", "15:00"],          # not the 15:30
         "Kelso": ["12:05", "12:35", "13:10", "13:40", "14:10", "14:45", "15:15"]}
ours = {"1.%s%d" % (c[0], i): {"race_id": "1.%s%d" % (c[0], i), "course": c, "off_at": "2026-12-06T%s:00+00:00" % t}
        for c, ts in TIMES.items() for i, t in enumerate(ts)}
web = DayWeb()
cards, going, missing = picks.fetch_cards(web, __import__("datetime").date(2026, 12, 6), ours, set())
check("picks: the one GB jumps race Betfair's list hadn't is found", [(x["course"], x["time"]) for x in missing] == [("Huntingdon", "15:30")]
      and cards == {} and going == {} and len(web.calls) == 2, (missing, web.calls))

# ---- pieces
check("pos codes", results.ride_row("r", {"selection_id": "1", "horse": "x"}, {"ride_status": "RUNNER", "finish_position": 0, "casualty": {"reason": "PulledUp"}, "betting": {"current_odds": "9/1"}}, "t")["pos_text"] == "PU")
nr = results.ride_row("r", {"selection_id": "1", "horse": "x"}, {"ride_status": "NONRUNNER", "finish_position": 0, "casualty": {}, "betting": {"current_odds": "9/1"}}, "t")
check("non-runner: NR, no SP", nr["pos_text"] == "NR" and nr["sp"] is None and nr["pos"] is None, nr)
check("SP text", results.frac_to_dec("Evs") == 2.0 and results.frac_to_dec("5/2F") == 3.5 and results.frac_to_dec("") is None)
check("norm", results.norm("Cobbler's Lad (IRE)") == "cobblerslad")

print("\n%d FAILED" % fails if fails else "\nall passed")
sys.exit(1 if fails else 0)
