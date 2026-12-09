"""SETTLE: grade a day's picks against the results. daily.py runs this for you.

    python3 evening.py                       # yesterday, from GBGB (official, published next day)
    python3 evening.py --date 2026-12-10
    python3 evening.py --date 2026-12-10 --rp  # same day, from Racing Post

Also adds the favourite as a benchmark 'pick' for every race, then prints the
day's scoreboard.
"""
import argparse

import db
import report
import rp
from datetime import date, timedelta

from collect import collect_outcomes_light, today


def add_fav_picks(con, mode, race_ids=None):
    q = """SELECT o.race_id, o.fav_trap, COALESCE(r.name, 'Favourite (unplaced)') AS name FROM outcomes o
           LEFT JOIN runs r ON r.race_id = o.race_id AND r.trap = o.fav_trap
           WHERE o.fav_trap IS NOT NULL"""
    for row in con.execute(q).fetchall():
        if race_ids is not None and row["race_id"] not in race_ids:
            continue
        db.save_pick(con, row["race_id"], "fav", mode, row["fav_trap"], row["name"])
    con.commit()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=(date.today() - timedelta(days=1)).isoformat(),
                    help="day to settle (default: yesterday - GBGB publishes the day after)")
    ap.add_argument("--rp", action="store_true",
                    help="settle from Racing Post instead (same day, about 15 requests)")
    args = ap.parse_args()
    con = db.connect()
    print("Collecting results for", args.date)
    try:
        if args.rp:
            collect_outcomes_light(con, args.date)
        else:
            import gbgb
            n = gbgb.settle_live(con, args.date)
            print("  settled %d races from GBGB results" % n)
    except rp.Blocked:
        con.commit()
        print("\nThe results site is blocking or too busy right now. Run evening.py again later to finish.")
    live = {r[0] for r in con.execute("SELECT race_id FROM picks WHERE mode='live'")}
    add_fav_picks(con, "live", live)
    report.print_summary(con, mode="live", day=args.date, title="Today (%s)" % args.date)
    report.print_summary(con, mode="live", title="All live days")
    report.export(con)


if __name__ == "__main__":
    main()
