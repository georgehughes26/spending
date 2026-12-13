"""Replays a past day through the live picks code (horses/picks.py) and compares it with live_ew.py.

    python check_live.py 2026-12-12 <models folder trained on the days before>

The day's Sporting Life results are turned back into cards (positions, comments, SPs and going taken out; the going
is given as the racecards page would), Betfair's morningwap stands in for the snapshot's last traded price, and
bet365's price is live_ew's estimate (lab.bookie_early). With the same models it should give live_ew's numbers and
picks: a check that nothing in the live path leans on the result.
Then it runs the picks job itself (picks.main) on the same day against a fake Supabase, Storage and Sporting Life,
and settles its bets with the day's real results (settle.settle): a check of the job's tables, files and JSON.
Reads ~/horses (HORSES_RAW) and HORSES_DB only; writes nothing outside a temporary folder.
"""
import glob
import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import paths  # noqa: E402
import lab  # noqa: E402
import picks  # noqa: E402
import score  # noqa: E402

DAY = pd.Timestamp(sys.argv[1])
MODELS = Path(sys.argv[2])
d = DAY.date().isoformat()


def as_card(race):
    race = json.loads(json.dumps(race))
    rs = race["race_summary"]
    going = (rs.get("going_shortcode"), rs.get("going"))
    for k in ("going", "going_shortcode", "winning_time", "off_time"):
        rs[k] = None
    for y in race.get("rides") or []:
        for k in ("finish_position", "finish_distance", "casualty", "ride_description", "betting"):
            y.pop(k, None)
    return race, going


R_all = pd.read_parquet(paths.DB / "races.parquet")
U_all = pd.read_parquet(paths.DB / "runners_bf.parquet")
R_hist = R_all[R_all.date < d]
U_hist = U_all[U_all.race_id.isin(R_hist.race_id)]
day_bf = U_all[U_all.race_id.isin(R_all.race_id[R_all.date == d])].set_index(["race_id", "horse_id"])

cards, going, ours, prices = {}, {}, {}, {}
for f in sorted(glob.glob(str(paths.RAW / "raw_sl/races" / d[:4] / ("%s_*.json.gz" % d)))):
    card, g = as_card(json.load(gzip.open(f)))
    sl_id = card["race_summary"]["race_summary_reference"]["id"]
    our = "R%s" % sl_id
    cards[our] = card
    if g[0]:
        going[str(sl_id)] = g
    for y in card.get("rides") or []:
        hid = (y.get("horse") or {}).get("horse_reference", {}).get("id")
        if (sl_id, hid) not in day_bf.index:
            continue
        bf = day_bf.loc[(sl_id, hid)]
        sel = bf.selection_id
        if not isinstance(sel, str):
            continue
        name = (y.get("horse") or {}).get("name")
        ours.setdefault(our, []).append({"race_id": our, "selection_id": sel, "horse": name, "cloth": y.get("cloth_number")})
        mw = bf.morningwap
        ran = y.get("ride_status") == "RUNNER"
        prices[(our, sel)] = {"_bf": (None, None, mw if mw == mw else None), "nonrunner": not ran, "horse": name,
                              "b365_win": float(lab.bookie_early(pd.Series([mw])).iloc[0]) if mw == mw else None}

R_t, U_t, ids, skip = picks.today_frames(cards, going, ours, prices)
te, unpriced, kept = picks.model_day(R_hist, U_hist, R_t, U_t, DAY.date())
win, place, meta = score.load(MODELS)
te = picks.decide(te, win, place, meta, prices, ids)
print("%s: %d cards, %d skipped %s, %d races scored (%d had a runner unpriced), %d runners" % (
    d, len(cards), len(skip), sorted(set(skip.values())), te.race_id.nunique(), len(unpriced), len(te)))

