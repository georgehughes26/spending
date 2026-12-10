"""The Greyhounds job, run by GitHub Actions (.github/workflows/greyhounds.yml). The Supabase
timer in supabase/greyhounds_job_timer.sql starts it every half hour.

    python greyhounds/job.py version   # which greyhounds.db Storage holds, for the Actions cache
    python greyhounds/job.py run       # one pass

One pass:
  1. Gets greyhounds.db: from the Actions cache if that holds the stored version, else Supabase Storage,
     which keeps it gzipped as greyhounds.db.gz. It stops if the database is over 45 MB.
  2. Copies in what the Edge Function saved: Betfair races and runners, Betfair's projected SPs
     (gh_bf_sp) and the first bet365 prices (gh_bet365).
  3. Official GBGB results for earlier days, and Betfair's for today's finished races.
  4. Replays, and tops up the form book.
  5. Picks today's races that haven't started, once yesterday's official results are in
     (or from 9:30, or 45 minutes before the next race, if they're late).
  6. Sends changed races to gh_races and changed bets to gh_bets (bets.py: 40%+ is 1 unit, 50%+ is 2),
     and the model's details to gh_model, for the page.
  7. Saves greyhounds.db back to Storage (gzipped) if anything changed, unless it's grown past 45 MB.
A step that fails doesn't stop the others; the run then shows as failed.
The log shows counts only: no dogs, prices or results.
"""
import hashlib
import json
import os
import sqlite3
import sys
import traceback
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import betfair
import bets
import db
import export_dashboard
import gbgb
import history
import model
import morning
import replay
import rp
import settle
import supa
import telegram_posts
from collect import today

BUCKET, FILE = "greyhounds", "greyhounds.db.gz"  # gzipped: about a third of the size
PICK_BY = "09:30"      # pick by then even if yesterday's official results aren't out yet
PICK_AHEAD_MIN = 45    # ...or this close to the next race
UK = ZoneInfo("Europe/London")


def output(name, value):
    """Passes a value to the workflow's later steps."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a") as f:
            f.write("%s=%s\n" % (name, value))


def cache_key(version):
    return "greyhounds-db-" + "".join(c for c in version if c.isalnum())[:80]


def usable(path):
    if not os.path.exists(path):
        return False
    with open(path, "rb") as f:
        if f.read(16) != b"SQLite format 3\x00":
            return False
    con = sqlite3.connect(path)
    try:
        return con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    except sqlite3.DatabaseError:
        return False
    finally:
        con.close()


def too_big(path):
    """Why the database can't be used or saved, if it's over the size limit. None if it's fine."""
    mb = db.size_mb(path)
    if mb <= db.MAX_MB:
        return None
    return ("The database is %.1f MB, over the %d MB limit (Supabase's free plan takes files up to 50 MB). "
            "Make a trimmed copy with seed.py and upload that: see greyhounds/README.md." % (mb, db.MAX_MB))


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ------------------------------------------------------------------ steps

def pull_betfair(con):
    """Yesterday's to tomorrow's Betfair races and runners."""
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    markets = betfair.markets(yesterday, days=3)
    for m in markets:
        con.execute("""INSERT INTO bf_markets(market_id, track, race_dt) VALUES(?,?,?)
                       ON CONFLICT(market_id) DO UPDATE SET track=excluded.track, race_dt=excluded.race_dt
                       WHERE bf_markets.track IS NOT excluded.track OR bf_markets.race_dt IS NOT excluded.race_dt""",
                    (m["market_id"], m["track"], betfair.uk_time(m["race_dt"])))
        runners = {(str(r["selection_id"]), int(r["trap"]), betfair.dog_name(r["name"])) for r in m.get("runners") or []}
        have = {(r[0], r[1], r[2]) for r in con.execute(
            "SELECT selection_id, trap, name FROM bf_runners WHERE market_id=?", (m["market_id"],))}
        if runners and runners != have:  # a reserve came in, say: the market's runners are replaced
            con.execute("DELETE FROM bf_runners WHERE market_id=?", (m["market_id"],))
            con.executemany("INSERT INTO bf_runners(market_id, selection_id, trap, name) VALUES(?,?,?,?)",
                            [(m["market_id"],) + r for r in sorted(runners)])
    con.commit()
    print("Betfair: %d races from yesterday to tomorrow." % len(markets))


