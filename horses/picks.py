"""PICKS: the horses model's each-way picks at 09:30 (Phase 2 of ~/horses/HORSES_SPEC.md; 11:00 ran on 14 Dec only,
~/horses/REPLAY_SPEC.md). Paper only.

    python horses/picks.py                        # the pick time it is now: 09:30-10:59 -> 0930
    python horses/picks.py --label 0930 --day 2026-12-14 [--again] [--dry-run]

1. Waits for the horses Edge Function's snapshot at that time (bet365 and Betfair prices, in horse_prices).
2. Reads Sporting Life's cards for the day's races, and the going from its racecards page.
3. Adds today's runners to the history (Storage: model/history), builds the features and scores them with the
   saved models (model/current, trained monthly by horses/train_models.py). Nothing is trained here.
4. Each runner's Betfair price is its last traded price, or the mid of best back and lay when there's no last
   traded or it's more than 25% outside them. A race with any runner unpriced is skipped.
5. Picks (ev > 0 at bet365's price, Betfair price 2.0-12.0, each-way terms) go in horse_bets; every scored runner
   in horse_scores; the run itself in horse_pick_runs. A pick time is made once; --again replaces it.
6. What it read besides the prices (the cards and going as they were, the history's races, the models) goes to
   Storage (inputs/<day>_<pick time>.json.gz), so horses/replay.py can score every snapshot of the day as this run did.

Run by .github/workflows/horses-picks.yml, started by pg_cron at 09:33 UK time. Needs SUPABASE_URL and
SUPABASE_SECRET_KEY. Logs show counts only: the run logs are public.
"""
import argparse
import gzip
import json
import math
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "model"))
sys.path.insert(0, str(HERE))
import results as res  # noqa: E402  (Sporting Life helpers; it also brings in greyhounds/supa.py)
import stored  # noqa: E402
import supa  # noqa: E402

UK = res.UK
HISTORY = "model/history"
MODELS = "model/current"
PICK_TIMES = {"0930": ("09:30", "10:59")}
FALLBACK = {"0930": "0900"}                    # the half hour before, if the pick time's snapshot never came
INPUTS = "inputs/%s_%s.json.gz"                # Storage: what a pick run read besides the prices (horses/replay.py)
WAIT_MIN = 12                                  # how long to wait for the snapshot
OUTSIDE = 1.25                                 # last traded more than 25% outside back/lay: use the mid


# ---- small pure pieces (tested in horses/test_model.py)

def pick_label(now_uk):
    hm = now_uk.strftime("%H:%M")
    for label, (a, b) in PICK_TIMES.items():
        if a <= hm <= b:
            return label
    return None


def ok_price(x):
    return x is not None and x == x and x > 1


def live_price(back, lay, ltp):
    """The Betfair price the model gets in place of morningwap."""
    back = back if ok_price(back) else None
    lay = lay if ok_price(lay) else None
    mid = (back + lay) / 2 if back and lay else None
    if ok_price(ltp):
        if (back is None or ltp >= back / OUTSIDE) and (lay is None or ltp <= lay * OUTSIDE):
            return float(ltp)
    return mid


def going_map(content):
    """Sporting Life's racecards page -> {race id: (going shortcode, going)}. Race pages leave the going empty
    until the result is in."""
    nd = res.next_data(content) or {}
    out = {}
    for m in nd.get("props", {}).get("pageProps", {}).get("meetings") or []:
        for r in m.get("races") or []:
            rid = str((r.get("race_summary_reference") or {}).get("id"))
            if r.get("going_shortcode"):
                out[rid] = (r.get("going_shortcode"), r.get("going"))
    return out


def live_status(ride, price):
    """RUNNER or NONRUNNER at the pick time: Sporting Life's card, Betfair (removed) and bet365 (scratched)."""
    if (ride.get("ride_status") or "") in ("NONRUNNER", "WITHDRAWN"):
        return "NONRUNNER"
    if price and price.get("nonrunner"):
        return "NONRUNNER"
    return "RUNNER"


