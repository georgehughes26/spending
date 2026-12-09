"""HISTORY: make sure we hold GBGB results for the last N days (the model's form book).

    python3 history.py              # last 70 days (10 weeks)
    python3 history.py --days 90

Downloads only days we don't already have (about 20 requests a day, 2s apart).
Safe to stop and re-run: it carries on where it stopped. The daily job keeps it topped up after this.
"""
import argparse
from datetime import date, timedelta

import db
import gbgb
import rp


def ensure(con, days, quiet=False, throttle=True):
    """Downloads missing days. With throttle, a day GBGB has no results for yet is only asked
    about again after a gap (see gbgb.due), so a job running every half hour doesn't keep asking."""
    missing = []
    for i in range(days, 0, -1):
        d = (date.today() - timedelta(days=i)).isoformat()
        if not gbgb.have_day(con, d) and (not throttle or gbgb.due(con, d)):
            missing.append(d)
    if not missing:
        if not quiet:
            print("History complete for the last %d days." % days)
        return 0
    print("Downloading %d missing day(s) of GBGB results (about %d minutes)..." % (len(missing), len(missing) * 20 * 2 // 60 + 1))
    for d in missing:
        if throttle:
            gbgb.tried(con, d)
        gbgb.collect_day(con, d)
    return len(missing)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=70)
    args = ap.parse_args()
    con = db.connect()
    try:
        ensure(con, args.days, throttle=False)
    except rp.Blocked:
        con.commit()
        print("\nGBGB is blocking or busy. Progress saved - run history.py again later.")
        return
    first = con.execute("SELECT MIN(day), COUNT(*) FROM gbgb_days").fetchone()
    print("Holding %d days of results, from %s." % (first[1], first[0]))


if __name__ == "__main__":
    main()
