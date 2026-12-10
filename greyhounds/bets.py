"""The live BETS (model v4, from 10 Dec 2026), one row per bet with its prices and P/L in units.

    python3 bets.py      # writes export/bets.json; job.py sends the same rows to the page's gh_bets table

Copied from export_bets.py in the research copy, without the prices that were dropped (first and average
Betfair price, and Betfair's historic files).

Bet rule: the model's top pick at 40%+ win chance = 1 unit, 50%+ = 2 units. Races skipped for thin form
(coverage under 0.5) never bet, and only picks made before the off count.
Prices per bet (decimal odds):
  b365       the first bet365 price seen (MoviOdds, via the Edge Function), and b365_at when it was seen
  bf_sp      Betfair SP: the actual one if Betfair gave it (bsp), otherwise Betfair's projected SP, the
             last near price seen before the off (bf_projected). bf_sp_kind says which.
  bookie_sp  the bookmaker SP, only needed when the dog won: bet365's SP from its same-day result (MoviOdds,
             bet365_results), until the official one from GBGB replaces it the morning after
P/L in units, three ways:
  pl_b365    bet365 with Best Odds Guaranteed: a winner is paid at the bigger of the bet365 price and the
             bookmaker SP (just the bet365 price until the bookmaker SP is known), no commission
  pl_bf_sp   Betfair SP, 5% commission off the net profit (in a dead heat, the winning half less the
             losing half), and none if that's a loss
  pl_bookie  bookmaker SP
Results: GBGB's official one (outcomes) when it's in. Before that, bet365's same-day result (bet365_results),
else Betfair's; both are marked provisional. A loser costs its stake at any price. A dead heat splits the stake: outcomes keeps only one of the
winners, so the others are found by their own finishing position (db.dead_heat_winner).
"""
import json
import os

import db

BET_MIN, BET_TWO = 0.40, 0.50
COMM = 0.05
MIN_COVERAGE = 0.5


def stake_for(chance):
    return 2 if chance >= BET_TWO else 1 if chance >= BET_MIN else 0


def rows(con):
    out = []
    q = """SELECT r.race_id, r.race_dt, r.track, r.grade, r.distance, r.market_id,
                  p.trap, p.name, p.score, p.coverage, p.version, p.created,
                  o.winner_trap, o.winner_name, o.winner_sp, o.n_winners, o.source AS result_source
           FROM picks p JOIN races r ON r.race_id = p.race_id
           LEFT JOIN outcomes o ON o.race_id = p.race_id
           WHERE p.mode='live' AND p.source='model' AND COALESCE(p.version,'') LIKE 'v4%'
             AND substr(r.race_dt,1,10) >= ? AND p.created <= r.race_dt
           ORDER BY r.race_dt, r.race_id"""
    for x in con.execute(q, (db.LIVE_START,)):
        chance = x["score"] or 0.0
        stake = stake_for(chance)
        if not stake or (x["coverage"] or 0) < MIN_COVERAGE:
            continue
        sel = None
        if x["market_id"]:
            s = con.execute("SELECT selection_id FROM bf_runners WHERE market_id=? AND trap=?", (x["market_id"], x["trap"])).fetchone()
            sel = s["selection_id"] if s else None
        actual = proj = None
        if sel:
            b = con.execute("SELECT bsp FROM bsp WHERE market_id=? AND selection_id=?", (x["market_id"], str(sel))).fetchone()
            actual = b["bsp"] if b and b["bsp"] else None
            n = con.execute("SELECT near FROM bf_projected WHERE market_id=? AND selection_id=?", (x["market_id"], str(sel))).fetchone()
            proj = n["near"] if n and n["near"] else None
        b365 = con.execute("SELECT price, frac, seen_at FROM bet365_prices WHERE race_id=? AND trap=?",
                           (x["race_id"], x["trap"])).fetchone()
        bf_sp = actual or proj
        bf_sp_kind = "actual" if actual else ("projected" if proj else "")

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
        have_sp = won and official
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
                have_sp = won and bookie_sp is not None
                winner_text = " / ".join("T%s %s" % (p["trap"], p["name"] or "") for p in firsts)

        def ex_pl(price):
            if not settled or price is None:
                return None
            if not won:
                return -stake
            net = stake * ((price - 1) * share - (1 - share))   # dead heat: winning half less losing half
            return round(net * (1 - COMM) if net > 0 else net, 3)   # Betfair takes commission on net profit only

        b365_pl = None
        if b365 and settled:
            if won:   # Best Odds Guaranteed: the bigger of the bet365 price and the bookmaker SP, once that is known
                paid = max(b365["price"], bookie_sp or 0)
                b365_pl = round(stake * ((paid - 1) * share - (1 - share)), 3)
            else:
                b365_pl = -stake
        if not settled:
            bookie_pl = None
        elif won:
            bookie_pl = round(stake * ((bookie_sp - 1) * share - (1 - share)), 3) if bookie_sp else None
        else:
            bookie_pl = -stake
        out.append({
            "race_id": x["race_id"], "date": x["race_dt"][:10], "time": x["race_dt"][11:16], "track": x["track"],
            "grade": x["grade"] or "", "distance": x["distance"], "trap": x["trap"], "dog": x["name"],
            "chance": db.chance_pct(chance), "stake": stake,
            "status": ("won" if won else "lost") if settled else "pending",
            "winner": winner_text,
            "result": ("official" if official else "provisional") if settled else "",
            "bf_sp": bf_sp, "bf_sp_kind": bf_sp_kind,
            "bookie_sp": round(bookie_sp, 3) if bookie_sp else None, "bookie_sp_text": sp_text if have_sp else "",
            "b365": b365["price"] if b365 else None, "b365_frac": b365["frac"] if b365 else "",
            "b365_at": b365["seen_at"][11:16] if b365 else "", "pl_b365": b365_pl,
            "pl_bf_sp": ex_pl(bf_sp), "pl_bookie": bookie_pl,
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
