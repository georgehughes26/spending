"""The live BETS (model v4, from 10 Dec 2026), one row per bet with its prices and P/L in units.

    python3 bets.py      # writes export/bets.json; job.py sends the same rows to the page's gh_bets table

Copied from export_bets.py in the research copy, without the prices that were dropped (first and average
Betfair price, and Betfair's historic files).

Bet rule: the model's top pick at 40%+ win chance = 1 unit, 50%+ = 2 units. Races skipped for thin form
(coverage under 0.5) never bet, and only picks made before the off count. Handicap races (graded HC or HP,
db.is_handicap) never bet: their picks from 10 to 15 Dec 2026 were taken out (the backup is in backup/).
Prices per bet (decimal odds):
  b365       the first bet365 price seen (MoviOdds, via the Edge Function), and b365_at when it was seen
  bookie_sp  our dog's bookmaker SP, won or lost: bet365's on the day (MoviOdds, bet365_results: its SP if
             placed with one, else its final price), until GBGB's official one replaces it the morning after
             (outcomes for a winner; for any dog, GBGB's copy of the race in runs, db.gbgb_race). Only a winner's
             changes the units, and a winner's is always a real SP: bet365's from its 1st place, or GBGB's (the
             Edge Function never gives a winner its final price instead).
P/L in units, two ways:
  pl_b365    bet365 with Best Odds Guaranteed: a winner is paid at the bigger of the bet365 price and the
             bookmaker SP (just the bet365 price until the bookmaker SP is known), no commission
  pl_bookie  bookmaker SP. A winner whose SP isn't in yet (Betfair's same-day result has none) is counted at its
             bet365 price until it is, so the bookmaker SP total has the same bets as the bet365 one; with no
             bet365 price either, it has no figure until then.
No Betfair SP (Dec 2026): Betfair's delayed app key never returns a projected or actual SP. The 2026 test
(model_v4_test.json) still has Betfair SP figures, from Betfair's historic files.
Results: GBGB's official one (outcomes) when it's in. Before that, bet365's same-day result (bet365_results),
else Betfair's; both are marked provisional. A loser costs its stake at any price. A dead heat splits the stake: outcomes keeps only one of the
winners, so the others are found by their own finishing position (db.dead_heat_winner).
Non-runners: a bet on a dog that didn't run is void, 0 units (the stake back), even if a reserve ran from its trap
and won or lost, as bookmakers settle a bet at an early price on a named dog (db.didnt_run). A reserve is seen on
the day; a dog taken out with its trap left empty only from GBGB's official result the morning after.
"""
import json
import os

import db

BET_MIN, BET_TWO = 0.40, 0.50
MIN_COVERAGE = 0.5


def stake_for(chance):
    return 2 if chance >= BET_TWO else 1 if chance >= BET_MIN else 0


