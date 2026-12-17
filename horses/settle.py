"""SETTLE: the horses picks' paper results, in units (Phase 2 of ~/horses/HORSES_SPEC.md). Paper only.

    python horses/settle.py            # every unsettled pick whose race has its Sporting Life result
    python horses/settle.py --again    # settle every pick again (after a rule change)

The live picks (horse_bets) and the replay's picks (horse_replay, horses/replay.py) are settled the same way.

bet365 with Best Odds Guaranteed: the price is the better of the price taken and the bookmakers' SP.
  win half    (price - 1) x stake if it won, else -stake
  place half  (price - 1) x fraction x stake if it placed, else -stake
"Placed" uses bet365's standard each-way terms for the field at the off. Dead heats: the share of the stake for the
places the dead heat covers is paid at full odds and the rest is lost (two dead-heating for the last place: half).
Rule 4 deductions are ignored but flagged (a runner came out after the pick). A pick that didn't run, or a race that
was abandoned, is void. When 4 or fewer run there are no places, so the bet is settled win only (both halves on the
win), and noted.
For comparison it also works out the same bet at bookmakers' SP, and the win half alone at Betfair SP less 5%.
Betfair SP is the Edge Function's, from Betfair's same-day result; when that has none, the one from Betfair's daily
file (bf_file_bsp, saved by horses/results.py the next morning). A pick settled without a Betfair SP is settled
again once one is in, so a day the same-day result missed is filled in the morning after.

Run by .github/workflows/horses.yml after horses/results.py. Logs show counts only.
"""
import argparse
import os
import sys
from datetime import datetime, timezone

sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "greyhounds"))  # after ours: it has a history.py and settle.py too
import supa  # noqa: E402

COMMISSION = 0.05
TABLES = {"horse_bets": "day,pick_time,race_id,selection_id", "horse_replay": "day,label,race_id,selection_id"}
# Every settlement column, so a batch of rows has the same keys whether settled, void or waiting.
COLUMNS = ("result", "pos", "pos_text", "field_at_off", "places_at_off", "frac_at_off", "sp", "bsp", "price_bog",
           "pl_bog", "pl_sp", "pl_bsp_win", "rule4", "dead_heat", "settle_note")


def ew_terms(field, handicap):
    """bet365's standard UK each-way terms -> (places, fraction). As lab.ew_terms."""
    if field <= 4:
        return 0, 0.0
    places, frac = (2, 0.25) if field <= 7 else (3, 0.2)
    if handicap and field >= 12:
        places, frac = (4 if field >= 16 else 3), 0.25
    return places, frac


def share(pos, ties, paid):
    """The share of a stake paid when `ties` runners dead-heat for `pos`, and positions 1..`paid` are paid."""
    if not pos or paid <= 0:
        return 0.0
    covered = min(pos + ties - 1, paid) - pos + 1
    return max(0, covered) / ties


def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x else None


def settle(bet, race, rows):
    """One pick -> its settlement columns, or None while the result isn't in.
    bet: horse_bets row; race: horse_races row; rows: horse_results rows for every runner in the race."""
    void = dict(result="void", pl_bog=0.0, pl_sp=0.0, pl_bsp_win=0.0, rule4=False, dead_heat=False)
    if "abandon" in (race.get("result_note") or "").lower():
        return dict(void, settle_note="abandoned")
    mine = next((r for r in rows if r["selection_id"] == bet["selection_id"]), None)
    if mine and (mine.get("nonrunner") or mine.get("pos_text") == "NR"):
        return dict(void, pos_text="NR", settle_note="didn't run")
    if not mine or not mine.get("sl_at"):
        return None                                    # waits for Sporting Life's result
    ran = [r for r in rows if not r.get("nonrunner") and r.get("pos_text") != "NR"]
    field = race.get("field_at_off") or len(ran)
    places, frac = ew_terms(field, bet.get("handicap"))
    pos = mine.get("pos")
    ties = sum(1 for r in ran if r.get("pos") == pos) if pos else 1
    fw, fp = share(pos, ties, 1), share(pos, ties, places)
    stake = bet["stake"]
    taken, sp = num(bet["b365_price"]), num(mine.get("sp"))
    bsp = num(mine.get("bsp")) or num(mine.get("bf_file_bsp"))  # same-day, else the daily file's
    bog = max(taken, sp) if sp else taken

    def pl(price):
        win = stake * (fw * (price - 1) - (1 - fw))
        plc = win if places == 0 else stake * (fp * (price - 1) * frac - (1 - fp))
        return round(win + plc, 4)

    notes = []
    if places == 0:
        notes.append("%d ran: win only" % field)
    if not sp:
        notes.append("no SP")
    return dict(
        result="won" if fw > 0 else "placed" if fp > 0 else "lost",
        pos=pos, pos_text=mine.get("pos_text"), field_at_off=field, places_at_off=places, frac_at_off=frac,
        sp=sp, bsp=bsp, price_bog=round(bog, 4), pl_bog=pl(bog), pl_sp=pl(sp) if sp else None,
        pl_bsp_win=round(stake * (fw * (bsp - 1) * (1 - COMMISSION) - (1 - fw)), 4) if bsp else None,
        rule4=bool(bet.get("field_at_pick") and field < bet["field_at_pick"]),
        dead_heat=ties > 1 and (0 < fw < 1 or 0 < fp < 1),
        settle_note="; ".join(notes) or None,
    )


def settle_table(store, table, again=False):
    """Settles a table's picks whose result is in, and settles again the ones settled without a Betfair SP once
    there is one. -> (settled, waiting)."""
    key = TABLES[table]
    params = {"select": key + ",stake,b365_price,handicap,field_at_pick,settled_at"}
    if not again:
        params["or"] = "(settled_at.is.null,and(pl_bsp_win.is.null,result.neq.void))"
    bets = store.get_all(table, params, key)
    if not bets:
        return 0, 0
    ids = sorted({b["race_id"] for b in bets})
    races, results = {}, {}
    for i in range(0, len(ids), 50):
        part = supa.in_list(ids[i:i + 50])
        for r in store.get_all("horse_races", {"race_id": part, "select": "race_id,field_at_off,result_note"}, "race_id"):
            races[r["race_id"]] = r
        for r in store.get_all("horse_results", {"race_id": part, "select": "race_id,selection_id,nonrunner,pos,pos_text,sp,bsp,bf_file_bsp,sl_at"},
                               "race_id,selection_id"):
            results.setdefault(r["race_id"], []).append(r)
    stamp = datetime.now(timezone.utc).isoformat()
    done = waiting = 0
    for b in bets:
        s = settle(b, races.get(b["race_id"], {}), results.get(b["race_id"], []))
        if s is None:
            waiting += 1
            continue
        if b.get("settled_at") and not again and s.get("bsp") is None:
            continue  # settled already, and still no Betfair SP: nothing new
        store._call("PATCH", "/rest/v1/" + table,
                    {k: "eq." + str(b[k]) for k in key.split(",")}, dict(s, settled_at=stamp), {"Prefer": "return=minimal"})
        done += 1
    return done, waiting


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--again", action="store_true", help="settle every pick again")
    args = ap.parse_args()
    store = supa.store()
    for table in TABLES:
        try:
            done, waiting = settle_table(store, table, args.again)
        except supa.Failed:
            if table != "horse_replay":
                raise
            print("horse_replay isn't there yet (supabase/migration_horses_replay.sql), so no replay picks settled.")
            continue
        print("%s: settled %d; %d waiting for their result." % (table, done, waiting))
    return 0


if __name__ == "__main__":
    sys.exit(main())