def today_frames(cards, going, ours, prices):
    """Today's races and runners in the history's shape.

    cards: {our race_id: Sporting Life race JSON (the card)}; going: going_map(); ours: {our race_id: [runners from
    horse_runners]}; prices: {(race_id, selection_id): horse_prices row}.
    -> (races rows, runners rows, {Sporting Life race id: our race_id}, {our race_id: why it's skipped})."""
    import build_db
    import pandas as pd
    R, U, ids, skip = [], [], {}, {}
    for race_id, card in cards.items():
        race, rows = build_db.parse_race(card)
        g = going.get(str(race["race_id"]))
        if g:
            race["going_code"], race["going"] = g
        rides = card.get("rides") or []
        by_sel = res.match_rides(rides, ours.get(race_id, []))
        sel_of = {id(y): s for s, y in by_sel.items()}
        active = [r["selection_id"] for r in ours.get(race_id, [])
                  if not (prices.get((race_id, r["selection_id"])) or {}).get("nonrunner")]
        missing = [s for s in active if s not in by_sel]
        if missing:
            skip[race_id] = "runners differ (Betfair and Sporting Life)"
            continue
        for y, row in zip(rides, rows):
            sel = sel_of.get(id(y))
            price = prices.get((race_id, sel)) if sel else None
            row.update(status=live_status(y, price), pos=None, inc=None, btn=None, casualty=None, sp_frac=None,
                       sp=None, fav=False, comment=None, selection_id=sel,
                       morningwap=live_price(*price["_bf"]) if price else None)
        race["runners"] = sum(1 for x in rows if x["status"] == "RUNNER")
        race["win_time_s"] = None
        R.append(race)
        U += rows
        ids[race["race_id"]] = race_id
    return pd.DataFrame(R), pd.DataFrame(U), ids, skip


def model_day(R_hist, U_hist, R_today, U_today, day):
    """History + today -> (today's runners ready for the models (score.prepare), the races that had a runner
    without a usable Betfair price, the races the features kept: not those of another type, e.g. a flat race)."""
    import pandas as pd
    import features
    import score
    import train
    from frames import shaped
    R = pd.concat([R_hist, shaped(R_today, R_hist)], ignore_index=True)
    U = pd.concat([U_hist, shaped(U_today, U_hist)], ignore_index=True)
    F = features.build(R, U, live=[pd.Timestamp(day)])
    T = train.load(F[F.dt == pd.Timestamp(day)].copy())
    te = score.prepare(T)
    return te, set(T.race_id) - set(te.race_id), set(T.race_id)


def history_before(R_all, U_all, day, keep=None):
    """The history the model sees for `day`: the days before it. keep: (seed_through, [race ids after it]) holds it
    to the races a past run had (horses/replay.py)."""
    import pandas as pd
    R = R_all[pd.to_datetime(R_all.date) < pd.Timestamp(day)]
    if keep is not None:
        seed_through, ids = keep
        R = R[(pd.to_datetime(R.date) <= pd.Timestamp(seed_through)) | R.race_id.isin(ids)]
    return R, U_all[U_all.race_id.isin(R.race_id)]


def score_races(day, priced, cards, going, ours, prices, R_hist, U_hist, models, skip):
    """The live scoring: the cards with one snapshot's prices -> every runner scored, with the bet rule applied.
    Used by main() at 09:30 and by horses/replay.py for every snapshot, so the two can't drift apart.
    priced: our races to score; cards: {our race_id: card} (only those in priced are used); skip: {our race_id: why},
    added to."""
    import pandas as pd
    win, place, meta = models
    cards = {k: v for k, v in cards.items() if k in priced}
    R_t, U_t, ids, not_carded = today_frames(cards, going, ours, prices)
    skip.update(not_carded)
    for race_id in priced - set(cards) - set(skip):
        skip[race_id] = "no Sporting Life card"
    te = pd.DataFrame(columns=["our_race", "pick"])
    if len(U_t):
        day_rows, unpriced, kept = model_day(R_hist, U_hist, R_t, U_t, day)
        for sl_id in unpriced:
            skip[ids[sl_id]] = "a runner without a Betfair price"
        for sl_id in set(ids) - kept:
            skip[ids[sl_id]] = "not a jumps race to the model"
        if len(day_rows):
            te = decide(day_rows, win, place, meta, prices, ids)
    return te


def decide(te, win, place, meta, prices, ids):
    """Score, then the bet rule at bet365's price from the snapshot."""
    import numpy as np
    import score
    te = score.score(te, win, place, meta["fw"], meta["fp"])
    te["our_race"] = te.race_id.map(ids)
    rows = [prices.get((r, s)) or {} for r, s in zip(te.our_race, te.selection_id)]
    P = [x.get("b365_win") if not (x.get("b365_scratched") or x.get("b365_suspended")) else None for x in rows]
    te["b365"] = np.array([float(p) if p else np.nan for p in P])
    te["ev"] = score.ev(te.p, te.ppa, te.b365, te.ewfrac)
    te["pick"] = score.is_pick(te.ev, te.places, te.mwap, te.b365)
    te["stake"] = score.stake(te.ev.fillna(0))
    te["confidence"] = score.confidence(te.ev.fillna(0))
    return te


