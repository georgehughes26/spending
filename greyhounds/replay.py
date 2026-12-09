"""REPLAY: what model v2 would have picked on past days, scored against the official GBGB results.

    python3 replay.py            # every day in REPLAY_DAYS that has GBGB results and isn't replayed yet
    python3 replay.py --redo     # replay them all again

Fair by design: each day is replayed with a model that never saw that day
(weekly walk-forward models from 28 Oct, each trained only on races before its week,
then the live model for days after its training ended),
and only form from before each race. Replay picks are stored as mode 'replay',
shown on the dashboard as replays and kept out of the live scoreboard.
daily.py runs this for you, so today's replay fills in tomorrow morning.
"""
import argparse
import glob
import json
import os
from datetime import date, timedelta

import db
import model

REPLAY_START, REPLAY_END = "2026-10-28", "2026-12-09"
REPLAY_DAYS = [(date.fromisoformat(REPLAY_START) + timedelta(days=i)).isoformat()
               for i in range((date.fromisoformat(REPLAY_END) - date.fromisoformat(REPLAY_START)).days + 1)]
HOLDOUT_PATH = os.path.join(db.HERE, "model_v2_holdout.json")


def _trained_end(params):
    return params["trained"].split(" to ")[-1].strip()


def _label(path):
    if path == model.V2_PATH:
        return "v2"
    if path == HOLDOUT_PATH:
        return "v2-holdout"
    return "v2-wf"


def params_for(day):
    """The model to replay `day` with: of the models whose training ended before that day,
    the one trained most recently (walk-forward: each week uses only races before it)."""
    best = None
    paths = [model.V2_PATH, HOLDOUT_PATH] + sorted(glob.glob(os.path.join(db.HERE, "model_v2_wf_*.json")))
    for path in paths:
        if not os.path.exists(path):
            continue
        with open(path) as f:
            p = json.load(f)
        end = _trained_end(p)
        if end < day and (best is None or end > best[0]):
            best = (end, p, _label(path))
    return (best[1], best[2]) if best else (None, None)


def replay_day(con, day, redo=False):
    if not redo and con.execute("""SELECT 1 FROM picks p JOIN races r ON r.race_id = p.race_id
                                   WHERE p.mode='replay' AND substr(r.race_dt,1,10)=? LIMIT 1""", (day,)).fetchone():
        return None
    params, version = params_for(day)
    if not params:
        print("  %s: no model that hasn't seen this day - skipped" % day)
        return None
    races = con.execute("""SELECT r.* FROM races r JOIN outcomes o ON o.race_id = r.race_id
                           WHERE r.race_id LIKE 'g%' AND COALESCE(r.trial,0)=0 AND COALESCE(r.hcap,0)=0
                             AND substr(r.race_dt,1,10)=? ORDER BY r.race_dt""", (day,)).fetchall()
    if not races:
        return 0
    stats = db.stats_before(con, day)
    n = 0
    for ra in races:
        field = con.execute("SELECT dog_id, name, trap FROM runs WHERE race_id=?", (ra["race_id"],)).fetchall()
        if len(field) < 4:
            continue
        runners = [{"trap": f["trap"], "dog_id": f["dog_id"], "name": f["name"],
                    "runs": db.history_runs(con, f["dog_id"], ra["race_dt"])} for f in field]
        ranked = model.score_race_v2({"track_id": ra["track_id"], "distance": ra["distance"], "grade": ra["grade"]},
                                     runners, ra["race_dt"], stats, params)
        top = ranked[0]
        db.save_pick(con, ra["race_id"], "model", "replay", top["trap"], top["name"], top["total"],
                     round(top["total"] - ranked[1]["total"], 4), version, model.coverage(ranked))
        # stamp the pick as made before the off, which it effectively was (pre-race form only)
        con.execute("UPDATE picks SET created=? WHERE race_id=? AND mode='replay' AND source='model'",
                    (day + " 00:00", ra["race_id"]))
        fav = con.execute("SELECT fav_trap FROM outcomes WHERE race_id=?", (ra["race_id"],)).fetchone()
        if fav and fav["fav_trap"]:
            db.save_pick(con, ra["race_id"], "fav", "replay", fav["fav_trap"], None)
        n += 1
    con.commit()
    return n


def run(con, redo=False):
    done = 0
    for day in REPLAY_DAYS:
        n = replay_day(con, day, redo)
        if n:
            print("  replayed %s: %d races" % (day, n))
            done += n
    return done


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--redo", action="store_true")
    args = ap.parse_args()
    con = db.connect()
    n = run(con, args.redo)
    print("Replayed %d races." % n if n else "Nothing new to replay (a day needs GBGB results first).")
    import export_dashboard
    export_dashboard.main()


if __name__ == "__main__":
    main()
