"""Tests for the Phase 2 jobs (picks, settle, history), offline.

    python3 -B horses/test_model.py               # the parts that need only Python
    <venv>/bin/python -B horses/test_model.py     # with pandas, pyarrow and numpy: the data parts too

The data parts read ~/horses (read only) and HORSES_DB (the research tables built by model/build_db.py and
model/build_bf.py). The full replay of a past day through the live path is model/check_live.py (needs models).
"""
import json
import os
import sys
from datetime import date, datetime
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import picks  # noqa: E402
import settle  # noqa: E402
import history  # noqa: E402

fails = 0


def check(what, ok, detail=""):
    global fails
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else " %r" % (detail,)))
    if not ok:
        fails += 1


def close(a, b):
    return a is not None and b is not None and abs(a - b) < 1e-9


# ---- each-way terms and dead heats
T = settle.ew_terms
check("terms: 4 ran, none", T(4, False) == (0, 0.0) and T(3, True) == (0, 0.0))
check("terms: 5-7 ran, 2 at 1/4", T(5, False) == (2, 0.25) and T(7, True) == (2, 0.25))
check("terms: 8+ ran, 3 at 1/5", T(8, False) == (3, 0.2) and T(16, False) == (3, 0.2) and T(11, True) == (3, 0.2))
check("terms: handicaps 12-15, 3 at 1/4; 16+, 4 at 1/4", T(12, True) == (3, 0.25) and T(15, True) == (3, 0.25) and T(16, True) == (4, 0.25))
check("dead heat for 1st: half the win", settle.share(1, 2, 1) == 0.5)
check("dead heat for 2nd with 3 places: full place", settle.share(2, 2, 3) == 1.0)
check("dead heat for 3rd with 3 places: half the place", settle.share(3, 2, 3) == 0.5)
check("three dead-heat for 2nd with 3 places: two thirds", abs(settle.share(2, 3, 3) - 2 / 3) < 1e-12)
check("unplaced or no position: nothing", settle.share(4, 1, 3) == 0 and settle.share(None, 1, 3) == 0)

# ---- settlement
BET = {"selection_id": "A", "stake": 1, "b365_price": 5.0, "handicap": False, "field_at_pick": 8}


def field(n, **mine):
    rows = [{"selection_id": "A", "pos": None, "pos_text": None, "sp": None, "bsp": None, "sl_at": "t", "nonrunner": False}]
    rows[0].update(mine)
    others = [p for p in range(1, n + 1) if p != rows[0]["pos"]][:n - 1]   # everyone else in a different place
    for i, p in enumerate(others):
        rows.append({"selection_id": "x%d" % i, "pos": p, "pos_text": str(p), "sp": 9.0, "sl_at": "t", "nonrunner": False})
    return rows


def S(bet=None, race=None, **mine):
    n = mine.pop("n", 8)
    return settle.settle(dict(BET, **(bet or {})), dict({"field_at_off": n}, **(race or {})), field(n, **mine))