# ---- Supabase

def wait_for_prices(store, day, label, wait_min=WAIT_MIN, sleep=time.sleep):
    """(label whose prices to use, when they were taken) once the snapshot is in, or (None, None). The Edge
    Function tries each snapshot twice; if both fail, the half hour before is used."""
    def snaps(lab_):
        return store.get("horse_snapshots", {"day": "eq." + day.isoformat(), "slot": "eq." + lab_,
                                             "select": "taken_at,ok", "order": "taken_at.desc"})
    for i in range(wait_min * 2 + 1):
        s = snaps(label)
        good = [x for x in s if x["ok"]]
        if good:
            return label, good[0]["taken_at"]
        if len(s) >= 2:
            break
        if i < wait_min * 2:
            sleep(30)
    good = [x for x in snaps(FALLBACK[label]) if x["ok"]]
    return (FALLBACK[label], good[0]["taken_at"]) if good else (None, None)


def load_day(store, day, label):
    races = store.get_all("horse_races", {"day": "eq." + day.isoformat(),
                                          "select": "race_id,day,off_at,course,handicap,race_type,place_market_id,field_at_off,sl_done_at"},
                          "race_id")
    races = {r["race_id"]: r for r in races}
    ours, prices = {}, {}
    ids = list(races)
    for i in range(0, len(ids), 50):
        for r in store.get_all("horse_runners", {"race_id": supa.in_list(ids[i:i + 50]),
                                                 "select": "race_id,selection_id,horse,cloth"}, "race_id,selection_id"):
            ours.setdefault(r["race_id"], []).append(r)
    for p in store.get_all("horse_prices", {"day": "eq." + day.isoformat(), "label": "eq." + label, "select": PRICE_COLS},
                           "race_id,selection_id"):
        prices[(p["race_id"], p["selection_id"])] = price_row(p)
    return races, ours, prices


PRICE_COLS = ("race_id,selection_id,label,horse,taken_at,b365_win,b365_frac,b365_ew_raw,b365_scratched,b365_suspended,"
              "b365_source,bf_back,bf_lay,bf_ltp,bf_status,nonrunner")


def price_row(p):
    """A horse_prices row as the scoring reads it."""
    p["_bf"] = (res.num(p["bf_back"]), res.num(p["bf_lay"]), res.num(p["bf_ltp"]))
    p["b365_win"] = res.num(p["b365_win"])
    return p


def fetch_cards(web, day, races, priced):
    """{our race_id: card} for our races with prices, {Sporting Life race id: going}, and Sporting Life's GB jumps
    races (not abandoned) that none of the day's races matched: races Betfair's list left out, so never priced."""
    status, content = web.get("%s/racing/results/%s" % (res.SL, day.isoformat()))
    if status != 200:
        raise RuntimeError("Sporting Life's day page said %s" % status)
    sl = res.sl_day(content) or []
    status, content = web.get("%s/racing/racecards/%s" % (res.SL, day.isoformat()))
    going = going_map(content) if status == 200 else {}
    ours = {x["race_id"] for x in res.match_races(sl, races).values()}
    missing = [x for x in sl if x["race_id"] not in ours and not x["abandoned"]]
    matched = res.match_races(sl, {k: r for k, r in races.items() if k in priced})
    cards = {}
    for race_id, x in matched.items():
        if x["abandoned"]:
            continue
        status, content = web.get(res.SL + x["href"])
        nd = res.next_data(content) if status == 200 else None
        race = ((nd or {}).get("props", {}).get("pageProps", {}) or {}).get("race")
        if race and race.get("rides"):
            cards[race_id] = race
    return cards, going, missing


def model_files(store):
    """The history and the current models, from GitHub's cache or Storage (horses/stored.py)."""
    import score
    hist = [stored.get(store, "%s/%s" % (HISTORY, n)) for n in ("races.parquet", "runners_bf.parquet")]
    meta = stored.get(store, MODELS + "/meta.json")
    if None in hist or meta is None:
        raise RuntimeError("Storage has no history or models yet: see horses/README.md (setup for the picks)")
    for n in json.loads(meta.read_text())["files"]:
        if stored.get(store, "%s/%s" % (MODELS, n)) is None:
            raise RuntimeError("Storage is missing %s/%s" % (MODELS, n))
    return hist, score.load(meta.parent)


