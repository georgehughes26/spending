"""Makes the trimmed copy of a greyhounds database that the cloud job starts from.

    python3 greyhounds/seed.py ~/greyhounds/greyhounds.db    # writes greyhounds/seed/greyhounds.db.gz

The research database on the Mac is too big for Supabase Storage (50 MB a file on the free
plan), so this copies it and then:
  - loads the walk-forward replay picks from replay_v4.csv (replay.py), so every replay day is in,
  - gives the races the model picked their Betfair SPs from bf_hist (Betfair's historic data),
    so the page shows replays at Betfair SP too,
  - turns the Mac's 5-minute Betfair snapshots (price_snaps) into each dog's projected Betfair SP,
    the last one before the off (bf_projected, as the cloud keeps it), and drops the snapshots,
  - drops the research tables (bf_hist, and any other table starting bf_hist),
  - keeps races and runs from the 150 days of form (db.STATS_DAYS) that the trap and trainer
    win rates count, plus every race with a pick and its outcome, every winner of their dead heats
    (dead_heats: outcomes keeps only one), and every dog's details (dog_info),
  - vacuums it and gzips it.
The source database is only read, never changed. Upload the .gz to Supabase Storage, bucket
greyhounds, keeping its name (greyhounds.db.gz). The cloud job refuses a database over 45 MB.
"""
import argparse
import bisect
import os
import re
import sqlite3
import sys
import urllib.parse
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import db
import replay
import settle

UK = ZoneInfo("Europe/London")
MATCH_MINUTES = 3  # a race and a bf_hist market at the same track match if they start this close together
BF_HIST_COLS = ("market_id", "selection_id", "venue", "market_time", "trap", "dog", "bsp", "won")


def tables(con):
    return [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]


def count(con, table):
    return con.execute('SELECT COUNT(*) FROM "%s"' % table).fetchone()[0]