def pull_prices(con):
    """Betfair's projected SPs, the first bet365 prices and bet365's same-day results that the Edge Function
    saved since yesterday.

    A projected SP is replaced by a later one (the last one before the off is the one that counts).
    A bet365 price is kept as first seen and never changed. A race's bet365 result replaces the one held
    for it when it has changed (interim, then final). bet365 results are only used until GBGB's official
    result is in, so they aren't copied after that, and they're removed then too (but kept for the bets' races,
    a few a day): the Edge Function saves one for every race, about 120 a day."""
    store = supa.store()
    since = betfair.utc_range((date.today() - timedelta(days=1)).isoformat())[0]
    sp = 0
    for r in store.get_all("gh_bf_sp", [("select", "market_id,selection_id,near,at"), ("at", "gte." + since)],
                           "market_id,selection_id"):
        if r.get("near") is None:
            continue
        sp += con.execute("""INSERT INTO bf_projected(market_id, selection_id, near, at) VALUES(?,?,?,?)
                             ON CONFLICT(market_id, selection_id) DO UPDATE SET near=excluded.near, at=excluded.at
                             WHERE excluded.at >= bf_projected.at
                               AND (bf_projected.near IS NOT excluded.near OR bf_projected.at IS NOT excluded.at)""",
                          (r["market_id"], str(r["selection_id"]), float(r["near"]), betfair.uk_time(r["at"]))).rowcount
    b365 = 0
    for r in store.get_all("gh_bet365", [("select", "race_id,trap,price,frac,seen_at"), ("seen_at", "gte." + since)],
                           "race_id,trap"):
        b365 += con.execute("""INSERT OR IGNORE INTO bet365_prices(race_id, trap, price, frac, seen_at, price_ts)
                               VALUES(?,?,?,?,?,'')""",
                            (r["race_id"], int(r["trap"]), float(r["price"]), r.get("frac") or "",
                             betfair.uk_time(r["seen_at"]))).rowcount
    results = {}
    for r in store.get_all("gh_bet365_results", [("select", "race_id,trap,pos,name,sp_frac,sp,fav,status,resulted_at"),
                                                 ("saved_at", "gte." + since)], "race_id,trap"):
        results.setdefault(r["race_id"], []).append(
            (int(r["trap"]), None if r.get("pos") is None else int(r["pos"]), r.get("name") or "", r.get("sp_frac") or "",
             None if r.get("sp") is None else float(r["sp"]), int(r.get("fav") or 0), r.get("status") or "",
             r.get("resulted_at") or ""))
    official = lambda race_id: con.execute("SELECT 1 FROM outcomes WHERE race_id=? AND source='gbgb'",
                                           (race_id,)).fetchone() is not None
    changed = 0
    for race_id, placed in results.items():
        if official(race_id):
            continue
        held = con.execute("""SELECT trap, pos, name, sp_frac, sp, fav, status, resulted_at FROM bet365_results
                              WHERE race_id=?""", (race_id,)).fetchall()
        if sorted(map(tuple, held)) == sorted(placed):
            continue  # unchanged: leave the database as it is, so it isn't uploaded again for nothing
        con.execute("DELETE FROM bet365_results WHERE race_id=?", (race_id,))
        con.executemany("""INSERT INTO bet365_results(race_id, trap, pos, name, sp_frac, sp, fav, status, resulted_at)
                           VALUES(?,?,?,?,?,?,?,?,?)""", [(race_id,) + p for p in placed])
        changed += 1
    dropped = con.execute("""DELETE FROM bet365_results
                             WHERE race_id IN (SELECT race_id FROM outcomes WHERE source = 'gbgb')
                               AND race_id NOT IN (SELECT race_id FROM picks WHERE source = 'model' AND mode = 'live'
                                                   AND score >= ?)""", (bets.BET_MIN,)).rowcount
    con.commit()
    print("Prices: %d new or later Betfair projected SPs, %d new bet365 prices, %d new or updated bet365 results"
          "%s." % (sp, b365, changed, ", %d officially resulted ones removed" % dropped if dropped else ""))


