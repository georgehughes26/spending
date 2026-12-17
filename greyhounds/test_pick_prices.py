"""Tests for every pick's first bet365 price and units: pick_prices.py (filling picks in from the bet365 log) and
export_dashboard.py's model_units. Uses a throwaway database and a fake Supabase, so it needs no keys.

    python3 -B greyhounds/test_pick_prices.py
"""
import os
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
TMP = tempfile.mkdtemp()
os.environ["GREYHOUNDS_DB"] = os.path.join(TMP, "test.db")  # never the real database
import bet365_log  # noqa: E402
import db  # noqa: E402
import export_dashboard  # noqa: E402
import pick_prices  # noqa: E402

failures = 0


def check(what, ok, detail=""):
    global failures
    print("%s %s%s" % ("ok  " if ok else "FAIL", what, "" if ok else " %r" % (detail,)))
    failures += 0 if ok else 1


DAY = "2026-12-11"


def tick(check_at, race_id, trap, dog, frac, odds, status="open", scratched="0", kind="price"):
    return {"check_at": "%s %s" % (DAY, check_at), "kind": kind, "mv_race_id": "m-" + race_id, "race_id": race_id,
            "course": "Romford", "jump": "", "race_no": "1", "race_status": status, "trap": str(trap), "dog": dog,
            "win_frac": frac, "win_odds": str(odds) if odds else "", "price_ts": "", "scratched": scratched,
            "suspended": "0", "fav": "0", "pos": "", "sp_frac": "", "sp_odds": ""}


# ---------------------------------------------------------------- the price taken
fp = pick_prices.first_price
checks = ["%s %s:01:05" % (DAY, h) for h in ("09", "10", "11", "12", "13", "14")]
rows = [tick("09:01:05", "r1", 3, "Swift Dog", "3/1", 4), tick("11:01:05", "r1", 3, "Swift Dog", "5/2", 3.5)]
check("price: a morning pick takes the first price of the day",
      fp(rows, checks, DAY + " 07:45", DAY + " 15:00") == (4.0, "3/1", DAY + " 09:01"), fp(rows, checks, DAY + " 07:45", DAY + " 15:00"))
check("price: a pick made later takes the price on the board at the next check",
      fp(rows, checks, DAY + " 11:30", DAY + " 15:00") == (3.5, "5/2", DAY + " 12:01"), fp(rows, checks, DAY + " 11:30", DAY + " 15:00"))
late = [tick("12:01:05", "r1", 3, "Swift Dog", "2/1", 3)]
check("price: no price yet at the first check, so the first one after",
      fp(late, checks, DAY + " 07:45", DAY + " 15:00") == (3.0, "2/1", DAY + " 12:01"), fp(late, checks, DAY + " 07:45", DAY + " 15:00"))
check("price: none if the race starts first", fp(late, checks, DAY + " 07:45", DAY + " 11:30") is None)
scr = [tick("09:01:05", "r1", 3, "Swift Dog", None, None, scratched="1"), tick("10:01:05", "r1", 3, "Swift Dog", "7/2", 4.5)]
check("price: a scratched row isn't a price", fp(scr, checks, DAY + " 07:45", DAY + " 15:00")[0] == 4.5)
off = [tick("09:01:05", "r1", 3, "Swift Dog", "3/1", 4, status="off")]
check("price: a race that's off isn't priced", fp(off, checks, DAY + " 07:45", DAY + " 15:00") is None)
evening = ["%s %s:01:05" % (DAY, h) for h in ("19", "20")]
check("price: none when the log only began after the Edge Function would have looked (10 Dec)",
      fp([tick("19:01:05", "r1", 3, "Swift Dog", "3/1", 4)], evening, DAY + " 07:45", DAY + " 20:30") is None)
check("price: a pick made after the log began still gets one",
      fp([tick("19:01:05", "r1", 3, "Swift Dog", "3/1", 4)], evening, DAY + " 18:50", DAY + " 20:30") == (4.0, "3/1", DAY + " 19:01"))