ref = pd.read_pickle(paths.DB / ("live_ew_%s.pkl" % d))
m = te.merge(ref[["race_id", "horse_id", "p", "ppa", "ev", "field", "places"]], on=["race_id", "horse_id"], suffixes=("", "_ref"))
print("runners in both: %d (live path %d, live_ew %d)" % (len(m), len(te), len(ref)))
for c in ["p", "ppa", "ev"]:
    print("  %-4s max abs diff %.2e" % (c, np.nanmax(np.abs(m[c] - m[c + "_ref"]))))
print("  field and places the same:", bool((m.field == m.field_ref).all() and (m.places == m.places_ref).all()))
pk = te[te.pick]
print("picks:", [(h, round(e, 3), int(s), int(c)) for h, e, s, c in zip(pk.horse, pk.ev, pk.stake, pk.confidence)])


# ---- 2. the job itself, against fakes ----
import os  # noqa: E402
import shutil  # noqa: E402
import tempfile  # noqa: E402
import results as res  # noqa: E402
import settle  # noqa: E402
import supa  # noqa: E402

tmp = Path(tempfile.mkdtemp())
R_hist.to_parquet(tmp / "races.parquet")
U_hist.to_parquet(tmp / "runners_bf.parquet")
FAR = "2099-01-01"                    # races "not off yet": only the clock time is matched to Sporting Life
tables = {k: [] for k in ("horse_races", "horse_runners", "horse_prices", "horse_snapshots", "horse_pick_runs",
                          "horse_bets", "horse_scores")}
for our, card in cards.items():
    rs = card["race_summary"]
    tables["horse_races"].append({"race_id": our, "day": d, "off_at": "%sT%s:00+00:00" % (FAR, rs["time"]),
                                  "course": rs["course_name"], "handicap": bool(rs.get("has_handicap"))})
    for r in ours.get(our, []):
        tables["horse_runners"].append(r)
        p = prices[(our, r["selection_id"])]
        tables["horse_prices"].append({"race_id": our, "selection_id": r["selection_id"], "day": d, "label": "0930",
                                       "horse": r["horse"], "taken_at": d + "T09:30:05+00:00", "b365_win": p["b365_win"],
                                       "b365_frac": None, "b365_ew_raw": None, "b365_scratched": False,
                                       "b365_suspended": False, "b365_source": "pm", "bf_back": None, "bf_lay": None,
                                       "bf_ltp": p["_bf"][2], "bf_status": "REMOVED" if p["nonrunner"] else "ACTIVE",
                                       "nonrunner": p["nonrunner"]})
tables["horse_snapshots"].append({"day": d, "slot": "0930", "ok": True, "taken_at": d + "T09:30:05+00:00"})


class FakeStore(supa.Store):
    def __init__(self):
        self.t, self.files = tables, {}

    def _rows(self, table, params):
        out = list(self.t[table])
        for k, v in (params.items() if isinstance(params, dict) else params):
            if k in ("select", "order", "limit", "offset"):
                continue
            op, _, val = v.partition(".")
            if op == "eq":
                out = [r for r in out if str(r.get(k)) == val]
            elif op == "in":
                vals = [x.strip('"') for x in val.strip("()").split(",")]
                out = [r for r in out if str(r.get(k)) in vals]
        return [dict(r) for r in out]

    def get(self, table, params):
        return self._rows(table, params)

    def get_all(self, table, params, order):
        return self._rows(table, params)

    def upsert(self, table, rows, on_conflict):
        json.dumps(rows)                                   # what Supabase would be sent: must be plain JSON
        keys = on_conflict.split(",")
        for r in rows:
            hit = next((x for x in self.t[table] if all(x.get(k) == r[k] for k in keys)), None)
            hit.update(r) if hit else self.t[table].append(dict(r))

    def delete(self, table, **params):
        drop = self._rows(table, params)
        self.t[table] = [r for r in self.t[table] if r not in drop]

    def _src(self, name):
        src = {"model/history/races.parquet": tmp / "races.parquet",
               "model/history/runners_bf.parquet": tmp / "runners_bf.parquet"}.get(name)
        if name.startswith("model/current/"):
            src = MODELS / name.split("/")[-1]
        return src if src and src.exists() else None

    def file_version(self, bucket, name):
        return "v1" if self._src(name) else None

    def download(self, bucket, name, path):
        self.downloads = getattr(self, "downloads", 0) + 1
        if not self._src(name):
            return False
        shutil.copy(self._src(name), path)
        return True


