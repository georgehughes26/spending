"""MORNING: pick a winner for every UK greyhound race today that hasn't started.

    python3 morning.py               # today: runners from Betfair (via Supabase), Racing Post's picks from 1 request
    python3 morning.py --rp          # runners from Racing Post cards instead (about 160 requests)

Form always comes from the GBGB history. Saves the model's pick and Racing Post's pick to greyhounds.db.
Handicap races (graded HC or HP, db.is_handicap) are left out: never read in, scored or saved.
The daily job (job.py) runs this every half hour, so races added to Betfair later in the day get picked too.
"""
import argparse

import betfair
import db
import gbgb
import model
import rp
from collect import gb_races, rp_pick_of, today
from datetime import datetime


def _rp_meeting_index(con, day):
    """Racing Post's race ids, grades, distances and its own pick for every race today.

    Racing Post blocks quickly, so it's asked once a day at most, and the answer is kept
    for the rest of the day's runs. If it refuses, there are no Racing Post picks that day."""
    saved = con.execute("""SELECT rid, track, race_dt, grade, distance, rp_trap, rp_name FROM rp_index
                           WHERE day=?""", (day,)).fetchall()
    if saved:
        return [{"rid": r["rid"], "track": r["track"], "race_dt": r["race_dt"], "grade": r["grade"],
                 "distance": r["distance"], "rp_pick": (r["rp_trap"], r["rp_name"]) if r["rp_trap"] else None}
                for r in saved]
    if con.execute("SELECT 1 FROM rp_asked WHERE day=?", (day,)).fetchone():
        return []
    # Races with Racing Post ids today mean it was already read today (by the Mac, on the
    # day of the move), so it isn't asked a second time.
    if con.execute("SELECT 1 FROM races WHERE substr(race_dt,1,10)=? AND race_id GLOB '[0-9]*' LIMIT 1", (day,)).fetchone():
        con.execute("INSERT INTO rp_asked(day, at, result) VALUES(?,?,?)", (day, db.now(), "read earlier today"))
        con.commit()
        print("  Racing Post: already read today, so it isn't asked again.")
        return []
    # saved before asking, so a failed run can't lead to a second request
    con.execute("INSERT INTO rp_asked(day, at, result) VALUES(?,?,?)", (day, db.now(), "asked"))
    con.commit()
    try:
        idx = []
        for m, r in gb_races(day, cache_ok=False):
            idx.append({"rid": str(r["raceId"]), "track": m.get("track"), "race_dt": (r.get("raceDate") or "")[:16],
                        "grade": r.get("raceGrade"), "distance": int(str(r.get("distance", "0")).rstrip("m") or 0),
                        "rp_pick": rp_pick_of(r)})
    except rp.Blocked as e:
        con.execute("UPDATE rp_asked SET result=? WHERE day=?", ("refused (%s)" % e, day))
        con.commit()
        print("  Racing Post refused its one request today (%s): no Racing Post picks today." % e)
        return []
    for x in idx:
        p = x["rp_pick"]
        con.execute("INSERT OR REPLACE INTO rp_index VALUES(?,?,?,?,?,?,?,?)",
                    (day, x["rid"], x["track"], x["race_dt"], x["grade"], x["distance"],
                     p[0] if p else None, p[1] if p else None))
    con.execute("UPDATE rp_asked SET result=? WHERE day=?", ("%d races" % len(idx), day))
    con.commit()
    print("  Racing Post: %d races from its one request today." % len(idx))
    return idx


def _saved_races(con, day):
    """Today's races already saved, so a race keeps its id from run to run."""
    return [{"rid": r["race_id"], "track": r["track"], "race_dt": r["race_dt"], "grade": r["grade"],
             "distance": r["distance"], "rp_pick": (r["rp_trap"], r["rp_name"]) if r["rp_trap"] else None}
            for r in con.execute("""SELECT race_id, track, race_dt, grade, distance, rp_trap, rp_name FROM races
                                    WHERE substr(race_dt,1,10)=? AND race_id NOT LIKE 'g%'""", (day,))]


