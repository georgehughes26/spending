"""Shared helpers: list a day's UK races and pull their results into the database."""
import sys
from datetime import date as _date

import db
import rp


def today():
    return _date.today().isoformat()


def gb_races(day, cache_ok=False):
    """[(meeting, race)] for every UK (GB) race on a date."""
    out = []
    for m in rp.meetings(day, cache_ok=cache_ok):
        if str(m.get("meeting_abandoned")) == "1":
            continue
        for r in m.get("races") or []:
            if (r.get("country") or "").upper() != "GB":
                continue
            out.append((m, r))
    return out


def rp_pick_of(race):
    try:
        return int(race.get("dogTrap")), race.get("dogName")
    except (TypeError, ValueError):
        return None


def collect_results(con, day, quiet=False):
    """Download the full result of every UK race on `day` that we don't have yet."""
    past = day < today()
    races = gb_races(day, cache_ok=past)
    done = skipped = 0
    for i, (m, r) in enumerate(races, 1):
        rid = str(r["raceId"])
        if con.execute("SELECT 1 FROM runs WHERE race_id=? LIMIT 1", (rid,)).fetchone():
            skipped += 1
            continue
        rtime = (r.get("raceDate") or "")[11:16]
        trk = rp.race_results(rid, r.get("trackId") or m.get("track_id"), day, rtime, cache_ok=past)
        if trk and db.save_result_meeting(con, trk, rid, rp_pick_of(r)):
            done += 1
        if not quiet:
            sys.stdout.write("\r  %s  results %d/%d  (%s)        " % (day, i, len(races), m.get("track")))
            sys.stdout.flush()
        if i % 25 == 0:
            con.commit()
    con.commit()
    if not quiet:
        sys.stdout.write("\r  %s  %d races with results (%d new)%s\n" % (day, done + skipped, done, " " * 20))
    return done


def collect_outcomes_light(con, day):
    """Results for a whole day using one request per meeting (about 15 a day, not 160)."""
    past = day < today()
    meets = {}
    for m, r in gb_races(day, cache_ok=past):
        meets.setdefault((m.get("track_id"), m.get("track")), []).append(r)
    total = 0
    for (tid, name), races in meets.items():
        last = races[-1]
        trk = rp.race_results(str(last["raceId"]), tid, day, (last.get("raceDate") or "")[11:16], cache_ok=past)
        n = db.save_outcomes_light(con, trk) if trk else 0
        total += n
        print("  %-16s %d results" % (name, n))
    con.commit()
    return total
