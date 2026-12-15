"""Greyhound Board of Great Britain (GBGB) results: the official source, used for the backtest.

One request per meeting gives every runner's position, SP, market position,
sectional, comments and going-adjusted time. A whole day is about 20 requests.
"""
import json
import sys

import db
import rp
from collect import today

API = "https://api.gbgb.org.uk/api"
REFERER = "https://www.gbgb.org.uk/"
DELAY = 2.0


def _get(path, params, cache_ok):
    return rp._get(path, params, cache_ok=cache_ok, base=API, delay=DELAY, referer=REFERER)


def meetings_on(day):
    """[(meeting_id, track)] for a date, from the day's winners list."""
    past = day < today()
    out, page = {}, 1
    while True:
        d = _get("/results", {"page": page, "itemsPerPage": 200, "date": day}, cache_ok=past)
        if not d:
            break
        for it in d.get("items") or []:
            out[it["meetingId"]] = it.get("trackName")
        if page >= int((d.get("meta") or {}).get("pageCount") or 1):
            break
        page += 1
    return sorted(out.items())


def _dt(race):
    dd, mm, yy = race["raceDate"].split("/")
    return "%s-%s-%s %s" % (yy, mm, dd, (race.get("raceTime") or "")[:5])


def _btn(x):
    s = (x or "").strip().upper()
    if not s:
        return None
    tab = {"SH": 0.1, "HD": 0.2, "NK": 0.3, "DH": 0.0}
    if s in tab:
        return tab[s]
    s = s.replace("\u00bc", ".25").replace("\u00bd", ".5").replace("\u00be", ".75")
    try:
        return float(s.split()[0])
    except (ValueError, IndexError):
        return None


def save_meeting(con, data):
    """Store every race of a GBGB meeting, trials included (as form only).
    Race ids get a 'g' prefix, dog ids too. Returns the number of betting races stored."""
    saved = 0
    for meet in data or []:
        track = meet.get("trackName")
        for r in meet.get("races") or []:
            runners = [t for t in r.get("traps") or [] if t.get("dogId")]
            runners = [t for t in runners if t.get("resultPosition") is not None or t.get("resultRunTime")]
            if len(runners) < 2:
                continue
            trial = 0 if any(t.get("SP") for t in runners) else 1
            rid = "g%s" % r["raceId"]
            con.execute("""INSERT OR REPLACE INTO races(race_id, race_dt, track_id, track, distance, grade, country, going, trial, hcap)
                           VALUES(?,?,?,?,?,?,?,?,?,?)""",
                        (rid, _dt(r), "gb:" + (track or ""), track, int(float(r.get("raceDistance") or 0)),
                         r.get("raceClass"), "GB", db._going(r.get("raceGoing")), trial, 1 if r.get("raceHandicap") else 0))
            for t in runners:
                con.execute("""INSERT OR REPLACE INTO runs(race_id, dog_id, name, trap, pos, adj_time, remarks, sp, fav,
                                 sec, btn, wt, trainer) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                            (rid, "g%s" % t["dogId"], t.get("dogName"), db._pos(t.get("trapNumber")),
                             db._pos(t.get("resultPosition")), db._f(t.get("resultAdjustedTime")),
                             t.get("resultComment") or "", t.get("SP") or "",
                             "F" if t.get("resultMarketPos") == 1 else "",
                             db._f(t.get("resultSectionalTime")), _btn(t.get("resultBtnDistance")),
                             db._f(t.get("resultDogWeight")), t.get("trainerName")))
                con.execute("""INSERT OR REPLACE INTO dog_info(dog_id, born, sex, season, sire, dam) VALUES(?,?,?,?,?,?)""",
                            ("g%s" % t["dogId"], t.get("dogBorn"), t.get("dogSex"), t.get("dogSeason"),
                             t.get("dogSire"), t.get("dogDam")))
            if not trial:
                db._save_outcome(con, rid)
                saved += 1
    return saved


# Racing Post / Betfair track name -> GBGB track name: kept in db.py, so db.gbgb_race matches races the same way.
TRACK_ALIASES = db.TRACK_ALIASES
gb_track = db.gb_track


def have_day(con, day):
    return con.execute("SELECT 1 FROM gbgb_days WHERE day=?", (day,)).fetchone() is not None


def due(con, day):
    """Whether to ask GBGB about `day` this run. The job runs every 15 minutes; each day is asked about at
    most every 30 minutes while it's recent, so yesterday's results are found soon after they're out and the
    morning's picks can go early (one request a time while they aren't), then once a day."""
    from datetime import date, datetime, timedelta
    row = con.execute("SELECT at FROM gbgb_tries WHERE day=?", (day,)).fetchone()
    if not row:
        return True
    hours = (datetime.now() - datetime.strptime(row[0], "%Y-%m-%d %H:%M")).total_seconds() / 3600
    recent = day >= (date.today() - timedelta(days=1)).isoformat()
    return hours >= (25 / 60 if recent else 24)  # 25 minutes: a run can start a minute or two after the quarter hour


def tried(con, day):
    con.execute("INSERT OR REPLACE INTO gbgb_tries(day, at) VALUES(?,?)", (day, db.now()))
    con.commit()


def mark_day(con, day, n):
    if day < today():  # only a finished day is complete
        con.execute("INSERT OR REPLACE INTO gbgb_days(day, races, fetched) VALUES(?,?,?)", (day, n, db.now()))


def collect_day(con, day, quiet=False):
    past = day < today()
    meets = meetings_on(day)
    n = 0
    for i, (mid, track) in enumerate(meets, 1):
        data = _get("/results/meeting/%s" % mid, {}, cache_ok=past)
        n += save_meeting(con, data)
        if not quiet:
            sys.stdout.write("\r  %s  meetings %d/%d  (%s)          " % (day, i, len(meets), track))
            sys.stdout.flush()
    if meets:
        mark_day(con, day, n)
    con.commit()
    if not quiet:
        sys.stdout.write("\r  %s  %d races from %d meetings%s\n" % (day, n, len(meets), " " * 20))
    return n


def who_ran(traps):
    """outcomes.ran for a GBGB result: how many dogs it lists, the trap and name of each that ran (one with a
    finishing position, an SP or a run time), and how many of those have no SP yet (no_sp). A non-runner is
    listed with none of them, and a reserve that replaced a dog is listed in its place. db.didnt_run reads it,
    and settle.settle_gbgb_past asks GBGB again while no_sp isn't 0."""
    listed = [t for t in traps if t.get("dogId")]
    ran = [t for t in listed if t.get("resultPosition") is not None or t.get("SP") or t.get("resultRunTime")]
    return {"listed": len(listed),
            "ran": [[db._pos(t.get("trapNumber")), t.get("dogName") or ""] for t in ran],
            "no_sp": sum(1 for t in ran if not t.get("SP"))}


