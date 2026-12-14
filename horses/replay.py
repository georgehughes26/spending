"""REPLAY: a day's price snapshots scored as the live 09:30 picks would have been, from each snapshot's prices
(~/horses/REPLAY_SPEC.md). Paper only: it reads saved prices and files, and asks MoviOdds, Betfair and Sporting Life
nothing.

    python horses/replay.py                              # each finished day from 14 Dec not yet replayed, then settle
    python horses/replay.py --day 2026-12-14 [--again]   # one day (--again: replace it)
    python horses/replay.py --check [--day 2026-12-14]   # the 09:30 replay against the live 09:30 picks; saves nothing

For each snapshot logged for a day ('eve', '0801', '0830' ... 'T-10'), every runner is scored from that snapshot's
prices and the live bet rule applied. Each pick goes in horse_replay (never horse_bets), settled at that snapshot's
bet365 price with BOG by settle.settle, as the live bets are; each snapshot's counts and skipped races go in
horse_replay_runs. Rules:
  * a race already off by the snapshot has no picks at it;
  * T-10 is per race: each race is scored at its own 10-minutes-before prices (in one frame, as a run then would);
  * before the snapshot the live run used, our runners the 09:30 card calls non-runners are left to that snapshot's
    prices (Betfair removed or bet365 scratched), as the card then couldn't have known.
A day is replayed once all its races have their result (or two days on). Its 09:30 replay is checked against the
live 09:30 picks every time (section 4 of the spec), and horse_replay_days says whether it passed: the page counts
only the days that did.

Everything but the prices is what the live 09:30 run read. horses/picks.py saves it to Storage
(inputs/<day>_0930.json.gz): Sporting Life's cards and going as they were at 09:30, the history's races and the
models. The first live day, 14 Dec, ran before that was saved, so its inputs are rebuilt:
  * cards: the results pages horses/results.py keeps (raw_sl/races), with the results taken out, as
    model/check_live.py does. A horse that came out after the pick is left to the snapshot's prices to say so
    (Betfair removed or bet365 scratched), as the 09:30 card couldn't have known;
  * going: the going in those results (the racecards page's going at 09:30 wasn't kept);
  * history: the days model/history had at the run's time (days.json says when each was added);
  * models: the ones the run used (model/current, or model/archive/<last day trained on>).
The scoring is picks.score_races, the live code itself, and the settling settle.settle.

--check scores the snapshot the live 09:30 run used and compares it with what that run saved: the picks (horse,
bet365 price, stake, P/L at BOG, SP and Betfair SP) and every runner scored (p and ev). It exits 1 if any pick differs.

Run by .github/workflows/horses-replay.yml. Needs SUPABASE_URL and SUPABASE_SECRET_KEY, pandas, pyarrow and lightgbm.
Logs show counts only: the run logs are public.
"""
import argparse
import copy
import gzip
import json
import sys
import tempfile
import time
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "model"))
sys.path.insert(0, str(HERE))
import picks  # noqa: E402  (brings in results.py and greyhounds/supa.py)
import results as res  # noqa: E402
import settle  # noqa: E402
import stored  # noqa: E402
import supa  # noqa: E402

BUCKET = "horses"
LIVE = "0930"
FIRST_DAY = date(2026, 12, 14)
OUT = ("NONRUNNER", "WITHDRAWN")


# ---- pure pieces (tested in horses/test_replay.py)

def label_rank(label):
    """Snapshots in time order: the night before, the half hours, then 10 minutes before each off."""
    return -1 if label == "eve" else 9999 if label == "T-10" else int(label) if label.isdigit() else 9998


def day_ready(races, now, today, day):
    """A day can be replayed once every race is over and has its result (or was abandoned), or two days on."""
    if day >= today + timedelta(days=1):
        return False
    if day <= today - timedelta(days=2):
        return True
    return all(res.utc(r["off_at"]) <= now and (r.get("sl_done_at") or "abandon" in (r.get("result_note") or "").lower())
               for r in races.values())