def official_results(con):
    n = settle.settle_gbgb_past(con)
    print("Official results: %d races confirmed." % n)
    n = settle.repick_v1_with_v2(con)
    if n:
        print("  %d older v1 picks re-picked with the live model (form from before each race only)." % n)


def betfair_results(con):
    n = settle.settle_betfair(con)
    print("Betfair results: %d races settled for now (at Betfair SP until the official SP comes)." % n)
    # the favourite as a benchmark pick, for report.py; only new or changed ones are written
    rows = con.execute("""SELECT o.race_id, o.fav_trap, COALESCE(r.name, 'Favourite (unplaced)') AS name FROM outcomes o
                          JOIN picks m ON m.race_id = o.race_id AND m.source = 'model' AND m.mode = 'live'
                          LEFT JOIN picks f ON f.race_id = o.race_id AND f.source = 'fav' AND f.mode = 'live'
                          LEFT JOIN runs r ON r.race_id = o.race_id AND r.trap = o.fav_trap
                          WHERE o.fav_trap IS NOT NULL AND (f.race_id IS NULL OR f.trap IS NOT o.fav_trap)""").fetchall()
    for r in rows:
        db.save_pick(con, r["race_id"], "fav", "live", r["fav_trap"], r["name"])
    con.commit()


def ready_to_pick(con):
    """Picks wait for yesterday's official results, which give the freshest form, unless it's getting late."""
    yesterday = (date.today() - timedelta(days=1)).isoformat()

    def ready(races):
        if gbgb.have_day(con, yesterday):
            return True
        now = datetime.now()
        first = min(datetime.strptime(r["race_dt"], "%Y-%m-%d %H:%M") for r in races)
        if now.strftime("%H:%M") >= PICK_BY or (first - now).total_seconds() <= PICK_AHEAD_MIN * 60:
            print("Picks: yesterday's official results aren't out, so picking with the form we have.")
            return True
        print("Picks: waiting for yesterday's official results (until %s at the latest)." % PICK_BY)
        return False
    return ready


def page_row(x):
    """An export row -> a gh_races row."""
    settled = x["winner_trap"] is not None
    official = x["kind"] == "replay" or x["result_source"] == "official"
    return {
        "race_id": x["race_id"], "kind": x["kind"], "test": bool(x["test"]),
        "race_dt": datetime.strptime("%s %s" % (x["date"], x["time"]), "%Y-%m-%d %H:%M").replace(tzinfo=UK).isoformat(),
        "day": x["date"], "track": x["track"], "grade": x["grade"], "distance": x["distance"],
        "status": x["status"], "version": x["version"],
        "model_trap": x["model_trap"], "model_pick": x["model_pick"], "win_chance": x["win_chance"],
        "margin": x["margin"], "coverage": x["coverage"],
        "rp_trap": x["rp_trap"], "rp_pick": x["rp_pick"],
        "agree": None if x["rp_trap"] is None else bool(x["agree"]),
        "open_price": x["model_open"], "model_bsp": x["model_bsp"], "price_move": x["price_move"],
        "fav_bsp": x["fav_bsp"], "model_pl_bsp": x["model_pl_bsp"], "fav_pl_bsp": x["fav_pl_bsp"],
        "winner_trap": x["winner_trap"], "winner": x["winner"], "winner_sp": x["winner_sp"] or None,
        "result_source": ("official" if official else "provisional") if settled else None,
        "fav_trap": x["fav_trap"],
        "model_won": x["model_won"], "model_pl": x["model_pl"], "model_pl_open": x["model_pl_open"],
        "fav_won": x["fav_won"], "fav_pl": x["fav_pl"], "rp_won": x["rp_won"], "rp_pl": x["rp_pl"],
    }