def settle_live(con, day, tracks=None):
    """Settle the day's live picks from GBGB results (no Racing Post requests).

    Matches each GBGB race to the Racing Post race we picked by track and start
    time (within 2 minutes). Also stores the full results as form history.
    An official result already held is updated when GBGB's has changed (an SP or a dog typed in since).
    tracks: only the meetings at these tracks (GBGB's names, lower case), for a day already held in full
    (gbgb_days); None asks for every meeting, and marks the day as held.
    """
    from datetime import datetime
    past = day < today()
    fmt = "%Y-%m-%d %H:%M"
    settled = 0
    stored = 0
    meets = meetings_on(day)
    for mid, track in meets:
        if tracks is not None and (track or "").lower() not in tracks:
            continue
        data = _get("/results/meeting/%s" % mid, {}, cache_ok=past)
        stored += save_meeting(con, data)
        for meet in data or []:
            gname = (meet.get("trackName") or "").lower()
            cands = [c for c in con.execute("""SELECT race_id, race_dt, track FROM races
                                   WHERE substr(race_dt,1,10)=? AND race_id NOT LIKE 'g%'""", (day,)).fetchall()
                     if gb_track(c["track"] or "").lower() == gname]
            for r in meet.get("races") or []:
                runners = [t for t in r.get("traps") or [] if t.get("dogId")]
                winners = [t for t in runners if t.get("resultPosition") == 1]
                if not winners or not cands:
                    continue
                try:
                    dt = datetime.strptime(_dt(r), fmt)
                except ValueError:
                    continue  # no start time (a trial): nothing to match
                best = min(cands, key=lambda c: abs((datetime.strptime(c["race_dt"], fmt) - dt).total_seconds()))
                if abs((datetime.strptime(best["race_dt"], fmt) - dt).total_seconds()) > db.GBGB_MATCH_S:
                    continue
                favs = sorted([t for t in runners if t.get("resultMarketPos") == 1], key=lambda t: db._pos(t.get("trapNumber")))
                w = winners[0]
                row = (db._pos(w.get("trapNumber")), w.get("dogName"), w.get("SP") or "",
                       "F" if w.get("resultMarketPos") == 1 else "", len(winners),
                       db._pos(favs[0].get("trapNumber")) if favs else None,
                       favs[0].get("SP") if favs else None, len(runners), json.dumps(who_ran(runners)))
                prev = con.execute("""SELECT source, winner_trap, winner_name, winner_sp, winner_fav, n_winners, fav_trap,
                                        fav_sp, runners, ran FROM outcomes WHERE race_id=?""", (best["race_id"],)).fetchone()
                official = prev is not None and prev["source"] == "gbgb"
                if official and tuple(prev)[1:] == row:
                    continue
                # Not official yet (Betfair, bet365, manual): replaced. Already official: updated, as GBGB may have
                # typed in an SP or a dog since, and results settled before who ran was saved get it.
                con.execute("""INSERT OR REPLACE INTO outcomes(race_id, winner_trap, winner_name, winner_sp, winner_fav,
                                 n_winners, fav_trap, fav_sp, runners, ran, source) VALUES(?,?,?,?,?,?,?,?,?,?,'gbgb')""",
                            (best["race_id"],) + row)
                settled += 0 if official else 1
        print("  %-16s done" % track)
    if meets and tracks is None:
        mark_day(con, day, stored)
    con.commit()
    return settled