def replay_rows(day, label, te, races, prices, results, model_through, stamp):
    """The scored runners' picks -> horse_replay rows, settled where the result is in (settle.settle, as the live
    bets). Every row has every settlement column, so a batch has the same keys."""
    out = []
    for _, r in te[te.pick.astype(bool)].iterrows():
        race = races[r.our_race]
        price = prices.get((r.our_race, r.selection_id)) or {}
        row = dict(day=day.isoformat(), label=label, race_id=r.our_race, selection_id=r.selection_id,
                   horse=price.get("horse") or r.horse, course=race.get("course"), off_at=race.get("off_at"),
                   race_type=str(r.rtype), handicap=bool(r.handicap), taken_at=price.get("taken_at"),
                   field_at_pick=int(r.field), places=int(r.places), ew_frac=float(r.ewfrac),
                   bf_price=picks.num_or_none(r.mwap, 3), b365_price=float(r.b365), b365_frac=price.get("b365_frac"),
                   p=picks.num_or_none(r.p, 5), ppa=picks.num_or_none(r.ppa, 5), ev=picks.num_or_none(r.ev, 4),
                   confidence=int(r.confidence), stake=int(r.stake), model_through=model_through, replayed_at=stamp)
        bet = dict(selection_id=r.selection_id, stake=int(r.stake), b365_price=float(r.b365), handicap=bool(r.handicap),
                   field_at_pick=int(r.field))
        s = settle.settle(bet, race, results.get(r.our_race, []))
        row.update({c: (s or {}).get(c) for c in settle.COLUMNS}, settled_at=stamp if s else None)
        out.append(row)
    return out

def card_from_result(race):
    """A Sporting Life results page's race -> (the card as it was before the off, (going code, going)): the result,
    SPs, comments, going and times taken out. As model/check_live.as_card."""
    race = json.loads(json.dumps(race))
    rs = race["race_summary"]
    going = (rs.get("going_shortcode"), rs.get("going"))
    for k in ("going", "going_shortcode", "winning_time", "off_time"):
        rs[k] = None
    for y in race.get("rides") or []:
        for k in ("finish_position", "finish_distance", "casualty", "ride_description", "betting"):
            y.pop(k, None)
    return race, going


def runners_back_in(cards, ours):
    """Rebuilt cards: our runners the result calls non-runners go back to RUNNER, so the snapshot's prices decide
    (picks.live_status), as at the time. Rides that aren't ours keep the result's status. -> how many went back."""
    n = 0
    for race_id, card in cards.items():
        for y in res.match_rides(card.get("rides") or [], ours.get(race_id, [])).values():
            if y.get("ride_status") in OUT:
                y["ride_status"] = "RUNNER"
                n += 1
    return n


def history_keep(manifest, made_at, R_all):
    """(seed_through, [race ids after the seed]) of the history at `made_at`, from days.json: the days added by then."""
    import pandas as pd
    seed = manifest["seed_through"]
    days = [d for d, x in (manifest.get("days") or {}).items() if x.get("at") and res.utc(x["at"]) <= res.utc(made_at)]
    ids = R_all.race_id[pd.to_datetime(R_all.date).isin(pd.to_datetime(days))] if days else []
    return seed, sorted(list(ids) if isinstance(ids, list) else ids.tolist())


def priced_at(rows, races):
    """The races a snapshot can pick in: priced in it, and not off by the time it was taken. -> (priced, {race: why})."""
    taken = {}
    for (race_id, _), p in rows.items():
        t = res.utc(p["taken_at"])
        taken[race_id] = min(taken.get(race_id, t), t)
    priced, skip = set(), {}
    for race_id, t in taken.items():
        if res.utc(races[race_id]["off_at"]) <= t:
            skip[race_id] = "off by the snapshot"
        else:
            priced.add(race_id)
    return priced, skip


def same(a, b, tol=1e-9):
    if a is None or b is None:
        return a is None and b is None
    return abs(float(a) - float(b)) <= tol


def compare(live_bets, replay_bets, live_scores, replay_scores):
    """Live against replay, by (race, selection). live_bets/replay_bets: {key: dict(b365_price, stake, pl_bog, pl_sp,
    pl_bsp_win)}; live_scores/replay_scores: {key: dict(p, ev)}, p at 5 dp and ev at 4 dp. -> counts (no names)."""
    both = set(live_bets) & set(replay_bets)
    out = dict(live=len(live_bets), replay=len(replay_bets), horse=len(both),
               price=sum(same(live_bets[k]["b365_price"], replay_bets[k]["b365_price"]) for k in both),
               stake=sum(int(live_bets[k]["stake"]) == int(replay_bets[k]["stake"]) for k in both),
               pl=sum(all(same(live_bets[k][c], replay_bets[k][c]) for c in ("pl_bog", "pl_sp", "pl_bsp_win")) for k in both))
    out["picks_same"] = out["live"] == out["replay"] == out["horse"] == out["price"] == out["stake"] == out["pl"]
    sboth = set(live_scores) & set(replay_scores)
    out.update(scored_live=len(live_scores), scored_replay=len(replay_scores), scored_both=len(sboth),
               p_same=sum(same(live_scores[k]["p"], replay_scores[k]["p"], 1e-12) for k in sboth),
               ev_same=sum(same(live_scores[k]["ev"], replay_scores[k]["ev"], 1e-12) for k in sboth))
    races_off = {k[0] for k in sboth if not (same(live_scores[k]["p"], replay_scores[k]["p"], 1e-12)
                                            and same(live_scores[k]["ev"], replay_scores[k]["ev"], 1e-12))}
    races_off |= {k[0] for k in set(live_scores) ^ set(replay_scores)}
    out["races_live"] = len({k[0] for k in live_scores})
    out["races_differ"] = len(races_off)
    return out