s = S(pos=1, pos_text="1", sp=6.0, bsp=7.0)
check("won: BOG takes the SP when bigger", s["result"] == "won" and close(s["price_bog"], 6.0) and close(s["pl_bog"], 5 + 5 * 0.2), s)
check("won: at SP, and win half at Betfair SP less 5%", close(s["pl_sp"], 6.0) and close(s["pl_bsp_win"], 6 * 0.95), s)
s = S(pos=2, pos_text="2", sp=5.0, bsp=9.0)
check("placed: price taken when bigger than SP", s["result"] == "placed" and close(s["price_bog"], 5.0) and close(s["pl_bog"], -1 + 4 * 0.2), s)
s = S(bet={"b365_price": 8.0}, pos=3, pos_text="3", sp=5.0)
check("placed 3rd of 8: 1/5 the odds; at SP less", close(s["pl_bog"], -1 + 7 * 0.2) and close(s["pl_sp"], -1 + 4 * 0.2), s)
s = S(bet={"stake": 2}, pos=4, pos_text="4", sp=5.0, bsp=6.0)
check("lost, 2u each way: -4u", s["result"] == "lost" and close(s["pl_bog"], -4.0) and close(s["pl_bsp_win"], -2.0), s)
s = S(pos=None, pos_text="PU", sp=5.0)
check("pulled up: lost", s["result"] == "lost" and close(s["pl_bog"], -2.0) and s["pos_text"] == "PU", s)
s = S(pos=None, pos_text="NR", nonrunner=True)
check("didn't run: void", s["result"] == "void" and s["pl_bog"] == 0 and s["pl_sp"] == 0, s)
s = S(race={"result_note": "abandoned (Sporting Life)"})
check("abandoned: void", s["result"] == "void" and s["settle_note"] == "abandoned", s)
check("no Sporting Life result yet: waits", S(pos=1, sl_at=None) is None)
s = S(n=7, pos=3, pos_text="3", sp=5.0)
check("8 at the pick, 7 at the off: 2 places, so 3rd loses; Rule 4 flagged",
      s["places_at_off"] == 2 and close(s["frac_at_off"], 0.25) and s["result"] == "lost" and s["rule4"] is True, s)
s = S(n=7, pos=2, pos_text="2", sp=5.0)
check("7 at the off, 2nd: paid at 1/4", close(s["pl_bog"], -1 + 4 * 0.25), s)
rows = field(10, pos=1, pos_text="1", sp=4.0)
rows[1]["pos"] = 1                                   # the 2nd becomes a joint winner
s = settle.settle(dict(BET, b365_price=4.0), {"field_at_off": 10}, rows)
check("dead heat for 1st: half the win stake at full odds, place in full",
      s["dead_heat"] is True and close(s["pl_bog"], (0.5 * 3 - 0.5) + 3 * 0.2), s)
rows = field(10, pos=3, pos_text="3", sp=4.0)
rows[3]["pos"] = 3                                   # the 4th becomes joint 3rd
s = settle.settle(dict(BET, b365_price=4.0), {"field_at_off": 10}, rows)
check("dead heat for the last place: half the place stake", s["dead_heat"] is True and close(s["pl_bog"], -1 + (0.5 * 3 * 0.2 - 0.5)), s)
s = S(n=4, pos=1, pos_text="1", sp=3.0, bet={"b365_price": 3.0})
check("4 ran: win only, both halves on the win", s["places_at_off"] == 0 and close(s["pl_bog"], 4.0) and "win only" in s["settle_note"], s)
s = S(pos=2, pos_text="2", sp=None)
check("no SP: BOG is the price taken, no SP comparison", close(s["price_bog"], 5.0) and s["pl_sp"] is None and "no SP" in s["settle_note"], s)

# ---- the live Betfair price
LP = picks.live_price
check("price: last traded inside the spread", LP(4.0, 4.2, 4.1) == 4.1)
check("price: no last traded -> mid of back and lay", close(LP(4.0, 4.4, None), 4.2))
check("price: last traded far below the back -> mid", close(LP(10.0, 11.0, 7.0), 10.5))
check("price: last traded far above the lay -> mid", close(LP(10.0, 11.0, 14.0), 10.5))
check("price: within 25% of the spread is kept", LP(10.0, 11.0, 13.5) == 13.5 and LP(10.0, 11.0, 8.1) == 8.1)
check("price: one side only, last traded near it -> last traded", LP(5.0, None, 5.2) == 5.2)
check("price: nothing usable -> none", LP(None, None, None) is None and LP(5.0, None, None) is None and LP(1.0, 0, None) is None)

