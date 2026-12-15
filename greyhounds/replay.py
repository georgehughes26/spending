"""REPLAY: past days re-run with a model that had not seen them, scored against official GBGB results.

    python3 replay.py            # load / add any missing replay days
    python3 replay.py --redo     # rebuild every replay day

Model v4.1 (Dec 2026, two years of form): replays run from 1 January to 9 December 2026. Each month was scored by a
version trained only on races before that month, from January 2025 (retrained monthly, 3 averaged copies). Those picks were worked out
with the full lightgbm library and are loaded from replay_v4.csv. Days after the live model's training
(10 Dec onwards) are replayed with the live v4 model once their official results are in.
Replays are kept apart from live picks and never count in live totals. Handicap races (HC/HP) are never replayed:
replay_v4.csv has none (checked on 15 Dec 2026: none of its 41,676 races is flagged or graded HC/HP).
"""
import argparse
import csv
import os
from collections import defaultdict

import db
import model

V4_CSV = os.path.join(db.HERE, "replay_v4.csv")
V4_TRAINED_END = "2026-12-09"
REPLAY_START, REPLAY_END = "2026-01-01", "2026-12-09"
WF_LABEL = "v4.1-wf"   # change when a new walk-forward file replaces the old one: days are then reloaded


def _days(a, b):
    from datetime import date, timedelta
    a, b = date.fromisoformat(a), date.fromisoformat(b)
    return [(a + timedelta(days=i)).isoformat() for i in range((b - a).days + 1)]


REPLAY_DAYS = _days(REPLAY_START, REPLAY_END)


def _clear_day(con, day):
    con.execute("""DELETE FROM picks WHERE mode='replay' AND race_id IN
                   (SELECT race_id FROM races WHERE substr(race_dt,1,10)=?)""", (day,))


def _save_fav(con, race_id):
    fav = con.execute("SELECT fav_trap FROM outcomes WHERE race_id=?", (race_id,)).fetchone()
    if fav and fav["fav_trap"]:
        db.save_pick(con, race_id, "fav", "replay", fav["fav_trap"], None)


def _stamp(con, race_id, day):
    # the pick stands as made before the off (pre-race form only)
    con.execute("UPDATE picks SET created=? WHERE race_id=? AND mode='replay'", (day + " 00:00", race_id))


def import_v4(con, redo=False):
    """Load the monthly walk-forward v4 picks from replay_v4.csv."""
    if not os.path.exists(V4_CSV):
        return 0
    by_day = defaultdict(list)
    with open(V4_CSV) as f:
        for row in csv.DictReader(f):
            by_day[row["day"]].append(row)
    n = 0
    for day in sorted(by_day):
        have = con.execute("""SELECT COUNT(*) FROM picks p JOIN races r ON r.race_id = p.race_id
                              WHERE p.mode='replay' AND p.source='model' AND p.version=?
                                AND substr(r.race_dt,1,10)=?""", (WF_LABEL, day)).fetchone()[0]
        if have and not redo:
            continue
        _clear_day(con, day)
        for row in by_day[day]:
            if not con.execute("SELECT 1 FROM outcomes WHERE race_id=?", (row["race_id"],)).fetchone():
                continue
            db.save_pick(con, row["race_id"], "model", "replay", int(row["trap"]), row["name"], float(row["prob"]),
                         float(row["margin"]), WF_LABEL, float(row["coverage"]))
            _save_fav(con, row["race_id"])
            _stamp(con, row["race_id"], day)
            n += 1
        con.commit()
    return n


def replay_day(con, day, redo=False):
    """A day after the live model's training: replay with the live v4 model once official results are in."""
    if not redo and con.execute("""SELECT 1 FROM picks p JOIN races r ON r.race_id = p.race_id
                                   WHERE p.mode='replay' AND p.source='model' AND p.version='v4'
                                     AND substr(r.race_dt,1,10)=? LIMIT 1""", (day,)).fetchone():
        return None
    # no trials, and no handicaps (GBGB's flag or the grade, db.handicap_sql), as the walk-forward replays
    races = con.execute("""SELECT r.* FROM races r JOIN outcomes o ON o.race_id = r.race_id
                           WHERE r.race_id LIKE 'g%' AND COALESCE(r.trial,0)=0 AND NOT """ + db.handicap_sql("r") + """
                             AND substr(r.race_dt,1,10)=? ORDER BY r.race_dt""", (day,)).fetchall()
    if not races:
        return 0
    _clear_day(con, day)
    stats = db.stats_before(con, day)
    n = 0
    for ra in races:
        field = con.execute("SELECT dog_id, name, trap FROM runs WHERE race_id=?", (ra["race_id"],)).fetchall()
        if len(field) < 4:
            continue
        runners = [{"trap": f["trap"], "dog_id": f["dog_id"], "name": f["name"],
                    "runs": db.history_runs(con, f["dog_id"], ra["race_dt"])} for f in field]
        ranked, version = model.pick({"track_id": ra["track_id"], "distance": ra["distance"], "grade": ra["grade"]},
                                     runners, ra["race_dt"], stats)
        top = ranked[0]
        db.save_pick(con, ra["race_id"], "model", "replay", top["trap"], top["name"], top["total"],
                     round(top["total"] - ranked[1]["total"], 4), version, model.coverage(ranked))
        _save_fav(con, ra["race_id"])
        _stamp(con, ra["race_id"], day)
        n += 1
    con.commit()
    return n


def run(con, redo=False):
    # older replays (other models, days outside the v4 period) are removed so the record is one model
    con.execute("""DELETE FROM picks WHERE mode='replay' AND race_id IN
                   (SELECT race_id FROM races WHERE substr(race_dt,1,10) < ? OR substr(race_dt,1,10) > ?)""",
                (REPLAY_START, REPLAY_END))
    con.commit()
    done = import_v4(con, redo)
    if done:
        print("  loaded %d v4 replay races (%s to %s)" % (done, REPLAY_START, V4_TRAINED_END))
    for day in REPLAY_DAYS:
        if day <= V4_TRAINED_END:
            continue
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