# ---- Supabase and Storage

def fetch(store, name):
    with tempfile.NamedTemporaryFile(delete=False) as f:
        path = f.name
    try:
        return Path(path).read_bytes() if store.download(BUCKET, name, path) else None
    finally:
        Path(path).unlink(missing_ok=True)


def load_day(store, day):
    """The day's races, runners, results, and every snapshot's prices: {label: {(race, selection): row}}."""
    races = {r["race_id"]: r for r in store.get_all(
        "horse_races", {"day": "eq." + day.isoformat(),
                        "select": "race_id,day,off_at,course,handicap,race_type,field_at_off,result_note,sl_race_id,sl_done_at"},
        "race_id")}
    ours, results, by_label = {}, {}, {}
    ids = list(races)
    for i in range(0, len(ids), 50):
        part = supa.in_list(ids[i:i + 50])
        for r in store.get_all("horse_runners", {"race_id": part, "select": "race_id,selection_id,horse,cloth"}, "race_id,selection_id"):
            ours.setdefault(r["race_id"], []).append(r)
        for r in store.get_all("horse_results", {"race_id": part, "select": "race_id,selection_id,nonrunner,pos,pos_text,sp,bsp,sl_at"},
                               "race_id,selection_id"):
            results.setdefault(r["race_id"], []).append(r)
    for p in store.get_all("horse_prices", {"day": "eq." + day.isoformat(), "select": picks.PRICE_COLS}, "race_id,selection_id,label"):
        by_label.setdefault(p["label"], {})[(p["race_id"], p["selection_id"])] = picks.price_row(p)
    return races, ours, results, by_label


def day_inputs(store, day, run, races, ours, R_all):
    """The live run's inputs besides the prices: saved by it, or rebuilt for a day before they were (see the top)."""
    saved = fetch(store, picks.INPUTS % (day.isoformat(), LIVE))
    if saved is not None:
        x = json.loads(gzip.decompress(saved))
        keep = (x["seed_through"], x["history_races"]) if x.get("seed_through") and x.get("history_races") is not None else None
        return dict(source="saved by the live run", cards=x["cards"], going={k: tuple(v) for k, v in x["going"].items()},
                    keep=keep, model_through=x["model_through"], back_in=0)
    cards, going = {}, {}
    for race_id, r in races.items():
        if not r.get("sl_race_id"):
            continue
        content = fetch(store, "raw_sl/races/%s/%s_%s.json.gz" % (day.year, day.isoformat(), r["sl_race_id"]))
        if content is None:
            continue
        card, g = card_from_result(json.loads(gzip.decompress(content)))
        if not card.get("rides"):
            continue
        cards[race_id] = card
        if g[0]:
            going[str(card["race_summary"]["race_summary_reference"]["id"])] = g
    back_in = runners_back_in(cards, ours)
    manifest = stored.get(store, picks.HISTORY + "/days.json")
    keep = history_keep(json.loads(manifest.read_text()), run["made_at"], R_all) if manifest else None
    return dict(source="rebuilt from the results", cards=cards, going=going, keep=keep, model_through=run["model_through"],
                back_in=back_in)


def load_models(store, model_through):
    """The models trained through `model_through`: model/current if it's those, else model/archive/<day>."""
    import score
    for folder in (picks.MODELS, "model/archive/%s" % model_through):
        meta = stored.get(store, folder + "/meta.json")
        if meta is None or json.loads(meta.read_text())["trained_through"] != str(model_through):
            continue
        for n in json.loads(meta.read_text())["files"]:
            if stored.get(store, "%s/%s" % (folder, n)) is None:
                raise RuntimeError("Storage is missing %s/%s" % (folder, n))
        return score.load(meta.parent)
    raise RuntimeError("no models trained through %s in Storage" % model_through)


def history_files(store):
    import pandas as pd
    hist = [stored.get(store, "%s/%s" % (picks.HISTORY, n)) for n in ("races.parquet", "runners_bf.parquet")]
    if None in hist:
        raise RuntimeError("Storage has no model history")
    return pd.read_parquet(hist[0]), pd.read_parquet(hist[1])