# ---------------------------------------------------------------- a throwaway database
con = db.connect()


def race(race_id, hhmm, day=DAY):
    con.execute("INSERT INTO races(race_id, race_dt, track_id, track, distance, grade) VALUES(?,?,?,?,?,?)",
                (race_id, "%s %s" % (day, hhmm), "1", "Romford", 400, "A3"))


def pick(race_id, trap, name, score, created=DAY + " 07:45", coverage=1.0):
    con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""", (race_id, "model", "live", trap, name, score, 0.1, "v4", created, coverage))


def outcome(race_id, trap, name, sp, source="gbgb", n=1):
    con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners, source)
                   VALUES(?,?,?,?,?,?)""", (race_id, trap, name, sp, n, source))


def price(race_id, trap, dec, frac):
    con.execute("INSERT INTO bet365_prices(race_id, trap, price, frac, seen_at, price_ts) VALUES(?,?,?,?,?,'')",
                (race_id, trap, dec, frac, DAY + " 09:01"))


# ---------------------------------------------------------------- filling picks in from the log
race("a", "14:00"); pick("a", 3, "Swift Dog", 0.30)            # a pick, not a bet
race("b", "15:00"); pick("b", 2, "Bet Dog", 0.45)              # a bet (45%): left alone
race("c", "16:00"); pick("c", 4, "Has Price", 0.30); price("c", 4, 6.0, "5/1")  # already priced
race("d", "17:00"); pick("d", 5, "Reserve", 0.30)              # another dog in its trap on the board
log = [tick("09:01:05", "a", 3, "Swift Dog", "3/1", 4), tick("09:01:05", "b", 2, "Bet Dog", "2/1", 3),
       tick("09:01:05", "c", 4, "Has Price", "9/1", 10), tick("09:01:05", "d", 5, "Someone Else", "4/1", 5)]
filled, missing = pick_prices.fill_day(con, DAY, log, {"b"})
got = dict(((r[0], r[1]), r[2]) for r in con.execute("SELECT race_id, trap, price FROM bet365_prices"))
check("fill: a pick with no price gets the log's", got.get(("a", 3)) == 4.0, got)
check("fill: a bet is left alone", ("b", 2) not in got, got)
check("fill: a price already held isn't changed", got.get(("c", 4)) == 6.0, got)
check("fill: another dog in the pick's trap isn't its price", ("d", 5) not in got, got)
check("fill: the counts", (filled, missing) == (1, 1), (filled, missing))


class FakeStore:
    def __init__(self, table_days=(), files=None):
        self.table_days, self.files, self.asked = set(table_days), dict(files or {}), []

    def get(self, table, params):
        return [{"day": params["day"][3:]}] if params["day"][3:] in self.table_days else []

    def download(self, bucket, name, path):
        self.asked.append(name)
        if name not in self.files:
            return False
        with open(path, "wb") as f:
            f.write(self.files[name])
        return True


con.execute("DELETE FROM bet365_prices WHERE race_id = 'a'")
store = FakeStore(table_days={DAY}, files={"bet365/%s.csv.gz" % DAY: bet365_log.to_gz(log)})
pick_prices.run(con, store, today="2026-12-12")
done = lambda: (con.execute("SELECT value FROM meta WHERE key = ?", (pick_prices.DONE_KEY,)).fetchone() or [None])[0]
check("run: 10 Dec (no file) is done, 11 Dec waits while its log is still in the table",
      done() == "2026-12-10" and ("a", 3) not in dict(((r[0], r[1]), 1) for r in con.execute("SELECT race_id, trap FROM bet365_prices")), done())
store.table_days = set()
pick_prices.run(con, store, today="2026-12-12")
check("run: once the file's written, the day is filled in and marked done",
      done() == DAY and con.execute("SELECT price FROM bet365_prices WHERE race_id='a'").fetchone()[0] == 4.0, done())