def rows(con, handicaps=False):
    """Every bet, as the page's gh_bets rows. handicaps=True gives instead the bets the old rule made in handicap
    races, which are left out (for telegram_posts to put right the posts about them)."""
    out = []
    q = """SELECT r.race_id, r.race_dt, r.track, r.grade, r.distance,
                  p.trap, p.name, p.score, p.coverage, p.version, p.created,
                  o.winner_trap, o.winner_name, o.winner_sp, o.n_winners, o.source AS result_source
           FROM picks p JOIN races r ON r.race_id = p.race_id
           LEFT JOIN outcomes o ON o.race_id = p.race_id
           WHERE p.mode='live' AND p.source='model' AND COALESCE(p.version,'') LIKE 'v4%'
             AND substr(r.race_dt,1,10) >= ? AND p.created <= r.race_dt
             AND """ + ("" if handicaps else "NOT ") + db.handicap_sql("r") + """
           ORDER BY r.race_dt, r.race_id"""
    for x in con.execute(q, (db.LIVE_START,)):
        chance = x["score"] or 0.0
        stake = stake_for(chance)
        if not stake or (x["coverage"] or 0) < MIN_COVERAGE:
            continue
        b365 = con.execute("SELECT price, frac, seen_at FROM bet365_prices WHERE race_id=? AND trap=?",
                           (x["race_id"], x["trap"])).fetchone()

        settled = x["winner_trap"] is not None
        won = settled and x["winner_trap"] == x["trap"]
        sp_text = x["winner_sp"]
        if settled and not won and (x["n_winners"] or 1) > 1:
            # Dead heat: outcomes keeps only one of the winners, so check this dog's own finishing position.
            r = db.dead_heat_winner(con, x["race_id"], x["trap"])
            if r:
                won, sp_text = True, r[0]
        share = 1.0 / (x["n_winners"] or 1) if won else 0.0     # dead heat: stake split
        official = x["result_source"] == "gbgb"
        bookie_sp = db.sp_decimal(sp_text) if (won and official) else None
        winner_text = "T%s %s" % (x["winner_trap"], x["winner_name"] or "") if settled else ""
        if not official:
            # Same-day result from bet365 (MoviOdds), with its SP. GBGB's official result replaces it the next morning.
            placed = con.execute("SELECT trap, pos, name, sp_frac, sp FROM bet365_results WHERE race_id=?", (x["race_id"],)).fetchall()
            firsts = [p for p in placed if p["pos"] == 1]
            if firsts:
                settled = True
                mine = [p for p in firsts if p["trap"] == x["trap"]]
                won = bool(mine)
                share = 1.0 / len(firsts) if won else 0.0
                sp_text = mine[0]["sp_frac"] if won else ""
                bookie_sp = (mine[0]["sp"] or db.sp_decimal(sp_text)) if won else None
                winner_text = " / ".join("T%s %s" % (p["trap"], p["name"] or "") for p in firsts)

        # A non-runner: void, whatever the dog that ran from its trap did, and no SP of its own.
        void = settled and db.didnt_run(con, x["race_id"], x["trap"], x["name"])
        if void:
            won, share, sp_text, bookie_sp = False, 0.0, "", None

        # Our dog's SP even when it lost: GBGB's runs row once official, else bet365's final price on the day.
        my_sp_text, my_sp = (sp_text, bookie_sp) if (won and bookie_sp) else ("", None)
        if settled and not my_sp and not void:
            if official:
                # GBGB's copy of the race has every dog's SP; our race's own rows only in the backtest (Racing Post)
                for rid in dict.fromkeys((db.gbgb_race(con, x["race_id"]), x["race_id"])):
                    r = rid and con.execute("SELECT sp FROM runs WHERE race_id=? AND trap=? AND sp<>''", (rid, x["trap"])).fetchone()
                    if r:
                        my_sp_text, my_sp = r[0], db.sp_decimal(r[0])
                        break
            else:
                r = con.execute("SELECT sp_frac, sp FROM bet365_results WHERE race_id=? AND trap=?", (x["race_id"], x["trap"])).fetchone()
                if r and r["sp"]:
                    my_sp_text, my_sp = r["sp_frac"], r["sp"]

        b365_pl = None
        if b365 and settled:
            if void:
                b365_pl = 0.0
            elif won:   # Best Odds Guaranteed: the bigger of the bet365 price and the bookmaker SP, once that is known
                paid = max(b365["price"], bookie_sp or 0)
                b365_pl = round(stake * ((paid - 1) * share - (1 - share)), 3)
            else:
                b365_pl = -stake
        if not settled:
            bookie_pl = None
        elif void:
            bookie_pl = 0.0
        elif won:
            at = bookie_sp or (b365["price"] if b365 else None)    # until the SP is in: bet365's price
            bookie_pl = round(stake * ((at - 1) * share - (1 - share)), 3) if at else None
        else:
            bookie_pl = -stake
        out.append({
            "race_id": x["race_id"], "date": x["race_dt"][:10], "time": x["race_dt"][11:16], "track": x["track"],
            "grade": x["grade"] or "", "distance": x["distance"], "trap": x["trap"], "dog": x["name"],
            "chance": db.chance_pct(chance), "stake": stake,
            "status": ("void" if void else "won" if won else "lost") if settled else "pending",
            "winner": winner_text,
            "result": ("official" if official else "provisional") if settled else "",
            "bookie_sp": round(my_sp, 3) if my_sp else None, "bookie_sp_text": my_sp_text or "",
            "b365": b365["price"] if b365 else None, "b365_frac": b365["frac"] if b365 else "",
            "b365_at": b365["seen_at"][11:16] if b365 else "", "pl_b365": b365_pl,
            "pl_bookie": bookie_pl,
        })
    return out


def main():
    con = db.connect()
    out = rows(con)
    os.makedirs(os.path.join(db.HERE, "export"), exist_ok=True)
    path = os.path.join(db.HERE, "export", "bets.json")
    with open(path, "w") as f:
        json.dump(out, f)
    print("Wrote %d bets to %s" % (len(out), path))


if __name__ == "__main__":
    main()
