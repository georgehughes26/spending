"""AUDIT: prove the data and the backtest are right.

    python3 audit.py            # all checks, plus 3 races to spot-check by eye
    python3 audit.py --cards 10 # cross-check against 10 of today's race cards

1. Data health    - every race has exactly one winner, SPs readable, favourites found.
2. No look-ahead  - backtest picks only ever used runs from BEFORE that race.
3. Cross-check    - GBGB's official times/positions (backtest data) vs the form on
                    Racing Post's race cards: two independent sources for the same runs.
4. Spot-check     - prints races with every input the model used and a link to
                    the Racing Post result page, so you can compare by eye.
"""
import argparse
import random

import db
import model
import rp
from collect import gb_races, today

RESULT_URL = ("https://greyhoundbet.racingpost.com/#result-meeting-result/"
              "race_id={race_id}&track_id={track_id}&r_date={d}&r_time={t}")


def health(con):
    print("\n1. DATA HEALTH")
    n_races = con.execute("SELECT COUNT(*) FROM races").fetchone()[0]
    n_out = con.execute("SELECT COUNT(*) FROM outcomes").fetchone()[0]
    n_runs = con.execute("SELECT COUNT(*) FROM runs").fetchone()[0]
    no_win = con.execute("""SELECT COUNT(*) FROM races r WHERE EXISTS (SELECT 1 FROM runs u WHERE u.race_id=r.race_id)
                            AND NOT EXISTS (SELECT 1 FROM runs u WHERE u.race_id=r.race_id AND u.pos=1)""").fetchone()[0]
    dh = con.execute("SELECT COUNT(*) FROM outcomes WHERE n_winners > 1").fetchone()[0]
    no_time = con.execute("SELECT COUNT(*) FROM runs WHERE adj_time IS NULL AND pos < 7").fetchone()[0]
    bad_sp = sum(1 for (sp,) in con.execute("SELECT winner_sp FROM outcomes") if db.sp_decimal(sp) is None)
    no_fav = con.execute("SELECT COUNT(*) FROM outcomes WHERE fav_trap IS NULL").fetchone()[0]
    odd_time = con.execute("""SELECT COUNT(*) FROM runs u JOIN races r ON r.race_id=u.race_id
                              WHERE u.adj_time IS NOT NULL AND (u.adj_time < r.distance/20.0 OR u.adj_time > r.distance/13.0)""").fetchone()[0]
    print("  races %d | with results %d | dog-runs %d" % (n_races, n_out, n_runs))
    for label, v, total in [("races with results but no winner", no_win, n_out),
                            ("dead heats (handled, split stakes)", dh, n_out),
                            ("winner SP unreadable", bad_sp, n_out),
                            ("no favourite flagged", no_fav, n_out),
                            ("finishers with no time", no_time, n_runs),
                            ("times outside a sane speed range", odd_time, n_runs)]:
        pct = 100.0 * v / total if total else 0
        flag = "OK " if pct < 2 else "CHECK"
        print("  [%s] %-38s %5d  (%.1f%%)" % (flag, label, v, pct))


def lookahead(con, sample=200):
    print("\n2. NO LOOK-AHEAD (backtest)")
    races = con.execute("""SELECT DISTINCT r.race_id, r.race_dt FROM picks p JOIN races r ON r.race_id=p.race_id
                           WHERE p.mode='backtest' AND p.source='model'""").fetchall()
    races = random.sample(races, min(sample, len(races)))
    leaks = 0
    for ra in races:
        for f in con.execute("SELECT dog_id FROM runs WHERE race_id=?", (ra["race_id"],)):
            for h in db.history_runs(con, f["dog_id"], ra["race_dt"]):
                if h["date"] >= ra["race_dt"]:
                    leaks += 1
    print("  [%s] checked %d races: %d runs from the future used" % ("OK " if leaks == 0 else "FAIL", len(races), leaks))


