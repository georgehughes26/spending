"""SETTLE: grade live picks against results.

    python3 settle.py

- Today's finished races: from Betfair, minutes after each race (provisional:
  winner + Betfair Starting Price, shown as 'BSP 3.45').
- Earlier days: from GBGB's official results (published the next day). These
  replace the Betfair ones, so P/L ends up at the bookmakers' SP.
daily.py runs this for you each morning; run it in the evening for same-day results.
"""
import json

import db
import gbgb
import rp
from collect import today
from evening import add_fav_picks


def settle_betfair(con, days=None):
    """Winners and Betfair Starting Prices for started races (today and yesterday by default).

    Every runner's BSP is kept in the bsp table. A result is only written if the race has none yet,
    so official GBGB results are never overwritten by Betfair."""
    import betfair
    from datetime import date, timedelta
    days = days or [today(), (date.today() - timedelta(days=1)).isoformat()]
    rows = con.execute("""SELECT r.race_id, r.market_id FROM races r
                          WHERE r.market_id IS NOT NULL AND substr(r.race_dt,1,10) IN (%s) AND r.race_dt <= ?
                            AND (NOT EXISTS (SELECT 1 FROM outcomes o WHERE o.race_id = r.race_id)
                                 OR NOT EXISTS (SELECT 1 FROM bsp b WHERE b.market_id = r.market_id)
                                 OR EXISTS (SELECT 1 FROM outcomes o WHERE o.race_id = r.race_id
                                            AND o.source = 'betfair' AND COALESCE(o.winner_sp,'') = ''))"""
                       % ",".join("?" * len(days)), tuple(days) + (db.now(),)).fetchall()
    if not rows:
        return 0
    by_market = {r["market_id"]: r["race_id"] for r in rows}
    res = betfair.results(list(by_market))
    n = 0
    for mid, x in res.items():
        rid = by_market[mid]
        for sel, v in x["bsp"].items():
            con.execute("INSERT OR REPLACE INTO bsp(market_id, selection_id, bsp, won) VALUES(?,?,?,?)",
                        (mid, sel, v, 1 if sel in x["winners"] else 0))
        traps = {r["selection_id"]: (r["trap"], r["name"]) for r in
                 con.execute("SELECT selection_id, trap, name FROM bf_runners WHERE market_id=?", (mid,))}
        prev = con.execute("SELECT source, winner_sp FROM outcomes WHERE race_id=?", (rid,)).fetchone()
        if prev:
            # Betfair publishes the starting price a few minutes after the race: fill it in later
            if prev["source"] == "betfair" and not prev["winner_sp"] and x["bsp"]:
                w_bsp = x["bsp"].get(x["winners"][0])
                priced = sorted(((v, traps[s][0]) for s, v in x["bsp"].items() if s in traps))
                con.execute("UPDATE outcomes SET winner_sp=?, fav_trap=?, fav_sp=?, winner_fav=? WHERE race_id=?",
                            ("BSP %.2f" % w_bsp if w_bsp else "", priced[0][1] if priced else None,
                             "BSP %.2f" % priced[0][0] if priced else None,
                             "F" if priced and priced[0][1] == traps.get(x["winners"][0], (None,))[0] else "", rid))
            continue
        winners = [traps[s] for s in x["winners"] if s in traps]
        if not winners:
            continue
        priced = sorted(((v, traps[s][0]) for s, v in x["bsp"].items() if s in traps))
        fav_trap, fav_bsp = (priced[0][1], priced[0][0]) if priced else (None, None)
        w_bsp = x["bsp"].get(x["winners"][0])
        con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, winner_fav,
                         n_winners, fav_trap, fav_sp, runners, source) VALUES(?,?,?,?,?,?,?,?,?,'betfair')""",
                    (rid, winners[0][0], winners[0][1], "BSP %.2f" % w_bsp if w_bsp else "",
                     "F" if fav_trap == winners[0][0] else "", len(winners), fav_trap,
                     "BSP %.2f" % fav_bsp if fav_bsp else None, len(traps)))
        n += 1
    con.commit()
    return n


KEEP_TRYING_DAYS = 10  # a race with no official result after this long (abandoned, say) is left as it is


def gbgb_wanted(con, since=None):
    """{day: GBGB track names, lower case} for earlier days with a live pick whose official result isn't complete:
      - no GBGB result yet, or one from before who ran was saved;
      - the winner's SP, or another dog's, still to come (outcomes.ran's no_sp: GBGB can post a result before
        every SP is typed in, and a loser's SP is only ever read from GBGB's copy of the race);
      - on the day after the race, a pick GBGB shows as a non-runner: asked again till that day's out, in case
        its result was only still to be typed in."""
    from datetime import date, timedelta
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    want = {}
    for r in con.execute("""SELECT substr(r.race_dt,1,10) AS day, r.track, p.name, o.source, o.winner_sp, o.ran
                            FROM picks p JOIN races r ON r.race_id = p.race_id
                            LEFT JOIN outcomes o ON o.race_id = p.race_id
                            WHERE p.mode='live' AND p.source='model' AND NOT """ + db.handicap_sql("r") + """
                              AND substr(r.race_dt,1,10) < ? AND substr(r.race_dt,1,10) >= ?""", (today(), since or "")):
        ran = json.loads(r["ran"]) if r["ran"] else None
        done = (r["source"] == "gbgb" and ran is not None and bool(r["winner_sp"]) and ran.get("no_sp") == 0
                and not (r["day"] >= yesterday and db.not_in_ran(r["ran"], r["name"])))
        if not done:
            want.setdefault(r["day"], set()).add(gbgb.gb_track(r["track"] or "").lower())
    return want


def settle_gbgb_past(con, throttle=True):
    """Official results for earlier days whose live picks' official results aren't complete (gbgb_wanted). With
    throttle, a day is asked about every 30 minutes while it's yesterday (the job runs 06:00 to 22:45 UTC), then
    once a day, for KEEP_TRYING_DAYS (gbgb.due). A day whose results are already held in full (gbgb_days) only
    has the meetings at those picks' tracks asked for again: one request for the day's list, one a meeting."""
    from datetime import date, timedelta
    oldest = (date.today() - timedelta(days=KEEP_TRYING_DAYS)).isoformat()
    total = 0
    for d, tracks in sorted(gbgb_wanted(con, oldest if throttle else None).items()):
        if throttle and not gbgb.due(con, d):
            continue
        if throttle:
            gbgb.tried(con, d)
        some = tracks if gbgb.have_day(con, d) else None
        print("Official results for %s (GBGB%s)..." % (d, ", %d track%s" % (len(some), "" if len(some) == 1 else "s")
                                                           if some else ""))
        total += gbgb.settle_live(con, d, some)
    return total


def repick_v1_with_v2(con):
    """Re-pick live races that still carry an old v1 pick, with model v2, once GBGB has the full line-up.

    Fair: v2 only reads form from before each race (db.history_runs(..., race_dt)), so the result
    of the race itself is never used. Marked version 'v2-repick' so these stay identifiable."""
    import model
    from datetime import datetime
    if not model.v2_params():
        return 0
    fmt = "%Y-%m-%d %H:%M"
    rows = con.execute("""SELECT p.race_id, r.race_dt, r.track, r.distance, r.grade FROM picks p
                          JOIN races r ON r.race_id = p.race_id
                          WHERE p.mode='live' AND p.source='model' AND COALESCE(p.version,'v1') = 'v1'
                            AND NOT """ + db.handicap_sql("r")).fetchall()   # handicaps are never scored
    n = 0
    stats_cache = {}
    for ra in rows:
        day = ra["race_dt"][:10]
        cands = con.execute("""SELECT race_id, race_dt FROM races WHERE race_id LIKE 'g%' AND COALESCE(trial,0)=0
                               AND substr(race_dt,1,10)=? AND lower(track)=lower(?)""",
                            (day, gbgb.gb_track(ra["track"]))).fetchall()
        t = datetime.strptime(ra["race_dt"][:16], fmt)
        best = min(cands, key=lambda c: abs((datetime.strptime(c["race_dt"][:16], fmt) - t).total_seconds()), default=None)
        if not best or abs((datetime.strptime(best["race_dt"][:16], fmt) - t).total_seconds()) > 120:
            continue
        g = con.execute("SELECT * FROM races WHERE race_id=?", (best["race_id"],)).fetchone()
        if db.is_handicap(g["grade"], g["hcap"]):   # GBGB's copy says handicap: never scored either
            continue
        field = con.execute("SELECT dog_id, name, trap FROM runs WHERE race_id=?", (g["race_id"],)).fetchall()
        if len(field) < 2:
            continue
        if day not in stats_cache:
            stats_cache[day] = db.stats_before(con, day)
        runners = [{"trap": f["trap"], "dog_id": f["dog_id"], "name": f["name"],
                    "runs": db.history_runs(con, f["dog_id"], g["race_dt"])} for f in field]
        ranked, version = model.pick({"track_id": g["track_id"], "distance": g["distance"], "grade": g["grade"]},
                                     runners, g["race_dt"], stats_cache[day])
        if version not in ("v2", "v3", "v4"):
            continue
        top = ranked[0]
        # keep the original 'created' time: the pick stands for the same pre-race moment
        con.execute("""UPDATE picks SET trap=?, name=?, score=?, margin=?, version=?, coverage=?
                       WHERE race_id=? AND mode='live' AND source='model'""",
                    (top["trap"], top["name"], top["total"], round(top["total"] - ranked[1]["total"], 4),
                     version + "-repick", model.coverage(ranked), ra["race_id"]))
        n += 1
    con.commit()
    return n


def settle_all(con):
    try:
        n = settle_gbgb_past(con)
        if n:
            print("  %d races confirmed with official results and SP" % n)
        n = repick_v1_with_v2(con)
        if n:
            print("  %d older v1 picks re-picked with model v2 (pre-race form only)" % n)
    except rp.Blocked:
        con.commit()
        print("GBGB is blocking or busy - official results will be picked up next run.")
    try:
        n = settle_betfair(con)
        print("Today so far: %d races settled from Betfair (provisional, Betfair SP)" % n)
    except Exception as e:  # Betfair not set up, or a network problem: not fatal
        print("Betfair results skipped: %s" % e)
    live = {r[0] for r in con.execute("SELECT race_id FROM picks WHERE mode='live'")}
    add_fav_picks(con, "live", live)


def main():
    import export_dashboard
    import report
    con = db.connect()
    settle_all(con)
    report.print_summary(con, mode="live", day=today(), title="Today (%s)" % today())
    report.print_summary(con, mode="live", title="All live days")
    con.close()
    export_dashboard.main()


if __name__ == "__main__":
    main()
