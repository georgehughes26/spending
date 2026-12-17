"""Each of the model's picks' first bet365 price, for the ones the Edge Function didn't save.

The Edge Function saves the first bet365 price it sees for every one of today's picks (gh_bet365), as it does for
the bets, and the job copies them into bet365_prices. At first it only did the bets, so this fills in the other
picks from the bet365 log's daily file (bet365_log.py): the price the Edge Function would have taken. It also
catches any pick a failed check missed. Each finished day is done once, the run after its file is written.

A bet is never filled in here: its price stays the one the Edge Function saw (the one the Telegram posts used).

The price taken: the dog's bet365 price at the first check after the pick was made, or if it had none then, the
first one after that, before the race started. As the Edge Function, the dog must be in the same trap with the
same name, not scratched, and the race open (or suspended). A pick made before the log was running that day (it
began on the evening of 10 Dec 2026) gets none: a later price isn't its first. Logs show counts only.
"""
import os
import tempfile
from datetime import date, datetime, timedelta

import bet365_log
import bets
import db

DONE_KEY = "pick_prices_through"  # meta: the last day filled in
FROM = "09:00"                    # the latest the Edge Function's bet365 checks start (UK time): 08:00 from 18 Dec 2026, 09:00 before
SLACK = timedelta(minutes=16)     # its checks are every quarter hour


def _dt(text):
    return datetime.strptime(text[:16], "%Y-%m-%d %H:%M")


def priced(r):
    try:
        odds = float(r["win_odds"] or 0)
    except ValueError:
        return False
    return (r["kind"] == "price" and r["scratched"] != "1" and odds > 1
            and r["race_status"] in ("open", "suspended"))


def first_price(rows, checks, created, start):
    """The pick's price from its own log rows (in check order) and every check time of the day (sorted):
    (decimal, fraction, 'YYYY-MM-DD HH:MM') or None. Times are UK time, as text."""
    if not checks or not start:
        return None
    looked = max(_dt(created) if created else _dt(start[:10] + " 00:00"), _dt(start[:10] + " " + FROM))
    if _dt(checks[0]) > looked + SLACK:
        return None  # the log wasn't running yet when the Edge Function would first have looked
    t = next((c for c in checks if c >= created), None)
    if t is None or t >= start:
        return None
    before = [r for r in rows if r["check_at"] <= t]
    if before and priced(before[-1]):  # its price on the board at that check
        r, seen = before[-1], t
    else:
        r = next((r for r in rows if t < r["check_at"] < start and priced(r)), None)
        if r is None:
            return None
        seen = r["check_at"]
    return float(r["win_odds"]), r["win_frac"] or "", seen[:16]


def fill_day(con, day, rows, bet_ids):
    """Fills in the day's picks that have no price from the day's log rows. Returns (filled, still without)."""
    checks = sorted({r["check_at"] for r in rows})
    by_runner = {}
    for r in rows:
        if r["kind"] == "price" and r["race_id"]:
            by_runner.setdefault((r["race_id"], int(r["trap"]), db.norm(r["dog"])), []).append(r)
    for v in by_runner.values():
        v.sort(key=lambda r: r["check_at"])
    picks = con.execute("""SELECT p.race_id, p.trap, p.name, p.created, r.race_dt FROM picks p
                           JOIN races r ON r.race_id = p.race_id
                           LEFT JOIN bet365_prices b ON b.race_id = p.race_id AND b.trap = p.trap
                           WHERE p.source = 'model' AND p.mode = 'live' AND substr(r.race_dt,1,10) = ?
                             AND b.race_id IS NULL""", (day,)).fetchall()
    filled = missing = 0
    for p in picks:
        if p["race_id"] in bet_ids:
            continue
        found = first_price(by_runner.get((p["race_id"], int(p["trap"]), db.norm(p["name"])), []), checks,
                            p["created"] or "", p["race_dt"] or "")
        if not found:
            missing += 1
            continue
        price, frac, seen = found
        con.execute("""INSERT OR IGNORE INTO bet365_prices(race_id, trap, price, frac, seen_at, price_ts)
                       VALUES(?,?,?,?,?,'')""", (p["race_id"], int(p["trap"]), price, frac, seen))
        filled += 1
    return filled, missing


def run(con, store, today=None):
    """Each finished day since live tracking began that hasn't been done, once its log file is written."""
    today = today or date.today().isoformat()
    row = con.execute("SELECT value FROM meta WHERE key = ?", (DONE_KEY,)).fetchone()
    day = (date.fromisoformat(row[0]) + timedelta(days=1)).isoformat() if row else db.LIVE_START
    bet_ids = None
    with tempfile.TemporaryDirectory() as tmp:
        while day < today:
            if store.get(bet365_log.TABLE, {"select": "day", "day": "eq." + day, "limit": 1}):
                print("Pick prices: %s's bet365 log isn't written yet." % day)
                return
            path = os.path.join(tmp, day + ".csv.gz")
            if store.download(bet365_log.BUCKET, bet365_log.file_name(day), path):
                with open(path, "rb") as f:
                    rows = bet365_log.from_gz(f.read())
                if bet_ids is None:
                    bet_ids = {b["race_id"] for b in bets.rows(con)}
                filled, missing = fill_day(con, day, rows, bet_ids)
                print("Pick prices: %s: %d pick%s given a first bet365 price from the log, %d with none in it."
                      % (day, filled, "" if filled == 1 else "s", missing))
            else:
                print("Pick prices: %s: no bet365 log." % day)
            con.execute("INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)", (DONE_KEY, day))
            con.commit()
            day = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