def page(nd):
    return ('<html><script id="__NEXT_DATA__" type="application/json">%s</script></html>' % json.dumps(nd)).encode()


meetings = {}
for our, card in cards.items():
    rs = card["race_summary"]
    sl_id = rs["race_summary_reference"]["id"]
    g = going.get(str(sl_id), (None, None))
    meetings.setdefault(rs["course_name"], []).append(
        {"race_summary_reference": {"id": sl_id}, "name": rs["name"], "course_name": rs["course_name"], "time": rs["time"],
         "date": d, "going_shortcode": g[0], "going": g[1]})
nd_day = {"props": {"pageProps": {"meetings": [
    {"meeting_summary": {"course": {"name": c, "country": {"long_name": "England"}}}, "races": rr} for c, rr in meetings.items()]}}}
by_id = {str(c["race_summary"]["race_summary_reference"]["id"]): c for c in cards.values()}


class FakeWeb:
    def __init__(self, *a, **k):
        pass

    def get(self, url, tries=3):
        if url.endswith("/racing/results/" + d) or url.endswith("/racing/racecards/" + d):
            return 200, page(nd_day)
        for sl_id, c in by_id.items():
            if "/%s/" % sl_id in url:
                return 200, page({"props": {"pageProps": {"race": c}}})
        return 404, b""


import stored  # noqa: E402
stored.DIR = tmp / "stored"
store = FakeStore()
supa._store = store
res.Web = FakeWeb
sys.argv = ["picks.py", "--label", "0930", "--day", d]
print("\npicks.main():")
rc = picks.main()
bets, run = tables["horse_bets"], tables["horse_pick_runs"]
print("  exit %s; pick run: %s" % (rc, {k: run[0].get(k) for k in ("races", "races_carded", "races_scored", "going_found", "picks", "skipped")}))
print("  scores saved: %d; bets: %s" % (len(tables["horse_scores"]),
                                       [(b["horse"], b["stake"], b["confidence"], b["b365_price"], b["places"], b["ew_frac"]) for b in bets]))
first = store.downloads
again = picks.main()
print("  run again: exit %s, still %d bets (a pick time is made once)" % (again, len(tables["horse_bets"])))
tables["horse_pick_runs"].clear()
picks.main()
print("  files downloaded: %d the first time, %d when they hadn't changed" % (first, store.downloads - first))
n_rows = {k: len(v) for k, v in tables.items()}
sys.argv = ["picks.py", "--label", "0930", "--day", d, "--dry-run"]
picks.main()
print("  dry run: tables unchanged:", n_rows == {k: len(v) for k, v in tables.items()})

# settle with the real result
day_res = U_all[U_all.race_id.isin(R_all.race_id[R_all.date == d])]
for b in bets:
    sl_id = int(b["race_id"][1:])
    rr = day_res[day_res.race_id == sl_id]
    rows = [{"selection_id": s, "pos": (int(p) if p == p else None), "pos_text": None, "sp": sp, "bsp": bsp,
             "sl_at": "t", "nonrunner": st != "RUNNER"}
            for s, p, sp, bsp, st in zip(rr.selection_id, rr.pos, rr.sp, rr.bsp, rr.status)]
    s = settle.settle(b, {"field_at_off": int((rr.status == "RUNNER").sum())}, rows)
    print("  settled %s: %s, pos %s, BOG price %s, P/L %+.2fu (at SP %+.2fu, win half at BSP %+.2fu)" % (
        b["horse"], s["result"], s["pos"], s["price_bog"], s["pl_bog"], s["pl_sp"], s["pl_bsp_win"]))
shutil.rmtree(tmp)