def live_run(store, day):
    run = store.get("horse_pick_runs", {"day": "eq." + day.isoformat(), "pick_time": "eq." + LIVE,
                                        "select": "made_at,price_label,model_through,races_scored,picks,skipped"})
    return run[0] if run and run[0].get("price_label") else None


def check_label(store, day, te, rows):
    """The replay at the live run's snapshot against the live 09:30 picks and scores: compare()'s counts."""
    key = lambda r: (r["race_id"], r["selection_id"])
    live_bets = {key(b): b for b in store.get_all("horse_bets", {"day": "eq." + day.isoformat(), "pick_time": "eq." + LIVE,
                                                                 "select": "race_id,selection_id,b365_price,stake,pl_bog,pl_sp,pl_bsp_win"},
                                                  "race_id,selection_id")}
    live_scores = {key(s): s for s in store.get_all("horse_scores", {"day": "eq." + day.isoformat(), "pick_time": "eq." + LIVE,
                                                                     "select": "race_id,selection_id,p,ev"}, "race_id,selection_id")}
    replay_scores = {(r.our_race, r.selection_id): dict(p=picks.num_or_none(r.p, 5), ev=picks.num_or_none(r.ev, 4))
                     for _, r in te.iterrows()}
    return compare(live_bets, {key(r): r for r in rows}, live_scores, replay_scores)


def check(store, day):
    run = live_run(store, day)
    if not run:
        print("%s: no live %s run with prices to check against." % (day, LIVE))
        return 1
    t0 = time.time()
    races, ours, results, by_label = load_day(store, day)
    R_all, U_all = history_files(store)
    inp = day_inputs(store, day, run, races, ours, R_all)
    R_hist, U_hist = picks.history_before(R_all, U_all, day, inp["keep"])
    models = load_models(store, inp["model_through"])
    prices = by_label.get(run["price_label"]) or {}
    priced, skip = priced_at(prices, races)
    t1 = time.time()
    te = picks.score_races(day, priced, inp["cards"], inp["going"], ours, prices, R_hist, U_hist, models, skip)
    t2 = time.time()
    rows = replay_rows(day, run["price_label"], te, races, prices, results, inp["model_through"], None)
    c = check_label(store, day, te, rows)
    why = Counter(skip.values())
    print("Check %s %s: prices from %s; models to %s; history to %s (%d races); inputs %s%s." % (
        day, LIVE, run["price_label"], inp["model_through"], max(R_hist.date), len(R_hist), inp["source"],
        "; %d of our runners the results call non-runners left to the prices" % inp["back_in"] if inp["source"].startswith("rebuilt") else ""))
    print("  Picks: live %d, replay %d; the same horse %d, bet365 price %d, stake %d, P/L at BOG, SP and Betfair SP %d." % (
        c["live"], c["replay"], c["horse"], c["price"], c["stake"], c["pl"]))
    print("  Runners scored: live %d in %d races, replay %d; in both %d, p the same %d, ev the same %d; races that differ %d." % (
        c["scored_live"], c["races_live"], c["scored_replay"], c["scored_both"], c["p_same"], c["ev_same"], c["races_differ"]))
    print("  Races skipped: live %s; replay %s." % (
        ", ".join("%d %s" % (n, w) for w, n in sorted((run.get("skipped") or {}).items())) or "none",
        ", ".join("%d %s" % (n, w) for w, n in sorted(why.items())) or "none"))
    print("  %s [inputs %.0fs, scoring %.0fs]" % ("PASS: the replay makes the live picks." if c["picks_same"] else
                                                  "FAIL: the replay's picks differ from the live picks.", t1 - t0, t2 - t1))
    return 0 if c["picks_same"] else 1