def cross_check(con, n_cards):
    print("\n3. CROSS-CHECK vs Racing Post race cards (%d of today's cards)" % n_cards)
    races = gb_races(today(), cache_ok=False)
    random.shuffle(races)
    compared = t_ok = p_ok = 0
    mismatches = []
    for m, r in races[:n_cards]:
        dogs = rp.card_form(str(r["raceId"]), today()) or []
        for d in dogs:
            for f in d.get("forms") or []:
                # same dog, same race, from the other source (GBGB results)
                row = con.execute("""SELECT u.adj_time, u.pos FROM runs u JOIN races r ON r.race_id=u.race_id
                                     WHERE lower(u.name)=lower(?) AND r.race_dt=?""",
                                  (d.get("dogName") or "", (f.get("raceTime") or "")[:16])).fetchone()
                if not row:
                    continue
                compared += 1
                card_t = db._f(f.get("calcRTimes"))
                card_p = db._pos(f.get("rOutcomeId") or f.get("outcomeDesc"))
                if card_t is None or row["adj_time"] is None or abs(card_t - row["adj_time"]) <= 0.02:
                    t_ok += 1
                else:
                    mismatches.append("%s %s: card %.2f vs ours %.2f" % (d.get("dogName"), f.get("resultDate"), card_t, row["adj_time"]))
                if card_p == row["pos"]:
                    p_ok += 1
    if not compared:
        print("  nothing to compare yet - run the backtest first so the database has recent results")
        return
    print("  runs compared: %d" % compared)
    print("  [%s] adjusted times match (within 0.02s): %.1f%%" % ("OK " if t_ok / compared > 0.97 else "CHECK", 100.0 * t_ok / compared))
    print("  [%s] finishing positions match:         %.1f%%" % ("OK " if p_ok / compared > 0.99 else "CHECK", 100.0 * p_ok / compared))
    for x in mismatches[:8]:
        print("     mismatch: " + x)


def spot_check(con, n=3):
    print("\n4. SPOT-CHECK - open each link and compare")
    races = con.execute("""SELECT r.* FROM races r JOIN picks p ON p.race_id=r.race_id
                           WHERE p.mode='backtest' AND p.source='model'""").fetchall()
    for ra in random.sample(races, min(n, len(races))):
        d, t = ra["race_dt"][:10], ra["race_dt"][11:16]
        print("\n  %s %s %s %sm %s" % (d, t, ra["track"], ra["distance"], ra["grade"]))
        print("  " + RESULT_URL.format(race_id=ra["race_id"], track_id=ra["track_id"], d=d, t=t))
        field = con.execute("SELECT * FROM runs WHERE race_id=? ORDER BY trap", (ra["race_id"],)).fetchall()
        runners = [{"trap": f["trap"], "dog_id": f["dog_id"], "name": f["name"],
                    "runs": db.history_runs(con, f["dog_id"], ra["race_dt"])} for f in field]
        ranked = {x["trap"]: x for x in model.score_race(
            {"track_id": ra["track_id"], "distance": ra["distance"], "grade": ra["grade"]}, runners)}
        v2, _ = model.pick({"track_id": ra["track_id"], "distance": ra["distance"], "grade": ra["grade"]},
                           runners, ra["race_dt"], db.stats_before(con, ra["race_dt"][:10]))
        v2 = {x["trap"]: x for x in v2}
        for f, rn in zip(field, runners):
            x = ranked[f["trap"]]
            print("   T%d %-20s fin %d  SP %-6s | v2 win chance %4.1f%% | v1 score %.3f"
                  % (f["trap"], f["name"], f["pos"], f["sp"], 100 * v2[f["trap"]]["total"], x["total"]))
            for h in rn["runs"][:3]:
                print("        %s  T%d  %dm %-4s fin %d  %s  %s" % (h["date"], h["trap"], h["distance"], h["grade"],
                                                             h["pos"], h["adj_time"] or "-", h["remarks"]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cards", type=int, default=5)
    args = ap.parse_args()
    con = db.connect()
    health(con)
    lookahead(con)
    if args.cards > 0:
        try:
            cross_check(con, args.cards)
        except rp.Blocked:
            print("\n3. CROSS-CHECK skipped: Racing Post is blocking requests right now.")
    else:
        print("\n3. CROSS-CHECK skipped (--cards 0)")
    spot_check(con)


if __name__ == "__main__":
    main()