def uk_time(market_time):
    """bf_hist's market_time is UTC ('2026-07-23T18:07'). races.race_dt is UK clock time, an hour on in BST."""
    t = datetime.strptime(market_time[:16], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
    return t.astimezone(UK).replace(tzinfo=None)


def add_betfair_sp(con):
    """Gives each race the model picked its runners' Betfair SPs from bf_hist, before that table is dropped.

    A race matches the bf_hist market at the same track (venue) that starts within 3 minutes of it.
    Each runner's SP is saved by trap in replay_bsp, a small table (race, trap, SP), which the export
    reads for races with no Betfair market of their own. Races that already have a Betfair market,
    the live ones, are left as they are."""
    have = {r[1] for r in con.execute("PRAGMA table_info(bf_hist)")}
    missing = [c for c in BF_HIST_COLS if c not in have]
    if missing:
        sys.exit("bf_hist has no %s column, so its Betfair SPs can't be read. Nothing was written." % ", ".join(missing))
    by_track = {}
    for mid, venue, at in con.execute("SELECT DISTINCT market_id, venue, market_time FROM bf_hist"):
        by_track.setdefault((venue or "").lower(), []).append((uk_time(at), mid))
    for markets in by_track.values():
        markets.sort()
    races = con.execute("""SELECT DISTINCT r.race_id, r.race_dt, r.track FROM races r
                           JOIN picks p ON p.race_id = r.race_id AND p.source = 'model'
                           WHERE r.market_id IS NULL""").fetchall()
    gap = timedelta(minutes=MATCH_MINUTES)
    found, tied = {}, 0
    for rid, race_dt, track in races:
        try:
            start = datetime.strptime((race_dt or "")[:16], "%Y-%m-%d %H:%M")
        except ValueError:
            continue  # no start time
        markets = by_track.get((track or "").lower(), [])
        near = []
        for at, mid in markets[bisect.bisect_left(markets, (start - gap,)):]:
            if at > start + gap:
                break
            near.append((abs(at - start), mid))
        near.sort()
        if len(near) > 1 and near[0][0] == near[1][0]:
            tied += 1  # two markets just as close: no way to tell which is this race
        elif near:
            found[rid] = near[0][1]

    checked = agree = 0
    for rid, mid in found.items():
        con.execute("""INSERT OR REPLACE INTO replay_bsp(race_id, trap, bsp)
                       SELECT ?, trap, bsp FROM bf_hist WHERE market_id=? AND trap IS NOT NULL AND bsp > 0""", (rid, mid))
        won = con.execute("SELECT winner_trap FROM outcomes WHERE race_id=?", (rid,)).fetchone()
        if won and won[0]:
            checked += 1
            agree += con.execute("SELECT 1 FROM bf_hist WHERE market_id=? AND trap=? AND won=1", (mid, won[0])).fetchone() is not None
    con.commit()
    first, last = con.execute("SELECT MIN(market_time), MAX(market_time) FROM bf_hist").fetchone()
    return {"races": len(races), "matched": len(found), "tied": tied, "checked": checked, "agree": agree,
            "from": uk_time(first).date() if first else None, "to": uk_time(last).date() if last else None}


def projected_sp(con):
    """The Mac's price_snaps (every runner every 5 minutes) -> bf_projected: each runner's last projected SP
    (near price) before the off, which is what the cloud keeps. Returns the number of runners."""
    if "price_snaps" not in tables(con):
        return 0
    con.execute("""INSERT OR REPLACE INTO bf_projected(market_id, selection_id, near, at)
                   SELECT s.market_id, s.selection_id, s.near, MAX(s.at) FROM price_snaps s
                   JOIN bf_markets m ON m.market_id = s.market_id
                   WHERE s.near IS NOT NULL AND s.at < m.race_dt
                   GROUP BY s.market_id, s.selection_id""")
    con.execute("DROP TABLE price_snaps")
    con.commit()
    return count(con, "bf_projected")


def first_day(con):
    """The earliest day the cloud job may still pick races for, which needs db.STATS_DAYS of form before it:
    today, or one of the last 10 days (after that the job stops fetching a day's results) that still has
    a replay to do or live picks on model v1 to re-pick (settle.py)."""
    today = date.today()
    replayed = {r[0] for r in con.execute("""SELECT DISTINCT substr(r.race_dt,1,10) FROM picks p
                                             JOIN races r ON r.race_id = p.race_id WHERE p.mode = 'replay'""")}
    v1 = {r[0] for r in con.execute("""SELECT DISTINCT substr(r.race_dt,1,10) FROM picks p JOIN races r ON r.race_id = p.race_id
                                       WHERE p.mode = 'live' AND p.source = 'model' AND COALESCE(p.version, 'v1') = 'v1'""")}
    recent = [(today - timedelta(days=i)).isoformat() for i in range(settle.KEEP_TRYING_DAYS, 0, -1)]
    todo = [d for d in recent if (d in replay.REPLAY_DAYS and d not in replayed) or d in v1]
    return todo[0] if todo else today.isoformat()


def trim(con, cutoff):
    """Drops the research tables, and races and runs from before cutoff (keeping every pick and outcome
    and their races, and the winners of their dead heats), then vacuums. Returns the row counts before,
    and the tables dropped."""
    before = {t: count(con, t) for t in tables(con)}
    research = [t for t in before if t.startswith("bf_hist")]
    for t in research:
        con.execute('DROP TABLE "%s"' % t)
    con.execute("""CREATE TEMP TABLE keep AS
                     SELECT race_id FROM races WHERE substr(race_dt,1,10) >= ?
                     UNION SELECT race_id FROM picks""", (cutoff,))
    con.execute("DELETE FROM races WHERE race_id NOT IN (SELECT race_id FROM temp.keep)")
    con.execute("DELETE FROM outcomes WHERE race_id NOT IN (SELECT race_id FROM temp.keep)")
    # outcomes keeps only one winner of a dead heat, and the others are found by their own finishing position
    # (db.dead_heat_winner): keep those for every kept race before its runs go
    con.execute("""INSERT OR REPLACE INTO dead_heats(race_id, trap, sp)
                   SELECT ru.race_id, ru.trap, ru.sp FROM runs ru JOIN outcomes o ON o.race_id = ru.race_id
                   WHERE o.n_winners > 1 AND ru.pos = 1 AND ru.race_id IN (SELECT race_id FROM temp.keep)""")
    con.execute("DELETE FROM runs WHERE race_id NOT IN (SELECT race_id FROM races WHERE substr(race_dt,1,10) >= ?)", (cutoff,))
    con.execute("DROP TABLE temp.keep")
    con.commit()
    con.execute("VACUUM")
    return before, research


def main():
    ap = argparse.ArgumentParser(description="Make the trimmed database the cloud job starts from.")
    ap.add_argument("source", help="the database to copy, e.g. ~/greyhounds/greyhounds.db")
    ap.add_argument("--days", type=int, default=db.STATS_DAYS,
                    help="days of races and form to keep (default %d, the days the win rates count)" % db.STATS_DAYS)
    ap.add_argument("--out", default=os.path.join(db.HERE, "seed", "greyhounds.db.gz"), help="where to write the .gz")
    a = ap.parse_args()

    source = os.path.abspath(os.path.expanduser(a.source))
    out = os.path.abspath(os.path.expanduser(a.out))
    if not os.path.exists(source):
        sys.exit("There's no database at %s." % source)
    if not out.endswith(".gz"):
        sys.exit("--out should end in .gz.")
    if out == source:
        sys.exit("--out would overwrite the source database.")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    work = os.path.join(os.path.dirname(out), ".seed-working-copy.db")  # removed at the end
    try:
        seed(source, work, out, a.days)
    finally:
        for p in (work, work + "-journal"):
            if os.path.exists(p):
                os.remove(p)


def seed(source, work, out, days):
    for p in (work, work + "-journal"):
        if os.path.exists(p):
            os.remove(p)
    # a consistent snapshot, even if research code is writing to the source right now
    src = sqlite3.connect("file:%s?mode=ro" % urllib.parse.quote(source), uri=True)
    con = sqlite3.connect(work)
    src.backup(con)
    src.close()
    print("Copied %s (%.1f MB)." % (source, db.size_mb(source)))
    con.row_factory = sqlite3.Row  # as db.connect() sets it, for replay.py
    con.executescript(db.SCHEMA)   # the cloud's tables (bf_projected, bet365_prices...), where they're missing

    n = replay.run(con)
    have = con.execute("""SELECT COUNT(*) FROM picks WHERE mode='replay' AND source='model' AND version=?""",
                       (replay.WF_LABEL,)).fetchone()[0]
    print("Replays: %s walk-forward picks (%s), %s of them loaded now from replay_v4.csv."
          % (format(have, ","), replay.WF_LABEL, format(n, ",")))

    if "bf_hist" in tables(con):
        bf = add_betfair_sp(con)
        print("Betfair SP from bf_hist, which has %s to %s:" % (bf["from"], bf["to"]))
        print("  %s of %s races the model picked matched a market at the same track, starting within %d minutes."
              % (format(bf["matched"], ","), format(bf["races"], ","), MATCH_MINUTES))
        if bf["tied"]:
            print("  %s left without one: two markets were just as close."
                  % ("1 race was" if bf["tied"] == 1 else "%s races were" % format(bf["tied"], ",")))
        if bf["agree"] == bf["checked"]:
            print("  Check: Betfair's winner is the official winner in all %s of them with a result." % format(bf["checked"], ","))
        else:
            print("  Check: Betfair's winner is the official winner in only %s of the %s with a result. "
                  "The others may be matched to the wrong race: look into it before uploading."
                  % (format(bf["agree"], ","), format(bf["checked"], ",")))
    else:
        print("No bf_hist table, so no Betfair SPs were added.")

    n = projected_sp(con)
    print("Betfair projected SP: %s runners, from the Mac's price snapshots." % format(n, ","))

    first = first_day(con)
    cutoff = (date.fromisoformat(first) - timedelta(days=days)).isoformat()
    before, research = trim(con, cutoff)
    ok = con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    after = {t: count(con, t) for t in tables(con)}
    con.close()
    if not ok:
        sys.exit("The trimmed copy failed SQLite's integrity check, so nothing was written.")

    if research:
        print("Dropped the research tables: %s." % ", ".join("%s (%s rows)" % (t, format(before[t], ",")) for t in research))
    why = "today" if first == date.today().isoformat() else "%s, which the cloud job may still pick or replay" % first
    print("Kept races and runs from %s on (%d days before %s), plus every race with a pick and its outcome:" % (cutoff, days, why))
    for t in after:
        print("  %-11s %9s of %s" % (t, format(after[t], ","), format(before.get(t, 0), ",")))
    known = set(re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", db.SCHEMA))
    extra = [t for t in after if t not in known]
    if extra:
        print("Note: the cloud job doesn't use these tables, which were kept: %s." % ", ".join(extra))
    if days < db.STATS_DAYS:
        print("Note: the trap and trainer win rates count %d days of form (db.STATS_DAYS). With --days %d, the cloud's "
              "count less form than the research copy's for the next %d days." % (db.STATS_DAYS, days, db.STATS_DAYS - days))

    mb = db.size_mb(work)
    if mb > db.MAX_MB:
        sys.exit("The trimmed copy is %.1f MB, over the %d MB the cloud job takes, so nothing was written. "
                 "Try fewer days, e.g. --days %d." % (mb, db.MAX_MB, max(30, days * 2 // 3)))
    db.pack(work, out)
    print("Seed: %.1f MB, %.1f MB gzipped: %s" % (mb, db.size_mb(out), out))
    print("Upload that file to Supabase: Storage, bucket greyhounds. Keep its name, greyhounds.db.gz.")


if __name__ == "__main__":
    main()