store.asked = []
pick_prices.run(con, store, today="2026-12-12")
check("run: a day done isn't looked at again", store.asked == [], store.asked)

# ---------------------------------------------------------------- each pick's units, as the bets are paid
con.execute("DELETE FROM races"); con.execute("DELETE FROM picks"); con.execute("DELETE FROM bet365_prices")
cases = {}


def case(race_id, hhmm, what, b365=None, sp=None, source="gbgb", won=True, created=DAY + " 07:45", n=1, coverage=1.0):
    race(race_id, hhmm)
    pick(race_id, 1, "Dog " + race_id, 0.30, created=created, coverage=coverage)
    if b365:
        price(race_id, 1, *b365)
    if sp is not False:
        outcome(race_id, 1 if won else 2, "Dog " + race_id if won else "Other", sp or "", source, n)
    cases[race_id] = what


case("u1", "10:00", "won: SP bigger than bet365, paid at SP (+2.50)", b365=(3.0, "2/1"), sp="5/2")
case("u2", "10:10", "won: bet365 bigger than SP, paid at bet365 (+3.00)", b365=(4.0, "3/1"), sp="5/2")
case("u3", "10:20", "won on Betfair's same-day result: paid at bet365, never Betfair's SP (+3.00)", b365=(4.0, "3/1"), sp="BSP 6.2", source="betfair")
case("u4", "10:30", "won with no bet365 price: left out, never paid at the SP", sp="2/1")
case("u5", "10:40", "won with no bet365 price and no real SP yet: not known", sp="BSP 6.2", source="betfair")
case("u6", "10:50", "lost (−1)", b365=(4.0, "3/1"), sp="2/1", won=False)
case("u7", "11:00", "to run: not known, but its price shows", b365=(4.0, "3/1"), sp=False)
case("u8", "11:10", "picked after the off (not counted): no units", b365=(4.0, "3/1"), sp="2/1", created=DAY + " 11:20")
case("u9", "11:20", "dead heat: half the stake at the bigger price (+0.50)", b365=(3.0, "2/1"), sp="2/1", n=2)
case("ua", "11:30", "skipped (little form): no units", b365=(4.0, "3/1"), sp="2/1", coverage=0.1)
case("uc", "11:50", "lost with no bet365 price: left out too, not -1", sp="2/1", won=False)
# bet365's same-day result: the winner's SP from its placing
race("ub", "11:40"); pick("ub", 1, "Dog ub", 0.30); price("ub", 1, 2.2, "6/5"); cases["ub"] = "won on bet365's same-day result: its SP 6/4 beats 6/5 (+1.50)"
con.execute("INSERT INTO bet365_results(race_id, trap, pos, name, sp_frac, sp, fav) VALUES('ub', 1, 1, 'Dog ub', '6/4', 2.5, 0)")
want = {"u1": 2.5, "u2": 3.0, "u3": 3.0, "u4": None, "u5": None, "u6": -1.0, "u7": None, "u8": None, "u9": 0.5, "ua": None, "ub": 1.5, "uc": None}
out = {x["race_id"]: x for x in export_dashboard.rows(con)}
for rid, what in cases.items():
    got = out[rid]["model_units"]
    check("units: " + what, got == want[rid], got)
check("units: the pick's first price goes with it, to run or not",
      out["u7"]["model_b365"] == 4.0 and out["u7"]["model_b365_frac"] == "3/1" and out["u4"]["model_b365"] is None,
      (out["u7"]["model_b365"], out["u7"]["model_b365_frac"], out["u4"]["model_b365"]))
check("units: £1 at SP is unchanged (the 2026 test's figures)", out["u1"]["model_pl"] == 2.5 and out["u6"]["model_pl"] == -1.0,
      (out["u1"]["model_pl"], out["u6"]["model_pl"]))

con.close()
if failures:
    print("%d failed" % failures)
    sys.exit(1)
print("all passed")