def seed_through(store):
    """The seed's last day (model/history/days.json): history after it is added a day at a time."""
    p = stored.get(store, HISTORY + "/days.json")
    return json.loads(p.read_text()).get("seed_through") if p else None


def save_inputs(store, day, label, used, taken_at, cards, going, R_hist, meta):
    """Everything the run read besides the prices, to Storage, so horses/replay.py can score any snapshot of the day
    exactly as this run did: Sporting Life's cards and going as they were at the pick time, the history's races after
    the seed, and the models. Never stops the picks."""
    import pandas as pd
    try:
        seed, after = seed_through(store), None
        if seed:
            after = sorted(R_hist.race_id[pd.to_datetime(R_hist.date) > pd.Timestamp(seed)].tolist())
        body = dict(day=day.isoformat(), pick_time=label, price_label=used, price_taken_at=taken_at,
                    saved_at=datetime.now(timezone.utc).isoformat(), model_through=meta["trained_through"],
                    seed_through=seed, history_races=after, history_through=str(max(R_hist.date)) if len(R_hist) else None,
                    going={k: list(v) for k, v in going.items()}, cards=cards)
        res.save_file(store, INPUTS % (day.isoformat(), label), gzip.compress(json.dumps(body).encode()), "application/gzip")
        return True
    except Exception as e:
        print("The inputs weren't saved for the replay (%s)." % type(e).__name__)
        return False


def num_or_none(x, nd=None):
    if x is None:
        return None
    x = float(x)
    if math.isnan(x):
        return None
    return round(x, nd) if nd is not None else x


