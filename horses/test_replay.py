"""Tests for replay.py's own pieces, offline (the scoring is picks.score_races, checked live by replay.py --check):

    python3 -B horses/test_replay.py
"""
import os
import sys
from collections import Counter
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import replay  # noqa: E402

fails = 0


def check(what, ok, detail=""):
    global fails
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else " %r" % (detail,)))
    if not ok:
        fails += 1


# ---- a results page's race back to a card
result = {"race_summary": {"race_summary_reference": {"id": 951949}, "going": "Soft", "going_shortcode": "S",
                           "winning_time": "4m 1.2s", "off_time": "15:01:10", "name": "Handicap Hurdle"},
          "rides": [{"horse": {"name": "A"}, "cloth_number": 1, "ride_status": "RUNNER", "finish_position": 1,
                     "finish_distance": "", "betting": {"current_odds": "2/1"}, "ride_description": "led"},
                    {"horse": {"name": "B (IRE)"}, "cloth_number": 2, "ride_status": "NONRUNNER", "betting": {}},
                    {"horse": {"name": "C"}, "cloth_number": 3, "ride_status": "NONRUNNER"}]}
card, going = replay.card_from_result(result)
rs = card["race_summary"]
check("card: going given back separately, taken off the card", going == ("S", "Soft") and rs["going"] is None and rs["going_shortcode"] is None)
check("card: no times, positions, SPs or comments", rs["winning_time"] is None and rs["off_time"] is None and
      not any(k in y for y in card["rides"] for k in ("finish_position", "finish_distance", "betting", "ride_description", "casualty")))
check("card: the result itself untouched", result["rides"][0]["finish_position"] == 1 and result["race_summary"]["going"] == "Soft")

# ---- our runners the result calls non-runners go back in; others keep their status
ours = {"r1": [{"selection_id": "11", "horse": "A", "cloth": 1}, {"selection_id": "12", "horse": "B", "cloth": 2}]}
n = replay.runners_back_in({"r1": card}, ours)
st = [y["ride_status"] for y in card["rides"]]
check("non-runners: ours back to RUNNER (the prices decide), not ours left", n == 1 and st == ["RUNNER", "RUNNER", "NONRUNNER"], (n, st))

# ---- races off by the snapshot
races = {"r1": {"off_at": "2026-12-14T12:00:00+00:00"}, "r2": {"off_at": "2026-12-14T13:00:00+00:00"}}
rows = {("r1", "11"): {"taken_at": "2026-12-14T12:30:00+00:00"}, ("r2", "21"): {"taken_at": "2026-12-14T12:30:00+00:00"}}
priced, skip = replay.priced_at(rows, races)
check("a race off by the snapshot isn't picked", priced == {"r2"} and skip == {"r1": "off by the snapshot"}, (priced, skip))
rows = {("r1", "11"): {"taken_at": "2026-12-14T11:50:00+00:00"}}
check("T-10: the race's own snapshot, before its off", replay.priced_at(rows, races)[0] == {"r1"})

# ---- live against replay
k1, k2 = ("r1", "11"), ("r2", "21")
bet = dict(b365_price=5.0, stake=1, pl_bog=-2.0, pl_sp=-2.0, pl_bsp_win=-1.0)
c = replay.compare({k1: bet}, {k1: dict(bet)}, {k1: dict(p=0.2, ev=0.1), k2: dict(p=0.1, ev=-0.2)},
                   {k1: dict(p=0.2, ev=0.1), k2: dict(p=0.1, ev=-0.2)})
check("compare: the same", c["picks_same"] and c["races_differ"] == 0 and c["p_same"] == 2, c)
c = replay.compare({k1: bet}, {k1: dict(bet, b365_price=4.5)}, {k1: dict(p=0.2, ev=0.1)}, {k1: dict(p=0.2, ev=0.1)})
check("compare: a different price fails", not c["picks_same"] and c["price"] == 0 and c["horse"] == 1, c)
c = replay.compare({k1: bet}, {}, {k1: dict(p=0.2, ev=0.1)}, {k1: dict(p=0.20001, ev=0.1)})
check("compare: a missing pick fails, and its race differs", not c["picks_same"] and c["races_differ"] == 1 and c["p_same"] == 0, c)
c = replay.compare({k1: dict(bet, pl_bog=None, pl_sp=None, pl_bsp_win=None)}, {k1: dict(bet, pl_bog=None, pl_sp=None, pl_bsp_win=None)}, {}, {})
check("compare: both not settled yet is the same", c["picks_same"], c)
check("compare: no picks either side is the same", replay.compare({}, {}, {}, {})["picks_same"])