def _match(idx, track, race_dt):
    fmt = "%Y-%m-%d %H:%M"
    t = datetime.strptime(race_dt, fmt)
    best = None
    for x in idx:
        if gbgb.gb_track(x["track"] or "").lower() != gbgb.gb_track(track or "").lower():
            continue
        gap = abs((datetime.strptime(x["race_dt"], fmt) - t).total_seconds())
        if gap <= 120 and (best is None or gap < best[0]):
            best = (gap, x)
    return best[1] if best else None


def races_from_betfair(con, day, bf):
    """Betfair races -> races to pick, with Racing Post's id and pick where it has them."""
    idx = _saved_races(con, day)  # first, so a race already saved keeps its id
    if any(_match(idx, b["track"], b["race_dt"]) is None for b in bf):
        idx += _rp_meeting_index(con, day)
    out = []
    for b in bf:
        x = _match(idx, b["track"], b["race_dt"])
        out.append({"rid": x["rid"] if x else "bf" + b["market_id"], "market_id": b["market_id"],
                    "bf_runners": b["runners"], "race_dt": b["race_dt"], "track": b["track"],
                    "grade": (x["grade"] if x else b["grade"]) or b["grade"],
                    "distance": (x["distance"] if x else 0) or b["distance"],
                    "rp_pick": x["rp_pick"] if x else None,
                    "runners": [{"trap": r["trap"], "dog_id": None, "name": r["name"]} for r in b["runners"]]})
    return out


def races_from_rp(day, con, rescore):
    """Fallback: one Racing Post card per race (about 160 requests)."""
    out = []
    for i, (m, r) in enumerate(gb_races(day, cache_ok=False), 1):
        rid = str(r["raceId"])
        race_dt = (r.get("raceDate") or "")[:16]
        if _already(con, rid, race_dt, rescore):
            continue
        try:
            dogs = rp.card_form(rid, day) or []
        except rp.Blocked:
            print("\nRacing Post blocked us after %d cards - carrying on with what we have." % len(out))
            break
        print("\r  card %d  %s %s        " % (i, race_dt[11:], m.get("track")), end="", flush=True)
        out.append({"rid": rid, "race_dt": race_dt, "track": m.get("track"), "grade": r.get("raceGrade"),
                    "distance": int(str(r.get("distance", "0")).rstrip("m") or 0), "rp_pick": rp_pick_of(r),
                    "runners": [{"trap": int(d["trapNum"]), "dog_id": str(d["dogId"]), "name": d.get("dogName")}
                                for d in dogs if not d.get("isVacant") and d.get("dogId")]})
    print()
    return out


def _already(con, rid, race_dt, rescore):
    done = con.execute("SELECT 1 FROM picks WHERE race_id=? AND source='model' AND mode='live'", (rid,)).fetchone()
    return bool(done) and not (rescore and race_dt > db.now())


