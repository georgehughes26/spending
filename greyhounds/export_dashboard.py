"""One row per race with every source's pick and the result.

    python3 export_dashboard.py      # writes export/dashboard.json

rows() is also what the daily job (job.py) sends to the Greyhounds page.
"""
import json
import os

import db
from model import MIN_COVERAGE

COMMISSION = 0.05  # Betfair's commission, taken off winnings at Betfair SP


def b365_sp(p):
    """bet365's SP as GBGB writes it: '7/4', with F for the favourite ('4/9F'). Decimal if there's no fraction."""
    if p["sp_frac"]:
        return p["sp_frac"] + ("F" if p["fav"] else "")
    return "%.2f" % p["sp"] if p["sp"] else ""


def rows(con):
    q = """SELECT r.race_id, r.race_dt, r.track, r.grade, r.distance,
                  m.trap AS model_trap, m.name AS model_name, m.score AS model_score, m.margin, m.created, m.coverage, m.version, m.mode,
                  rp.trap AS rp_trap, rp.name AS rp_name,
                  r.market_id,
                  o.winner_trap, o.winner_name, o.winner_sp, o.fav_trap, o.fav_sp, o.n_winners, o.source AS result_source
           FROM picks m
           JOIN races r ON r.race_id = m.race_id
           LEFT JOIN picks rp ON rp.race_id = m.race_id AND rp.source = 'rp' AND rp.mode = m.mode
           LEFT JOIN outcomes o ON o.race_id = m.race_id
           WHERE m.source = 'model'
             AND ((m.mode = 'live' AND (substr(r.race_dt,1,10) >= ? OR substr(r.race_dt,1,10) IN (%s)))
                  OR m.mode = 'replay')
             AND NOT %s
           ORDER BY r.race_dt""" % (",".join("?" * len(db.TEST_DAYS)), db.handicap_sql("r"))  # handicaps: never listed
    out = []
    # bet365's same-day results (MoviOdds, via the Edge Function), for races GBGB hasn't resulted yet
    b365 = {}
    for p in con.execute("SELECT race_id, trap, pos, name, sp_frac, sp, fav FROM bet365_results"):
        b365.setdefault(p["race_id"], []).append(dict(p))
    # each pick's first bet365 price (the Edge Function's, or filled in from the bet365 log: pick_prices.py)
    first_price = {(p["race_id"], p["trap"]): (p["price"], p["frac"] or "")
                   for p in con.execute("SELECT race_id, trap, price, frac FROM bet365_prices")}
    for x in con.execute(q, (db.LIVE_START,) + tuple(db.TEST_DAYS)).fetchall():
        x = dict(x)
        firsts = {}
        if x["result_source"] != "gbgb":
            # As bets.py: bet365's same-day result, with its SP, comes before Betfair's (which has no SP) until
            # GBGB's official result replaces it the next morning. Two dogs placed 1st is a dead heat. The
            # favourite is the dog marked fav, placed or not (an unplaced one has no position, so it lost); none
            # marked leaves the favourite as it was (unscored on a Betfair result).
            placed = b365.get(x["race_id"], [])
            firsts = {p["trap"]: p for p in placed if p["pos"] == 1}
            if firsts:
                w = min(firsts.values(), key=lambda p: p["trap"])
                fav = (next((p for p in placed if p["fav"] and p["pos"] == 1), None)   # joint favourites: the winning one
                       or min((p for p in placed if p["fav"]), key=lambda p: p["trap"], default=None))
                x.update(winner_trap=w["trap"], winner_name=w["name"], winner_sp=b365_sp(w), n_winners=len(firsts),
                         result_source="bet365")
                if fav:
                    x["fav_trap"] = fav["trap"]
        settled = x["winner_trap"] is not None
        skipped = x["coverage"] is not None and x["coverage"] < MIN_COVERAGE
        counted = (x["created"] or "") < (x["race_dt"] or "") and not skipped
        # the model's dog didn't run: void, so no result or P/L for it (as bets.py), whatever ran from its trap
        void = settled and counted and db.didnt_run(con, x["race_id"], x["model_trap"], x["model_name"])
        scored = counted and not void

        def res(trap):
            """(won, £1 at SP, its bookmaker SP if it won and that's a real one, its share of a dead heat). A real
            SP is bet365's from its placing on the day, or GBGB's once official: never Betfair's, as for the bets."""
            if not settled or trap is None or skipped:
                return None, None, None, 0.0
            if firsts:
                p = firsts.get(trap)
                if not p:
                    return 0, -1.0, None, 0.0
                dec = p["sp"] or db.sp_decimal(p["sp_frac"])
                return 1, round(dec / len(firsts) - 1, 2) if dec else 0.0, dec, 1.0 / len(firsts)
            sp = x["winner_sp"]
            if trap != x["winner_trap"]:
                # Dead heat: outcomes keeps only one of the winners, so check this dog's own finishing position.
                r = db.dead_heat_winner(con, x["race_id"], trap) if (x["n_winners"] or 1) > 1 else None
                if not r:
                    return 0, -1.0, None, 0.0
                sp = r[0]
            dec = db.sp_decimal(sp)
            real = dec if x["result_source"] == "gbgb" else None
            return 1, round((dec / (x["n_winners"] or 1)) - 1, 2) if dec else 0.0, real, 1.0 / (x["n_winners"] or 1)

        mw, mp, m_sp, m_share = res(x["model_trap"])
        rw, rpp = res(x["rp_trap"])[:2]
        fw, fp = res(x["fav_trap"])[:2] if x["fav_trap"] is not None else (None, None)
        m_b365 = first_price.get((x["race_id"], x["model_trap"]))

        def units():
            """1 unit on the model's pick at bet365 with Best Odds Guaranteed: a winner at the bigger of its first
            bet365 price and its bookmaker SP, a loser -1. Only a pick with a bet365 price counts (from 18 Dec 2026):
            one bet365 never priced has none, and nor does a non-runner, rather than falling back to the SP. Those
            are counted on the page as left out (gh_days.units_no_b365)."""
            if not scored or mw is None or not m_b365:
                return None
            if mw != 1:
                return -1.0
            return round(max(m_b365[0], m_sp or 0) * m_share - 1, 3)

        def betfair(trap):
            """A dog's Betfair opening price and Betfair SP, when Betfair had the race. A replayed race has no
            Betfair market here: its Betfair SPs come from Betfair's historic files (replay_bsp, made by seed.py)."""
            if trap is None:
                return None, None
            if not x["market_id"]:
                b = con.execute("SELECT bsp FROM replay_bsp WHERE race_id=? AND trap=?", (x["race_id"], trap)).fetchone()
                return None, (b[0] if b else None)
            pr = con.execute("""SELECT p.open_price, b.bsp FROM bf_runners r
                                LEFT JOIN prices p ON p.market_id=r.market_id AND p.selection_id=r.selection_id
                                LEFT JOIN bsp b ON b.market_id=r.market_id AND b.selection_id=r.selection_id
                                WHERE r.market_id=? AND r.trap=?""", (x["market_id"], trap)).fetchone()
            return (pr[0], pr[1]) if pr else (None, None)

        def at_bsp(won, bsp):
            """£1 at Betfair SP, with commission off any winnings. None without a result or a BSP."""
            if won is None or bsp is None:
                return None
            if won != 1:
                return -1.0
            net = bsp / (x["n_winners"] or 1) - 1  # a dead heat pays a share, as at SP
            return round(net * (1 - COMMISSION) if net > 0 else net, 2)

        # the model pick's opening price, and its Betfair SP (used for "did it shorten?")
        po, pb = betfair(x["model_trap"])
        fb = betfair(x["fav_trap"])[1]

        def at(price):
            if not (scored and settled) or price is None:
                return None
            return round(price - 1, 2) if mw == 1 else -1.0
        moved = None
        if po and pb:
            moved = "shortened" if pb < po * 0.97 else ("drifted" if pb > po * 1.03 else "steady")
        out.append({
            "race_id": x["race_id"], "kind": x["mode"],
            "test": 1 if x["mode"] == "live" and x["race_dt"][:10] < db.LIVE_START else 0, "date": x["race_dt"][:10], "time": x["race_dt"][11:16],
            "track": x["track"], "grade": x["grade"], "distance": x["distance"],
            "model_trap": x["model_trap"], "model_pick": x["model_name"],
            "model_score": x["model_score"], "margin": x["margin"], "version": x["version"],
            "win_chance": db.chance_pct(x["model_score"]) if (x["version"] or "").startswith(("v2", "v3", "v4")) and x["model_score"] else None,
            "rp_trap": x["rp_trap"], "rp_pick": x["rp_name"],
            "agree": 1 if x["rp_trap"] == x["model_trap"] else 0,
            "coverage": x["coverage"],
            "status": ("skipped" if skipped else "not counted" if not counted else "void" if void else
                       ("settled" if settled else "pending")),
            "winner_trap": x["winner_trap"], "winner": x["winner_name"], "winner_sp": x["winner_sp"],
            "fav_trap": x["fav_trap"],
            "result_source": ("provisional (Betfair SP)" if x["result_source"] == "betfair" else
                              "provisional (bet365 SP)" if x["result_source"] == "bet365" else
                              "official" if x["result_source"] == "gbgb" else (x["result_source"] or "")) if settled else "",
            "model_won": mw if scored else None, "model_pl": mp if scored else None,
            "rp_won": rw, "rp_pl": rpp, "fav_won": fw, "fav_pl": fp,
            "model_open": po, "model_bsp": pb, "price_move": moved, "model_pl_open": at(po),
            "fav_bsp": fb, "model_pl_bsp": at_bsp(mw, pb) if scored else None, "fav_pl_bsp": at_bsp(fw, fb),
            "model_b365": m_b365[0] if m_b365 else None, "model_b365_frac": m_b365[1] if m_b365 else "",
            "model_units": units(),
        })
    return out


def main():
    con = db.connect()
    out = rows(con)
    os.makedirs(os.path.join(db.HERE, "export"), exist_ok=True)
    path = os.path.join(db.HERE, "export", "dashboard.json")
    with open(path, "w") as f:
        json.dump(out, f)
    print("Wrote %d races to %s" % (len(out), path))


if __name__ == "__main__":
    main()