def save(store, day, label, used, taken_at, te, races, prices, meta, counts, again):
    stamp = datetime.now(timezone.utc).isoformat()
    if again:
        for t in ("horse_bets", "horse_scores"):
            store.delete(t, day="eq." + day.isoformat(), pick_time="eq." + label)
    scores, bets = [], []
    for _, r in te.iterrows():
        race = races[r.our_race]
        price = prices.get((r.our_race, r.selection_id)) or {}
        base = {"day": day.isoformat(), "pick_time": label, "race_id": r.our_race, "selection_id": r.selection_id}
        scores.append(dict(base, horse=price.get("horse") or r.horse, sl_horse_id=int(r.horse_id),
                           bf_price=num_or_none(r.mwap, 3), b365_win=num_or_none(r.b365), p=num_or_none(r.p, 5),
                           pp_model=num_or_none(r.pp_model, 5), pplace_c=num_or_none(r.pplace_c, 5),
                           ppa=num_or_none(r.ppa, 5), field=int(r.field), places=int(r.places),
                           ew_frac=float(r.ewfrac), ev=num_or_none(r.ev, 4), pick=bool(r.pick)))
        if r.pick:
            bf = price.get("_bf") or (None, None, None)
            bets.append(dict(base, horse=price.get("horse") or r.horse, course=race["course"], off_at=race["off_at"],
                             race_type=str(r.rtype), handicap=bool(r.handicap), field_at_pick=int(r.field),
                             places=int(r.places), ew_frac=float(r.ewfrac), b365_ew_raw=price.get("b365_ew_raw"),
                             bf_price=num_or_none(r.mwap, 3), bf_back=bf[0], bf_lay=bf[1], bf_ltp=bf[2],
                             b365_price=num_or_none(r.b365), b365_frac=price.get("b365_frac"),
                             b365_source=price.get("b365_source"), price_label=used, price_taken_at=taken_at,
                             p=num_or_none(r.p, 5), ppa=num_or_none(r.ppa, 5), ev=num_or_none(r.ev, 4),
                             stake=int(r.stake), confidence=int(r.confidence),
                             model_through=meta["trained_through"], created_at=stamp))
    for i in range(0, len(scores), 500):
        store.upsert("horse_scores", scores[i:i + 500], "day,pick_time,race_id,selection_id")
    store.upsert("horse_bets", bets, "day,pick_time,race_id,selection_id")
    store.upsert("horse_pick_runs", [dict(day=day.isoformat(), pick_time=label, made_at=stamp, price_label=used,
                                          price_taken_at=taken_at, model_through=meta["trained_through"],
                                          picks=len(bets), **counts)], "day,pick_time")
    return len(bets)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--label", choices=sorted(PICK_TIMES))
    ap.add_argument("--day", help="YYYY-MM-DD (default today)")
    ap.add_argument("--again", action="store_true", help="replace this pick time's picks if already made")
    ap.add_argument("--dry-run", action="store_true", help="do it all but save nothing (races already off included)")
    args = ap.parse_args()
    now = datetime.now(timezone.utc).astimezone(UK)
    label = args.label or pick_label(now)
    if not label:
        print("Not a pick time (%s UK)." % now.strftime("%H:%M"))
        return 0
    day = date.fromisoformat(args.day) if args.day else now.date()
    store = supa.store()
    done = store.get("horse_pick_runs", {"day": "eq." + day.isoformat(), "pick_time": "eq." + label, "select": "picks"})
    if done and not (args.again or args.dry_run):
        print("%s %s: already made (%d picks)." % (day, label, done[0]["picks"]))
        return 0

    if not store.get("horse_races", {"day": "eq." + day.isoformat(), "select": "race_id", "limit": "1"}):
        # no GB jumps racing today (15 Dec 2026 had none): no snapshot will come, so don't wait for one
        print("%s %s: no GB jumps races today, so no picks." % (day, label))
        if not args.dry_run:
            store.upsert("horse_pick_runs", [dict(day=day.isoformat(), pick_time=label, made_at=now.isoformat(), picks=0,
                                                  races=0, note="no races")], "day,pick_time")
        return 0

    used, taken_at = wait_for_prices(store, day, label)
    if not used:
        print("%s %s: no snapshot of prices, so no picks." % (day, label))
        if args.dry_run:
            return 1
        store.upsert("horse_pick_runs", [dict(day=day.isoformat(), pick_time=label, made_at=now.isoformat(), picks=0,
                                              note="no snapshot of prices")], "day,pick_time")
        return 1
    races, ours, prices = load_day(store, day, used)
    priced = {r for r, _ in prices}
    counts = {"races": len(priced)}
    skip = {}
    for race_id in list(priced):      # a late run: races already off aren't picked
        if not args.dry_run and res.utc(races[race_id]["off_at"]) <= datetime.now(timezone.utc):
            priced.discard(race_id)
            skip[race_id] = "off before the picks were made"

    if not priced:
        print("%s %s: no races to price." % (day, label))
        if args.dry_run:
            return 0
        store.upsert("horse_pick_runs", [dict(day=day.isoformat(), pick_time=label, made_at=now.isoformat(), picks=0,
                                              price_label=used, races=0, note="no races")], "day,pick_time")
        return 0

    import pandas as pd
    t0 = time.time()
    cards, going, missing = fetch_cards(res.Web(delay=1.5), day, races, priced)
    if not args.dry_run:      # each runner's silk, for the page (the results add them for every race too)
        res.save_silks(store, [x for race_id, card in cards.items()
                               for x in res.silk_rows(race_id, res.match_rides(card.get("rides") or [], ours.get(race_id, [])), ours.get(race_id, []))])
    for x in missing:     # never priced, so never scored: counted, so a gap in Betfair's list shows
        skip["sl:" + x["race_id"]] = "not in Betfair's race list"
    t1 = time.time()
    (races_file, runners_file), (win, place, meta) = model_files(store)
    R_hist, U_hist = history_before(pd.read_parquet(races_file), pd.read_parquet(runners_file), day)
    if not args.dry_run:
        save_inputs(store, day, label, used, taken_at, cards, going, R_hist, meta)
    te = score_races(day, priced, cards, going, ours, prices, R_hist, U_hist, (win, place, meta), skip)
    t2 = time.time()
    why = {}
    for v in skip.values():
        why[v] = why.get(v, 0) + 1
    counts.update(races_carded=len(cards), races_scored=int(te.our_race.nunique()), skipped=why,
                  going_found=sum(1 for c in cards.values()
                                  if str(c["race_summary"]["race_summary_reference"]["id"]) in going))
    n = int(te.pick.sum()) if args.dry_run else save(store, day, label, used, taken_at, te, races, prices, meta, counts, args.again)
    print(("Dry run, nothing saved. " if args.dry_run else "") + "%s %s: prices from %s; %d races, %d carded (going for %d), %d scored%s; %d picks. Model to %s. "
          "[cards %.0fs, model %.0fs]" % (
              day, label, used, counts["races"], counts["races_carded"], counts["going_found"], counts["races_scored"],
              (" (skipped: " + ", ".join("%d %s" % (c, w) for w, c in sorted(why.items())) + ")") if why else "",
              n, meta["trained_through"], t1 - t0, t2 - t1))
    return 0


if __name__ == "__main__":
    try:
        rc = main()
    finally:
        stored.report()
    sys.exit(rc)