def score_and_save(con, day, races):
    """Pick every race in `races` with the model and save it, except handicaps (db.is_handicap), which are left
    out before anything is saved or scored. Returns (picked, skipped)."""
    handicaps = [rc for rc in races if db.is_handicap(rc.get("grade"))]
    races = [rc for rc in races if not db.is_handicap(rc.get("grade"))]
    if handicaps:
        print("Picks: %d handicap race%s left out." % (len(handicaps), "" if len(handicaps) == 1 else "s"))
    hist = db.gbgb_history(con)
    stats = db.stats_before(con, day)
    no_hist_tracks = {}
    picked = skipped = 0
    for rc in races:
        rid, race_dt, track = rc["rid"], rc["race_dt"], rc["track"]
        # form comes from our GBGB history (same source as the backtest), matched by dog name
        runners = [dict(r, runs=[x for x in hist.get(db.norm(r["name"]), []) if x["date"] < race_dt][:40])
                   for r in rc["runners"]]
        if len(runners) < 2:
            continue
        race = {"track_id": "gb:" + gbgb.gb_track(track), "distance": rc["distance"], "grade": rc["grade"]}
        if not any(x["track_id"] == race["track_id"] for rn in runners for x in rn["runs"]):
            no_hist_tracks[track] = no_hist_tracks.get(track, 0) + 1
        rpp = rc["rp_pick"]
        con.execute("""INSERT INTO races(race_id, race_dt, track_id, track, distance, grade, country, rp_trap, rp_name)
                       VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(race_id) DO UPDATE SET
                       rp_trap=excluded.rp_trap, rp_name=excluded.rp_name""",
                    (rid, race_dt, race["track_id"], track, race["distance"], race["grade"], "GB",
                     rpp[0] if rpp else None, rpp[1] if rpp else None))

        if rc.get("market_id"):
            con.execute("UPDATE races SET market_id=? WHERE race_id=?", (rc["market_id"], rid))
            for br in rc.get("bf_runners") or []:
                con.execute("INSERT OR REPLACE INTO bf_runners(market_id, selection_id, trap, name) VALUES(?,?,?,?)",
                            (rc["market_id"], br["selection_id"], br["trap"], br["name"]))

        ranked, version = model.pick(race, runners, race_dt, stats)
        top = ranked[0]
        margin = round(top["total"] - ranked[1]["total"], 4)
        cov = model.coverage(ranked)
        db.save_pick(con, rid, "model", "live", top["trap"], top["name"], top["total"], margin, version, cov)
        if rpp:
            db.save_pick(con, rid, "rp", "live", rpp[0], rpp[1])
        picked += 1
        skipped += 1 if cov < model.MIN_COVERAGE else 0
    con.commit()
    if no_hist_tracks:
        print("WARNING: no GBGB history found at: %s - check the track name mapping in gbgb.py"
              % ", ".join("%s (%d races)" % kv for kv in sorted(no_hist_tracks.items())))
    return picked, skipped


def pick(con, day=None, ready=None, rescore=False):
    """Pick today's races that haven't started and aren't picked yet.

    `ready(races)` can hold the picks back (job.py waits for yesterday's official results first).
    Returns the number of races picked."""
    day = day or today()
    now = db.now()
    # handicaps by Betfair's grade here, so they don't come up as new each run; by Racing Post's in score_and_save
    bf = [b for b in betfair.races_for(day) if b["race_dt"] > now and not db.is_handicap(b["grade"])]
    linked = {r[0] for r in con.execute("""SELECT r.market_id FROM races r
                                           JOIN picks p ON p.race_id = r.race_id AND p.source='model' AND p.mode='live'
                                           WHERE r.market_id IS NOT NULL AND substr(r.race_dt,1,10)=?""", (day,))}
    new = [b for b in bf if rescore or b["market_id"] not in linked]
    if not new:
        print("Picks: nothing new to pick.")
        return 0
    if ready and not ready(new):
        return 0
    races = [r for r in races_from_betfair(con, day, new) if not _already(con, r["rid"], r["race_dt"], rescore)]
    if not races:
        print("Picks: nothing new to pick.")
        return 0
    picked, skipped = score_and_save(con, day, races)
    print("Picks: %d races picked, %d of them skipped for too little form." % (picked, skipped))
    return picked


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=today())
    ap.add_argument("--rescore", action="store_true",
                    help="re-pick races already picked today that haven't started yet (e.g. after a model change)")
    ap.add_argument("--rp", action="store_true", help="get runners from Racing Post cards instead of Betfair")
    args = ap.parse_args()
    con = db.connect()
    if not args.rp:
        pick(con, args.date, rescore=args.rescore)
        return
    try:
        races = races_from_rp(args.date, con, args.rescore)
    except rp.Blocked:
        print("Racing Post is blocking requests right now. Nothing was changed.")
        return
    picked, skipped = score_and_save(con, args.date, races)
    print("Picked %d races, %d skipped for too little form." % (picked, skipped))


if __name__ == "__main__":
    main()