def replay_day(store, day, R_all, U_all):
    """Every snapshot of one day, saved: horse_replay, horse_replay_runs and the day's row with its check."""
    stamp = datetime.now(timezone.utc).isoformat()
    for t in ("horse_replay", "horse_replay_runs"):
        store.delete(t, day="eq." + day.isoformat())
    run = live_run(store, day)
    if not run:
        store.upsert("horse_replay_days", [dict(day=day.isoformat(), replayed_at=stamp, snapshots=0, picks=0,
                                                note="no live 09:30 run to take the cards from")], "day")
        print("%s: no live 09:30 run, so nothing to replay from." % day)
        return 0
    t0 = time.time()
    races, ours, results, by_label = load_day(store, day)
    inp = day_inputs(store, day, run, races, ours, R_all)
    R_hist, U_hist = picks.history_before(R_all, U_all, day, inp["keep"])
    models = load_models(store, inp["model_through"])
    live_label = run["price_label"]
    early = copy.deepcopy(inp["cards"])
    if inp["source"].startswith("saved"):
        runners_back_in(early, ours)
    all_rows, runs, c = [], [], None
    for label in sorted(by_label, key=label_rank):
        prices = by_label[label]
        priced, skip = priced_at(prices, races)
        cards = early if label_rank(label) < label_rank(live_label) else inp["cards"]
        te = picks.score_races(day, priced, cards, inp["going"], ours, prices, R_hist, U_hist, models, skip)
        rows = replay_rows(day, label, te, races, prices, results, inp["model_through"], stamp)
        if label == live_label:
            c = check_label(store, day, te, rows)
        why = Counter(skip.values())
        runs.append(dict(day=day.isoformat(), label=label, taken_at=min(p["taken_at"] for p in prices.values()),
                         races=len({r for r, _ in prices}), races_off=why.pop("off by the snapshot", 0),
                         races_scored=int(te.our_race.nunique()), runners_scored=int(len(te)), picks=len(rows),
                         skipped=dict(why), replayed_at=stamp))
        all_rows += rows
        print("  %s: %d races, %d off, %d scored (%d runners); %d picks" % (
            label, runs[-1]["races"], runs[-1]["races_off"], runs[-1]["races_scored"], runs[-1]["runners_scored"], len(rows)))
    for i in range(0, len(all_rows), 500):
        store.upsert("horse_replay", all_rows[i:i + 500], "day,label,race_id,selection_id")
    store.upsert("horse_replay_runs", runs, "day,label")
    passed = bool(c and c["picks_same"])
    store.upsert("horse_replay_days", [dict(
        day=day.isoformat(), replayed_at=stamp, inputs=inp["source"], model_through=inp["model_through"],
        history_through=str(max(R_hist.date)) if len(R_hist) else None, live_label=live_label, snapshots=len(runs),
        picks=len(all_rows), check_passed=passed, check_counts=c,
        note=None if c else "no %s snapshot to check against the live picks" % live_label)], "day")
    print("%s: %d snapshots, %d picks; inputs %s. 09:30 against the live picks: %s. [%.0fs]" % (
        day, len(runs), len(all_rows), inp["source"],
        "the same" if passed else "DIFFERENT (%s)" % ", ".join("%s %s" % (k, v) for k, v in (c or {}).items() if k != "picks_same"),
        time.time() - t0))
    return 0 if passed else 1


def days_to_do(store, now):
    """Days from FIRST_DAY with races, ready (day_ready) and not yet replayed."""
    today = now.astimezone(res.UK).date()
    done = {r["day"] for r in store.get_all("horse_replay_days", {"select": "day"}, "day")}
    by_day = {}
    for r in store.get_all("horse_races", {"day": "gte." + FIRST_DAY.isoformat(),
                                           "select": "race_id,day,off_at,sl_done_at,result_note"}, "race_id"):
        by_day.setdefault(r["day"], {})[r["race_id"]] = r
    return [date.fromisoformat(d) for d in sorted(by_day)
            if d not in done and day_ready(by_day[d], now, today, date.fromisoformat(d))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="the %s replay against the live %s picks; saves nothing" % (LIVE, LIVE))
    ap.add_argument("--day", help="YYYY-MM-DD: just this day (with --check, default %s)" % FIRST_DAY)
    ap.add_argument("--again", action="store_true", help="replay the day again even if it's done")
    args = ap.parse_args()
    store = supa.store()
    if args.check:
        return check(store, date.fromisoformat(args.day) if args.day else FIRST_DAY)
    now = datetime.now(timezone.utc)
    if args.day:
        day = date.fromisoformat(args.day)
        done = store.get("horse_replay_days", {"day": "eq." + day.isoformat(), "select": "day"})
        days = [day] if args.again or not done else []
        if not days:
            print("%s: already replayed (tick 'again' to replace it)." % day)
    else:
        days = days_to_do(store, now)
    failed = 0
    if days:
        R_all, U_all = history_files(store)
        for day in days:
            failed += replay_day(store, day, R_all, U_all)
    else:
        print("No day to replay.")
    done, waiting = settle.settle_table(store, "horse_replay")
    print("Replay picks settled: %d; %d waiting for their result." % (done, waiting))
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        rc = main()
    except supa.Failed as e:
        print("%s. If a horse_replay table is missing, run supabase/migration_horses_replay.sql." % e)
        rc = 1
    finally:
        stored.report()
    sys.exit(rc)