def bet_row(b):
    """A bets.py row -> a gh_bets row."""
    blank = lambda v: v if v != "" else None
    return {
        "race_id": b["race_id"], "day": b["date"],
        "race_dt": datetime.strptime("%s %s" % (b["date"], b["time"]), "%Y-%m-%d %H:%M").replace(tzinfo=UK).isoformat(),
        "track": b["track"], "grade": blank(b["grade"]), "distance": b["distance"],
        "trap": b["trap"], "dog": b["dog"], "chance": b["chance"], "stake": b["stake"],
        "status": b["status"], "winner": blank(b["winner"]), "result": blank(b["result"]),
        "b365": b["b365"], "b365_frac": blank(b["b365_frac"]), "b365_at": blank(b["b365_at"]),
        "bf_sp": b["bf_sp"], "bf_sp_kind": blank(b["bf_sp_kind"]),
        "bookie_sp": b["bookie_sp"], "bookie_sp_text": blank(b["bookie_sp_text"]),
        "pl_b365": b["pl_b365"], "pl_bf_sp": b["pl_bf_sp"], "pl_bookie": b["pl_bookie"],
    }


def push(con, store, table, pushed, rows, what):
    """Sends the rows that changed since the last run (all of them the first time), and removes ones
    that have gone. `pushed` is the local table that remembers what `table` holds."""
    hashes = {r["race_id"]: hashlib.sha1(json.dumps(r, sort_keys=True).encode()).hexdigest() for r in rows}
    have = dict(con.execute("SELECT race_id, hash FROM %s" % pushed).fetchall())
    if have and store.count(table) < len(have):
        print("Page: %s has fewer %s than were sent before, so sending them all again." % (table, what))
        con.execute("DELETE FROM %s" % pushed)
        have = {}
    changed = [r for r in rows if have.get(r["race_id"]) != hashes[r["race_id"]]]
    stamp = datetime.now(timezone.utc).isoformat()
    for i in range(0, len(changed), 500):
        batch = changed[i:i + 500]
        store.upsert(table, [dict(r, updated_at=stamp) for r in batch], "race_id")
        con.executemany("INSERT OR REPLACE INTO %s(race_id, hash) VALUES(?,?)" % pushed,
                        [(r["race_id"], hashes[r["race_id"]]) for r in batch])
        con.commit()
    gone = sorted(set(have) - set(hashes))
    for i in range(0, len(gone), 100):
        store.delete(table, race_id=supa.in_list(gone[i:i + 100]))
        con.executemany("DELETE FROM %s WHERE race_id=?" % pushed, [(g,) for g in gone[i:i + 100]])
        con.commit()
    print("Page: %d %s sent, %d removed, %d in all." % (len(changed), what, len(gone), len(rows)))


def push_races(con, store):
    push(con, store, "gh_races", "pushed", [page_row(x) for x in export_dashboard.rows(con)], "races")


def push_bets(con, store):
    push(con, store, "gh_bets", "pushed_bets", [bet_row(b) for b in bets.rows(con)], "bets")


V4_TEST_PATH = os.path.join(db.HERE, "model_v4_test.json")  # the walk-forward test that came with model_v4.json


def model_info(con, failed):
    def load(path):
        with open(path) as f:
            return json.load(f)
    # the live model is the newest one trained, as model.pick chooses: v4, else v3, else v2
    try:
        import model_v4
        live = model_v4.params()
    except Exception:
        live = None
    version = "v4" if live else "v3" if model.v3_params() else "v2"
    if not live:
        live = load(model.V3_PATH if version == "v3" else model.V2_PATH)
    test = load(V4_TEST_PATH) if version == "v4" and os.path.exists(V4_TEST_PATH) else None
    rp_today = con.execute("SELECT result FROM rp_asked WHERE day=?", (today(),)).fetchone()
    return {
        "version": version,
        "label": live.get("version") or version,
        "trained": live["trained"],
        "features": len(live["cols"]),
        "bet_rule": {"one_unit": round(100 * bets.BET_MIN), "two_units": round(100 * bets.BET_TWO),
                     "min_coverage": bets.MIN_COVERAGE, "commission": bets.COMM},
        "bet_test": test,  # v4: the walk-forward test of the bet rule over 2026 (model_v4_test.json)
        "min_coverage": model.MIN_COVERAGE,
        "live_start": db.LIVE_START,
        "test_days": db.TEST_DAYS,
        "replay_from": replay.REPLAY_START,
        "replay_periods": [[replay.REPLAY_START, replay.REPLAY_END]],
        "job": {
            "ran_at": datetime.now(timezone.utc).isoformat(),
            "racing_post_today": rp_today[0] if rp_today else None,
            "official_results_to": con.execute("SELECT MAX(day) FROM gbgb_days").fetchone()[0],
            "failed": failed,
        },
    }