# ---- pick times
uk = ZoneInfo("Europe/London")
at = lambda hm: datetime(2026, 12, 14, int(hm[:2]), int(hm[3:]), tzinfo=uk)
check("pick time: 09:29 none, 09:30 and 10:59 -> 0930",
      picks.pick_label(at("09:29")) is None and picks.pick_label(at("09:30")) == "0930" and picks.pick_label(at("10:59")) == "0930")
check("pick time: 11:00 (stopped after 14 Dec) and 12:29 none",
      picks.pick_label(at("11:00")) is None and picks.pick_label(at("12:29")) is None and picks.pick_label(at("12:30")) is None)

# ---- non-runners at the pick time
check("status: Sporting Life non-runner", picks.live_status({"ride_status": "NONRUNNER"}, None) == "NONRUNNER")
check("status: Betfair removed or bet365 scratched", picks.live_status({"ride_status": "RUNNER"}, {"nonrunner": True}) == "NONRUNNER")
check("status: doubtful still runs", picks.live_status({"ride_status": "DOUBTFUL"}, {"nonrunner": False}) == "RUNNER")

# ---- going from the racecards page
page = ('<script id="__NEXT_DATA__" type="application/json">%s</script>' % json.dumps({"props": {"pageProps": {"meetings": [
    {"races": [{"race_summary_reference": {"id": 953073}, "going_shortcode": "GS", "going": "Good to Soft"},
               {"race_summary_reference": {"id": 953074}, "going_shortcode": None, "going": None}]}]}}})).encode()
check("going from the racecards page", picks.going_map(page) == {"953073": ("GS", "Good to Soft")}, picks.going_map(page))


# ---- waiting for the snapshot
class Snaps:
    def __init__(self, by_slot):
        self.by_slot, self.asked = by_slot, 0

    def get(self, table, params):
        self.asked += 1
        return self.by_slot.get(params["slot"].split(".", 1)[1], [])


naps = []
st = Snaps({"0930": [{"taken_at": "t930", "ok": True}]})
check("snapshot in: used at once", picks.wait_for_prices(st, date(2026, 12, 14), "0930", sleep=naps.append) == ("0930", "t930") and not naps)
st = Snaps({"0930": [{"taken_at": "a", "ok": False}, {"taken_at": "b", "ok": False}], "0900": [{"taken_at": "t900", "ok": True}]})
check("snapshot failed twice: the half hour before", picks.wait_for_prices(st, date(2026, 12, 14), "0930", sleep=naps.append) == ("0900", "t900") and not naps)
st = Snaps({})
check("no snapshot at all: waits, then gives up",
      picks.wait_for_prices(st, date(2026, 12, 14), "0930", wait_min=2, sleep=naps.append) == (None, None) and len(naps) == 4, naps)

# ---- a day with no GB jumps racing (15 Dec 2026): no waiting for a snapshot, a clean run saying so
class NoRacing:
    def __init__(self):
        self.asked, self.saved = [], []

    def get(self, table, params):
        self.asked.append(table)
        return []

    def upsert(self, table, rows, on_conflict):
        self.saved.append((table, rows))


nr = NoRacing()
argv, store_fn = sys.argv, picks.supa.store
sys.argv, picks.supa.store = ["picks.py", "--label", "0930", "--day", "2026-12-15"], lambda: nr
try:
    rc = picks.main()
finally:
    sys.argv, picks.supa.store = argv, store_fn
check("no racing: done at once, the run saved as 'no races', no snapshot waited for",
      rc == 0 and "horse_snapshots" not in nr.asked and nr.saved and nr.saved[-1][0] == "horse_pick_runs"
      and nr.saved[-1][1][0]["note"] == "no races" and nr.saved[-1][1][0]["picks"] == 0, (rc, nr.asked, nr.saved))

# ---- which days the history adds
m = {"seed_through": "2026-12-12", "days": {"2026-12-13": {"complete": True}, "2026-12-14": {"complete": False}}}
check("history: after the seed, skipping complete days",
      history.days_to_do(m, date(2026, 12, 16), date(2026, 12, 14)) == [date(2026, 12, 14), date(2026, 12, 15)],
      history.days_to_do(m, date(2026, 12, 16), date(2026, 12, 14)))