# ---- the history a past run had
try:
    import pandas as pd
except ImportError:
    pd = None
if pd is not None:
    R = pd.DataFrame({"race_id": [1, 2, 3, 4], "date": ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"]})
    man = {"seed_through": "2026-12-12", "days": {"2026-12-13": {"at": "2026-12-14T15:27:00+00:00"}}}
    check("history: a day added after the run isn't in it", replay.history_keep(man, "2026-12-14T09:33:00+00:00", R) == ("2026-12-12", []))
    check("history: a day added before the run is", replay.history_keep(man, "2026-12-15T09:33:00+00:00", R) == ("2026-12-12", [3]))
    import picks
    Rh, Uh = picks.history_before(R, pd.DataFrame({"race_id": [1, 2, 3, 4]}), "2026-12-14", ("2026-12-12", []))
    check("history: held to the seed and the races given", list(Rh.race_id) == [1, 2] and list(Uh.race_id) == [1, 2], list(Rh.race_id))
    Rh, _ = picks.history_before(R, pd.DataFrame({"race_id": [1, 2, 3, 4]}), "2026-12-14")
    check("history: live, every day before", list(Rh.race_id) == [1, 2, 3], list(Rh.race_id))
else:
    print("(pandas isn't installed here: the history checks were skipped)")

# ---- the whole check against a fake Supabase and Storage, with the scoring stood in for (it needs lightgbm)
if pd is not None:
    import gzip
    import io
    import json
    import tempfile
    from contextlib import redirect_stdout
    from datetime import date
    from pathlib import Path

    DAY = date(2026, 12, 14)
    RACE = {"race_id": "1.1", "day": "2026-12-14", "off_at": "2026-12-14T13:00:00+00:00", "course": "X", "handicap": False,
            "race_type": "HURDLE", "field_at_off": 6, "result_note": None, "sl_race_id": "951949", "sl_done_at": "t"}
    sels = ["11", "12", "13", "14", "15", "16"]
    page = {"race_summary": {"race_summary_reference": {"id": 951949}, "going": "Soft", "going_shortcode": "S", "name": "Hurdle"},
            "rides": [{"horse": {"name": "H%s" % s}, "cloth_number": i + 1, "ride_status": "RUNNER", "finish_position": i + 1}
                      for i, s in enumerate(sels)]}
    T = {
        "horse_pick_runs": [{"made_at": "2026-12-14T09:33:10+00:00", "price_label": "0930", "model_through": "2026-12-12",
                             "races_scored": 1, "picks": 1, "skipped": {}}],
        "horse_races": [RACE],
        "horse_runners": [{"race_id": "1.1", "selection_id": s, "horse": "H%s" % s, "cloth": i + 1} for i, s in enumerate(sels)],
        "horse_results": [{"race_id": "1.1", "selection_id": s, "nonrunner": False, "pos": i + 1, "pos_text": str(i + 1),
                           "sp": 4.0, "bsp": 4.5, "sl_at": "t"} for i, s in enumerate(sels)],
        "horse_prices": [{"race_id": "1.1", "selection_id": s, "label": lab, "horse": "H%s" % s, "taken_at": "2026-12-14T09:30:05+00:00",
                          "b365_win": 5.0, "b365_frac": "4/1", "b365_ew_raw": None, "b365_scratched": False, "b365_suspended": False,
                          "b365_source": "pm", "bf_back": 4.8, "bf_lay": 5.0, "bf_ltp": 4.9, "bf_status": "ACTIVE", "nonrunner": False}
                         for s in sels for lab in ("0930", "1100")],
        # the live pick: 12 at 5.0, 1u each-way, 2nd of 6 (2 places at 1/4): win part -1, place part +1
        "horse_bets": [{"race_id": "1.1", "selection_id": "12", "b365_price": 5.0, "stake": 1, "pl_bog": 0.0, "pl_sp": -0.25, "pl_bsp_win": -1.0}],
        "horse_scores": [{"race_id": "1.1", "selection_id": s, "p": 0.16667, "ev": 0.05 if s == "12" else -0.3} for s in sels],
    }
    files = {"raw_sl/races/2026/2026-12-14_951949.json.gz": gzip.compress(json.dumps(page).encode())}

    class Fake:
        def _rows(self, table, params):
            out = T[table]
            for k, v in params.items():
                if k in ("select", "order") or not isinstance(v, str) or not v.startswith("eq."):
                    continue
                out = [r for r in out if k not in r or str(r[k]) == v[3:]]
            return [dict(r) for r in out]

        def get(self, table, params):
            return self._rows(table, params)

        def get_all(self, table, params, order):
            return self._rows(table, params)

        def download(self, bucket, name, path):
            if name not in files:
                return False
            Path(path).write_bytes(files[name])
            return True

    seen = {}

    def fake_score(day, priced, cards, going, ours, prices, R_hist, U_hist, models, skip):
        seen.update(priced=priced, cards=set(cards), going=going, history=len(R_hist))
        seen.setdefault("labels", []).append(sorted({p["label"] for p in prices.values()}))
        # 13 is a pick at 08:01 only: the 08:01 prices make it value
        early = all(p["label"] == "0801" for p in prices.values())
        pick = [s == "12" or (early and s == "13") for s in sels]
        return pd.DataFrame({"our_race": [r for r in priced for _ in sels] or [], "selection_id": sels * len(priced),
                             "horse": ["H%s" % s for s in sels] * len(priced), "pick": pick * len(priced), "b365": 5.0,
                             "stake": 1, "handicap": 0, "field": 6, "places": 2, "ewfrac": 0.25, "rtype": "HURDLE",
                             "mwap": 4.9, "p": 1 / 6, "ppa": 0.33, "confidence": 2,
                             "ev": [0.05 if s == "12" else -0.3 for s in sels] * len(priced)})

    man = Path(tempfile.mkdtemp()) / "days.json"
    man.write_text(json.dumps({"seed_through": "2026-12-12", "days": {"2026-12-13": {"at": "2026-12-14T15:27:00+00:00"}}}))
    R = pd.DataFrame({"race_id": [1, 2, 3], "date": ["2026-12-11", "2026-12-12", "2026-12-13"]})
    replay.picks.score_races = fake_score
    replay.history_files = lambda store: (R, pd.DataFrame({"race_id": [1, 2, 3]}))
    replay.load_models = lambda store, through: ("win", "place", {"trained_through": through})
    replay.stored.get = lambda store, name: man if name.endswith("days.json") else None

    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = replay.check(Fake(), DAY)
    log = buf.getvalue()
    check("check: passes when the replay makes the live pick", rc == 0 and "PASS" in log, log)
    check("check: cards rebuilt from the results, going given back", seen["cards"] == {"1.1"} and seen["going"] == {"951949": ("S", "Soft")}, seen)
    check("check: the history held to what the 09:30 run had (13 Dec came later)", seen["history"] == 2, seen)
    check("check: the log has counts only, no horse names or prices", "H12" not in log and "5.0" not in log and "4/1" not in log, log)
    T["horse_bets"][0]["pl_bog"] = 1.0
    with redirect_stdout(io.StringIO()):
        rc = replay.check(Fake(), DAY)
    check("check: fails when a live P/L differs", rc == 1)

    # ---- from 15 Dec: what the live run saves, the replay reads back as it was
    class Up(Fake):
        def upload(self, bucket, name, path, content_type="application/octet-stream"):
            files[name] = Path(path).read_bytes()

    live_card = {"race_summary": {"race_summary_reference": {"id": 951949}}, "rides": [{"ride_status": "NONRUNNER"}]}
    Rh = pd.DataFrame({"race_id": [2, 3], "date": ["2026-12-12", "2026-12-13"]})
    ok = replay.picks.save_inputs(Up(), DAY, "0930", "0930", "2026-12-14T09:30:05+00:00", {"1.1": live_card},
                                  {"951949": ("GS", "Good to Soft")}, Rh, {"trained_through": "2026-12-12"})
    got = replay.day_inputs(Fake(), DAY, T["horse_pick_runs"][0], {"1.1": RACE}, {}, R)
    check("saved inputs: read back as the live run had them", ok and got["source"] == "saved by the live run" and
          got["cards"] == {"1.1": live_card} and got["going"] == {"951949": ("GS", "Good to Soft")} and
          got["keep"] == ("2026-12-12", [3]) and got["model_through"] == "2026-12-12", got)
    check("saved inputs: the card's own non-runners kept (they're what 09:30 knew)", got["cards"]["1.1"]["rides"][0]["ride_status"] == "NONRUNNER")

    # ---- a whole day replayed: every snapshot, saved and settled, with the day's check
    T["horse_bets"][0]["pl_bog"] = 0.0
    snaps = [("eve", "2026-12-13T20:00:04+00:00"), ("0801", "2026-12-14T08:01:03+00:00"), ("0930", "2026-12-14T09:30:05+00:00"),
             ("1100", "2026-12-14T11:00:04+00:00"), ("1330", "2026-12-14T13:30:02+00:00"), ("T-10", "2026-12-14T12:50:03+00:00")]
    base = [p for p in T["horse_prices"] if p["label"] == "0930"]
    T["horse_prices"] = [dict(p, label=lab, taken_at=ts) for lab, ts in snaps for p in base]
    T["horse_replay_days"] = []
    saved = {}

    class Save(Fake):
        def delete(self, table, **params):
            saved.setdefault("deleted", []).append(table)

        def upsert(self, table, rows, on_conflict):
            assert len({tuple(sorted(r)) for r in rows}) <= 1, "PostgREST needs every row in a batch to have the same keys"
            saved.setdefault(table, []).extend(rows)

    seen.clear()
    with redirect_stdout(io.StringIO()) as buf:
        rc = replay.replay_day(Save(), DAY, R, pd.DataFrame({"race_id": [1, 2, 3]}))
    rows, runs, days = saved.get("horse_replay", []), saved.get("horse_replay_runs", []), saved.get("horse_replay_days", [])
    by = Counter((r["label"], r["selection_id"]) for r in rows)
    check("day: every snapshot in time order, the night before first and T-10 last",
          [r["label"] for r in runs] == ["eve", "0801", "0930", "1100", "1330", "T-10"], [r["label"] for r in runs])
    check("day: a pick per snapshot, the extra 08:01 one, none after the off",
          by == Counter({(lab, "12"): 1 for lab in ("eve", "0801", "0930", "1100", "T-10")} | {("0801", "13"): 1}), by)
    check("day: the race off by 13:30 counted as off, not scored", runs[4]["races_off"] == 1 and runs[4]["races_scored"] == 0, runs[4])
    r12 = next(r for r in rows if r["label"] == "0930")
    r13 = next(r for r in rows if r["selection_id"] == "13")
    check("day: settled as the live bets (2nd of 6 placed at 5.0: 0u; 3rd lost: -2u)",
          r12["result"] == "placed" and r12["pl_bog"] == 0.0 and r12["settled_at"] and r13["result"] == "lost" and r13["pl_bog"] == -2.0, (r12, r13))
    check("day: the check passed and was saved with its counts", rc == 0 and days and days[0]["check_passed"] is True and
          days[0]["inputs"] == "saved by the live run" and days[0]["snapshots"] == 6 and days[0]["picks"] == 6 and
          days[0]["check_counts"]["picks_same"], days)
    check("day: never writes horse_bets", "horse_bets" not in saved and set(saved["deleted"]) == {"horse_replay", "horse_replay_runs"}, list(saved))
    check("day: the log has counts only", "H12" not in buf.getvalue() and "5.0" not in buf.getvalue(), buf.getvalue())

    T["horse_bets"][0]["b365_price"] = 4.5
    saved.clear()
    with redirect_stdout(io.StringIO()):
        rc = replay.replay_day(Save(), DAY, R, pd.DataFrame({"race_id": [1, 2, 3]}))
    check("day: a 09:30 replay that differs from the live picks is saved as failed", rc == 1 and saved["horse_replay_days"][0]["check_passed"] is False)

# ---- which days and when
check("snapshots in time order", sorted(["T-10", "1100", "eve", "0801", "0930"], key=replay.label_rank) == ["eve", "0801", "0930", "1100", "T-10"])
if pd is not None:
    from datetime import datetime, timezone
    now = datetime(2026, 12, 14, 22, 20, tzinfo=timezone.utc)
    done = {"r": {"off_at": "2026-12-14T15:00:00+00:00", "sl_done_at": "t"}}
    check("ready: every race over with its result", replay.day_ready(done, now, date(2026, 12, 14), date(2026, 12, 14)))
    waiting = {"r": {"off_at": "2026-12-14T15:00:00+00:00", "sl_done_at": None}}
    check("not ready: a result still to come", not replay.day_ready(waiting, now, date(2026, 12, 14), date(2026, 12, 14)))
    check("ready two days on, result or not", replay.day_ready(waiting, now, date(2026, 12, 16), date(2026, 12, 14)))
    check("ready: an abandoned race needs no result",
          replay.day_ready({"r": {"off_at": "2026-12-14T15:00:00+00:00", "result_note": "abandoned (Sporting Life)"}}, now, date(2026, 12, 14), date(2026, 12, 14)))
    check("not ready: tomorrow", not replay.day_ready({}, now, date(2026, 12, 14), date(2026, 12, 15)))

print("\n%d FAILED" % fails if fails else "\nall passed")
sys.exit(1 if fails else 0)