# ------------------------------------------------------------------ main

def version():
    v = supa.store().file_version(BUCKET, FILE)
    if v is None:
        print("There's no greyhounds.db.gz in Supabase Storage yet.")
    output("key", cache_key(v) if v else "")


def run():
    store = supa.store()
    gz = db.DB_PATH + ".gz"
    if usable(db.DB_PATH):
        print("Database: from the Actions cache (%.1f MB)." % db.size_mb(db.DB_PATH))
    else:
        if not store.download(BUCKET, FILE, gz):
            sys.exit("There's no greyhounds.db.gz in Supabase Storage (bucket 'greyhounds'). "
                     "Make one with seed.py and upload it: see greyhounds/README.md.")
        try:
            db.unpack(gz, db.DB_PATH)
        except (OSError, EOFError):  # not gzip, or cut short
            sys.exit("The greyhounds.db.gz in Supabase Storage isn't a whole gzipped file. Make it with seed.py.")
        finally:
            os.remove(gz)
        if not usable(db.DB_PATH):
            sys.exit("The greyhounds.db.gz in Supabase Storage isn't a working database.")
        print("Database: downloaded from Supabase Storage (%.1f MB)." % db.size_mb(db.DB_PATH))
    problem = too_big(db.DB_PATH)
    if problem:
        sys.exit(problem)
    before = digest(db.DB_PATH)
    con = db.connect()
    failed = []

    def step(name, fn):
        try:
            fn()
        except rp.Blocked as e:
            con.commit()  # keep what was saved before the site stopped answering
            print("%s: GBGB %s (%s). It'll try again on a later run." % (name, "refused" if e.refused else "is busy", e))
            if e.refused:
                failed.append(name)
        except Exception as e:
            con.rollback()
            frame = traceback.extract_tb(e.__traceback__)[-1]
            where = "%s:%d" % (os.path.basename(frame.filename), frame.lineno)
            safe = str(e) if isinstance(e, (supa.Failed, supa.NotConfigured, betfair.NotConfigured,
                                            telegram_posts.Refused, telegram_posts.Unknown)) else ""
            print("%s: failed (%s at %s)%s" % (name, type(e).__name__, where, ": " + safe if safe else ""))
            failed.append(name)

    step("Betfair data", lambda: pull_betfair(con))
    step("Prices", lambda: pull_prices(con))
    step("Official results", lambda: official_results(con))
    step("Betfair results", lambda: betfair_results(con))
    step("Replays", lambda: replay.run(con))
    step("Form book", lambda: history.ensure(con, 7, quiet=True))
    step("Picks", lambda: morning.pick(con, ready=ready_to_pick(con)))
    step("Page", lambda: push_races(con, store))
    step("Bets", lambda: push_bets(con, store))
    step("Telegram", lambda: telegram_posts.run(con, store))
    if too_big(db.DB_PATH):
        failed.append("Saving (the database is over %d MB)" % db.MAX_MB)  # shown on the page too
    step("Model details", lambda: store.upsert("gh_model", [{"id": 1, "info": model_info(con, failed),
                                                             "updated_at": datetime.now(timezone.utc).isoformat()}], "id"))
    con.close()

    if not usable(db.DB_PATH):
        sys.exit("The database failed its check after this run, so it wasn't saved. The next run starts from the saved one.")
    if digest(db.DB_PATH) != before:
        problem = too_big(db.DB_PATH)
        if problem:
            sys.exit("This run's changes weren't saved. " + problem)
        db.pack(db.DB_PATH, gz)
        try:
            store.upload(BUCKET, FILE, gz, "application/gzip")
        finally:
            os.remove(gz)
        v = store.file_version(BUCKET, FILE)
        if v:
            output("key", cache_key(v))
        print("Database: saved to Supabase Storage.")
    else:
        print("Database: nothing changed.")
    if failed:
        sys.exit("These steps had a problem: %s." % ", ".join(failed))


if __name__ == "__main__":
    {"version": version, "run": run}[sys.argv[1] if len(sys.argv) > 1 else "run"]()