check("history: never the seed's days", history.days_to_do({"seed_through": "2026-12-12", "days": {}}, date(2026, 12, 13), date(2026, 12, 12)) == [date(2026, 12, 12)][1:]
      and history.days_to_do({"seed_through": "2026-12-12", "days": {}}, date(2026, 12, 14), date(2026, 12, 12)) == [date(2026, 12, 13)])
check("history: a long gap is filled, up to 30 days", len(history.days_to_do({"seed_through": "2026-01-01", "days": {}}, date(2026, 12, 14), date(2026, 11, 1))) == 30)

# ---- the data parts: need pandas, numpy, pyarrow
try:
    import numpy as np
    import pandas as pd
except ImportError:
    print("\n(pandas isn't installed here: the data checks were skipped)")
    np = None

if np is not None:
    sys.path.insert(0, os.path.join(HERE, "model"))
    import lab  # noqa: E402
    import paths  # noqa: E402
    from frames import shaped  # noqa: E402

    f = np.arange(1, 25)
    for h in (0, 1):
        a = lab.ew_terms(f, np.full(len(f), h))
        b = [settle.ew_terms(int(x), bool(h)) for x in f]
        check("settle's terms are lab's (handicap %d, 1-24 runners)" % h,
              all(int(a[0][i]) == b[i][0] and (b[i][0] == 0 or abs(a[1][i] - b[i][1]) < 1e-12) for i in range(len(f))))
    try:
        import score  # noqa: E402  (needs lightgbm)
        ev = np.array([0.001, 0.049, 0.05, 0.15, 0.199, 0.2, 0.201, 0.45, 0.9])
        check("confidence: a point per 0.05 of ev, 1 to 10", list(score.confidence(ev)) == [1, 1, 2, 4, 4, 5, 5, 10, 10], list(score.confidence(ev)))
        check("stake: 2u each way above 0.2", list(score.stake(ev)) == [1, 1, 1, 1, 1, 1, 2, 2, 2])
        check("ev: 1u win + 1u place", abs(score.ev(0.2, 0.5, 6.0, 0.2) - (0.2 * 5 - 0.8 + 0.5 * 5 * 0.2 - 0.5)) < 1e-12)
    except ImportError:
        print("(lightgbm isn't installed here: the score checks were skipped)")

    tmpl = pd.DataFrame({"a": [1.0, 2.0], "b": ["x", "y"], "c": [True, False]})
    out = shaped(pd.DataFrame({"a": [None], "b": [None], "c": [True], "d": [1]}), tmpl)
    check("new rows take the history's columns and number types", list(out.columns) == ["a", "b", "c"] and out.a.dtype.kind == "f"
          and out.c.dtype == bool and pd.concat([tmpl, out]).a.dtype.kind == "f")

    # one day rebuilt from the stored files as history.py does, against the research build of the same day
    D = date(2026, 12, 12)
    raw = paths.RAW
    if (paths.DB / "races.parquet").exists() and (raw / "raw_sl/days/2026-12-12.json").exists():
        def fetch(name):
            if name.startswith("raw_sl/"):
                p = raw / name
            elif name.startswith("betfair/"):
                p = raw / "raw/betfair" / name.split("/", 1)[1]
            else:
                p = None
            return p.read_bytes() if p is not None and p.exists() else None
        R0 = pd.read_parquet(paths.DB / "races.parquet")
        U0 = pd.read_parquet(paths.DB / "runners_bf.parquet")
        R_day, U_day, status = history.day_rows(fetch, D, (R0, U0))
        ref_R = R0[R0.date == D.isoformat()]
        ref_U = U0[U0.race_id.isin(ref_R.race_id)]
        check("history day: every race and the Betfair file", status["complete"] and status["saved"] == len(ref_R), status)
        a = U_day.set_index(["race_id", "horse_id"]).sort_index()
        b = ref_U.set_index(["race_id", "horse_id"]).sort_index()
        same = a.index.equals(b.index) and all(
            ((a[c] == b[c]) | (a[c].isna() & b[c].isna())).all() for c in ["status", "pos", "or_", "morningwap", "bsp", "selection_id"])
        check("history day: the same rows as the research build (positions, ratings, morning price, BSP)", same)
        R1, U1 = history.merge(R0[R0.date < D.isoformat()], U0[U0.race_id.isin(R0.race_id[R0.date < D.isoformat()])], D, R_day, U_day)
        R2, U2 = history.merge(R1, U1, D, R_day, U_day)
        check("history: adding a day twice keeps one copy", len(R2) == len(R1) and len(U2) == len(U1) and R2.race_id.is_unique)
        check("history: number columns stay numbers", all(U2[c].dtype.kind in "fi" for c in ["pos", "or_", "morningwap", "wt"]),
              {c: str(U2[c].dtype) for c in ["pos", "or_", "morningwap", "wt"]})
        # the whole job: a seed to 11 Dec in a fake Storage, then 12 Dec added from the raw files, then nothing to do
        import shutil
        import tempfile
        import stored
        import supa
        from pathlib import Path
        tmp = Path(tempfile.mkdtemp())
        stored.DIR = tmp / "stored"
        before = R0.date < D.isoformat()
        R0[before].to_parquet(tmp / "races.parquet")
        U0[U0.race_id.isin(R0.race_id[before])].to_parquet(tmp / "runners_bf.parquet")
        (tmp / "days.json").write_text(json.dumps({"seed_through": "2026-12-11", "days": {}}))

        class FakeStorage(supa.Store):
            def __init__(self):
                self.files = {"model/history/" + n: tmp / n for n in ("races.parquet", "runners_bf.parquet", "days.json")}
                self.ver, self.ups, self.downs = {}, [], 0

            def _raw(self, n):
                if n in self.files:
                    return self.files[n]
                x = fetch(n)
                if x is None:
                    return None
                q = tmp / "raw" / n
                q.parent.mkdir(parents=True, exist_ok=True)
                q.write_bytes(x)
                return q

            def file_version(self, b, n):
                return "v%d" % self.ver.get(n, 0) if self._raw(n) else None

            def download(self, b, n, path):
                self.downs += 1
                q = self._raw(n)
                if q:
                    shutil.copyfile(q, path)
                return bool(q)

            def upload(self, b, n, path, ct="application/octet-stream"):
                q = tmp / "up" / n
                q.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, q)
                self.files[n] = q
                self.ver[n] = self.ver.get(n, 0) + 1
                self.ups.append(n)

        fs = FakeStorage()
        supa._store = fs
        sys.argv = ["history.py", "--day", "2026-12-12"]
        rc = history.main()
        R3 = pd.read_parquet(fs.files["model/history/races.parquet"])
        man = json.loads(fs.files["model/history/days.json"].read_text())
        check("history job: 12 Dec added, saved, marked complete", rc == 0 and (R3.date == D.isoformat()).sum() == len(ref_R)
              and man["days"]["2026-12-12"]["complete"] and len(fs.ups) == 3 and fs.ups[-1].endswith("days.json"), (rc, fs.ups))
        downs = fs.downs
        sys.argv = ["history.py"]
        history.main()
        check("history job again: nothing to add, nothing downloaded or saved (the cached copies are current)",
              len(fs.ups) == 3 and fs.downs == downs, (fs.ups, fs.downs - downs))
        shutil.rmtree(tmp)
    else:
        print("(no research tables in HORSES_DB: the history day check was skipped)")

print("\n%d FAILED" % fails if fails else "\nall passed")
sys.exit(1 if fails else 0)
