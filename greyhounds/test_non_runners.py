"""Tests for non-runners: a bet or pick on a dog that didn't run is void (0 units, the stake back), even when a
reserve ran from its trap (db.didnt_run, bets.py, export_dashboard.py, gbgb.who_ran and settle_live, and the
Telegram posts). Uses a throwaway database, fake GBGB answers and a fake Supabase and Telegram, so it needs no keys
and sends nothing.

    python3 -B greyhounds/test_non_runners.py
"""
import json
import os
import sys
import tempfile
from datetime import datetime

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
TMP = tempfile.mkdtemp()
os.environ["GREYHOUNDS_DB"] = os.path.join(TMP, "test.db")  # never the real database
os.environ["TELEGRAM_BOT_TOKEN"] = "fake"                    # send() is replaced below: nothing is posted
os.environ["TELEGRAM_CHAT_ID"] = "fake"
import bets  # noqa: E402
import db  # noqa: E402
import export_dashboard  # noqa: E402
import gbgb  # noqa: E402
import settle  # noqa: E402
import telegram_posts  # noqa: E402

failures = 0


def check(what, ok, detail=""):
    global failures
    print("%s %s%s" % ("ok  " if ok else "FAIL", what, "" if ok else " %r" % (detail,)))
    failures += 0 if ok else 1


DAY = "2026-12-11"
OTHERS = [[2, "B Dog"], [3, "C Dog"], [4, "D Dog"], [5, "E Dog"], [6, "F Dog"]]

# ---------------------------------------------------------------- names
check("names: Betfair's (res) is the same dog", db.dog_key("False Tears (res)") == db.dog_key("False Tears"))
check("names: bet365's Trap 4 (...) is the dog inside", db.dog_key("Trap 4 (Swift Cami)") == db.dog_key("Swift Cami"))
check("names: bet365's bare Trap 4 is no name", db.dog_key("Trap 4") == "")
check("names: case and punctuation don't count", db.dog_key("Swaby's Romily") == db.dog_key("SWABYS ROMILY"))

# ---------------------------------------------------------------- GBGB's who ran
ran = gbgb.who_ran([
    {"trapNumber": "1", "dogId": None, "dogName": None},                                   # empty trap
    {"trapNumber": "2", "dogId": 5, "dogName": "Ran Dog", "resultPosition": 1, "SP": "2/1", "resultRunTime": 28.1},
    {"trapNumber": "3", "dogId": 6, "dogName": "Non Runner", "resultPosition": None, "SP": None, "resultRunTime": None},
    {"trapNumber": "4", "dogId": 7, "dogName": "Fell Dog", "resultPosition": None, "SP": "5/1", "resultRunTime": None},
])
check("who ran: an empty trap isn't listed, a non-runner is listed but didn't run, a faller with an SP ran",
      ran == {"listed": 3, "ran": [[2, "Ran Dog"], [4, "Fell Dog"]], "no_sp": 0}, ran)
ran = gbgb.who_ran([{"trapNumber": "1", "dogId": 1, "dogName": "A", "resultPosition": 1, "SP": "2/1"},
                    {"trapNumber": "2", "dogId": 2, "dogName": "B", "resultPosition": 2, "SP": None, "resultRunTime": 28.4}])
check("who ran: a dog that ran with no SP typed in yet is counted (no_sp)", ran["no_sp"] == 1 and len(ran["ran"]) == 2, ran)

# ---------------------------------------------------------------- a throwaway database
con = db.connect()


def race(race_id, hhmm, day=DAY):
    con.execute("INSERT INTO races(race_id, race_dt, track_id, track, distance, grade) VALUES(?,?,?,?,?,?)",
                (race_id, "%s %s" % (day, hhmm), "1", "Romford", 400, "A3"))


def bet(race_id, hhmm, b365=None, day=DAY):
    """A 1-unit bet (45%) on 'Dog <race_id>' in trap 1."""
    race(race_id, hhmm, day)
    con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""", (race_id, "model", "live", 1, "Dog " + race_id, 0.45, 0.1, "v4",
                                                   day + " 07:45", 1.0))
    if b365:
        con.execute("INSERT INTO bet365_prices(race_id, trap, price, frac, seen_at, price_ts) VALUES(?,1,?,?,?,'')",
                    (race_id, b365[0], b365[1], day + " 09:01"))


def official(race_id, winner_trap, winner_name, ran, listed=6, sp="2/1"):
    con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners, source, ran)
                   VALUES(?,?,?,?,1,'gbgb',?)""",
                (race_id, winner_trap, winner_name, sp, json.dumps({"listed": listed, "ran": ran})))


def betfair(race_id, winner_trap, winner_name):
    con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners, source)
                   VALUES(?,?,?,'BSP 4.0',1,'betfair')""", (race_id, winner_trap, winner_name))


def b365(race_id, trap, pos, name, frac="", sp=None):
    con.execute("INSERT INTO bet365_results(race_id, trap, pos, name, sp_frac, sp, fav) VALUES(?,?,?,?,?,?,0)",
                (race_id, trap, pos, name, frac, sp))


cases = {}
# official (GBGB, the morning after)
bet("n1", "18:00", b365=(3.0, "2/1")); official("n1", 1, "Reserve Dog", [[1, "Reserve Dog"]] + OTHERS)
cases["n1"] = ("official: a reserve ran from our trap and won: void, not a win", "void", 0.0, 0.0)
bet("n2", "18:10", b365=(3.0, "2/1")); official("n2", 2, "B Dog", OTHERS)
cases["n2"] = ("official: our dog listed with no result, its trap empty: void, not a loss", "void", 0.0, 0.0)
bet("n3", "18:20", b365=(3.0, "2/1")); official("n3", 2, "B Dog", OTHERS[:3])
cases["n3"] = ("official: 3 of 6 ran, ours listed with no position or SP (Star Pelaw 19:51, 12 Dec): void, not a loss",
               "void", 0.0, 0.0)
bet("n4", "18:30", b365=(3.0, "2/1")); official("n4", 2, "B Dog", [[1, "Dog n4"]] + OTHERS)
cases["n4"] = ("official: our dog ran and lost: lost", "lost", -1, -1)
bet("nb", "18:40", b365=(3.0, "2/1")); official("nb", 2, "B Dog", [[1, "Dog nb"]] + OTHERS); b365("nb", 1, None, "Someone Else")
cases["nb"] = ("official: GBGB says our dog ran, whatever bet365 had: lost", "lost", -1, -1)
bet("nc", "18:50", b365=(3.0, "2/1")); official("nc", 2, "B Dog", OTHERS[:4], listed=5)
cases["nc"] = ("official: 4 of 5 listed ran, ours not: void", "void", 0.0, 0.0)
bet("nd", "19:00", b365=(3.0, "2/1")); official("nd", 2, "B Dog", OTHERS[:4], listed=6)
cases["nd"] = ("official: 2 listed with no result, ours one of them: void", "void", 0.0, 0.0)
# on the day (bet365's result, else Betfair's)
bet("n5", "19:10", b365=(3.0, "2/1")); b365("n5", 1, 1, "Reserve Dog", "2/1", 3.0); b365("n5", 2, 2, "B Dog", "3/1", 4.0)
cases["n5"] = ("bet365: a reserve won from our trap: void, not a win", "void", 0.0, 0.0)
bet("n6", "19:20", b365=(2.2, "6/5")); b365("n6", 1, 1, "DOG N6", "6/4", 2.5)
cases["n6"] = ("bet365: our dog won (name in another case): won at 6/4", "won", 1.5, 1.5)
bet("n7", "19:30", b365=(3.0, "2/1")); betfair("n7", 1, "Other Dog (res)")
cases["n7"] = ("Betfair: a reserve won from our trap: void", "void", 0.0, 0.0)
bet("n8", "19:40", b365=(3.0, "2/1")); betfair("n8", 1, "Dog n8 (res)")
cases["n8"] = ("Betfair: our dog was the reserve, and won: won at bet365, and at its price for the SP total until the SP is in",
               "won", 2.0, 2.0)
bet("ne", "20:10"); betfair("ne", 1, "Dog ne")
cases["ne"] = ("Betfair: a winner with no bet365 price and no SP yet: no figure at either price until the SP is in", "won", None, None)
bet("n9", "19:50", b365=(3.0, "2/1")); b365("n9", 1, 1, "Trap 1", "2/1", 3.0)
cases["n9"] = ("bet365: a placing with no name isn't another dog: won", "won", 2.0, 2.0)
bet("na", "20:00", b365=(3.0, "2/1")); b365("na", 2, 1, "B Dog", "2/1", 3.0); b365("na", 3, 2, "C Dog", "3/1", 4.0)
cases["na"] = ("bet365: our trap left empty can't be seen on the day: lost until GBGB's result", "lost", -1, -1)

got = {b["race_id"]: b for b in bets.rows(con)}
for rid, (what, status, at_b365, at_sp) in cases.items():
    b = got[rid]
    check("bets: " + what, (b["status"], b["pl_b365"], b["pl_bookie"]) == (status, at_b365, at_sp),
          (b["status"], b["pl_b365"], b["pl_bookie"]))
check("bets: a void bet has no SP of its own (not the reserve's)",
      got["n1"]["bookie_sp"] is None and got["n5"]["bookie_sp"] is None and got["n1"]["bookie_sp_text"] == "",
      (got["n1"]["bookie_sp"], got["n5"]["bookie_sp"]))

# every pick on the All races tab, the same way
out = {x["race_id"]: x for x in export_dashboard.rows(con)}
v, lost = out["n1"], out["n4"]
check("picks: a non-runner is void, with no result or units",
      (v["status"], v["model_won"], v["model_pl"], v["model_units"]) == ("void", None, None, None),
      (v["status"], v["model_won"], v["model_pl"], v["model_units"]))
check("picks: a dog that ran and lost is unchanged",
      (lost["status"], lost["model_won"], lost["model_units"]) == ("settled", 0, -1.0),
      (lost["status"], lost["model_won"], lost["model_units"]))
check("picks: a reserve's win on the day isn't ours", out["n5"]["status"] == "void" and out["n5"]["model_units"] is None,
      (out["n5"]["status"], out["n5"]["model_units"]))
check("picks: our own win on the day counts", out["n6"]["status"] == "settled" and out["n6"]["model_units"] == 1.5,
      (out["n6"]["status"], out["n6"]["model_units"]))

# ---------------------------------------------------------------- GBGB: who ran is saved with the result
race("s1", "21:00"); race("s2", "21:15"); race("s3", "21:30")
con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners, source)
               VALUES('s1', 2, 'Ran Dog', '2/1', 1, 'gbgb')""")   # settled before who ran was saved


def gb_race(race_id, hhmm, traps):
    return {"raceId": race_id, "raceDate": "11/12/2026", "raceTime": hhmm + ":00", "raceDistance": "400",
            "raceClass": "A3", "raceGoing": "N", "traps": traps}


def gb_dog(trap, dog_id, name, pos, sp):
    return {"trapNumber": str(trap), "dogId": dog_id, "dogName": name, "resultPosition": pos, "SP": sp,
            "resultRunTime": 24.5 if pos else None}


fake = [{"trackName": "Romford", "races": [
    gb_race(1, "21:00", [gb_dog(1, 11, "Gone Dog", None, None), gb_dog(2, 12, "Ran Dog", 1, "2/1"),
                         gb_dog(3, 13, "Third Dog", 2, "3/1"), gb_dog(4, 14, "Fourth Dog", 3, "4/1"),
                         gb_dog(5, 15, "Fifth Dog", 4, "5/1"), gb_dog(6, 16, "Sixth Dog", 5, "6/1")]),
    gb_race(2, "21:15", [gb_dog(t, 20 + t, "Dog %d" % t, t, "%d/1" % t) for t in range(1, 7)]),
    gb_race(3, "21:30", [gb_dog(1, 31, "DH One", 1, "2/1"), gb_dog(2, 32, "DH Two", 1, "5/2")]
            + [gb_dog(t, 30 + t, "Dog 3%d" % t, t, "%d/1" % t) for t in range(3, 7)]),
]}]
gbgb.meetings_on = lambda day: [(1, "Romford")]
gbgb._get = lambda path, params, cache_ok: fake
gbgb.settle_live(con, DAY)
s1 = con.execute("SELECT * FROM outcomes WHERE race_id='s1'").fetchone()
s2 = con.execute("SELECT * FROM outcomes WHERE race_id='s2'").fetchone()
check("GBGB: a race settled before gets who ran, and nothing else changes",
      s1["source"] == "gbgb" and s1["winner_name"] == "Ran Dog" and json.loads(s1["ran"])["listed"] == 6
      and len(json.loads(s1["ran"])["ran"]) == 5, dict(s1))
check("GBGB: a new official result has who ran", s2["source"] == "gbgb" and len(json.loads(s2["ran"])["ran"]) == 6, dict(s2))
check("GBGB: the dog listed with no result didn't run", db.didnt_run(con, "s1", 1, "Gone Dog") is True)
check("GBGB: the winner ran", db.didnt_run(con, "s1", 2, "Ran Dog") is False)
check("GBGB: a full fetch marks the day as held", gbgb.have_day(con, DAY))

# GBGB posts a result before every SP is typed in: the official result is updated when it is, losers' SPs too
race("s4", "21:45")
partial = gb_race(4, "21:45", [gb_dog(1, 41, "Early Winner", 1, None)]
                  + [gb_dog(t, 40 + t, "Dog 4%d" % t, t, None) for t in range(2, 7)])
partial["traps"][1]["SP"] = "3/1"   # one SP in, so it isn't taken for a trial
fake[0]["races"].append(partial)
gbgb.settle_live(con, DAY)
s4 = con.execute("SELECT * FROM outcomes WHERE race_id='s4'").fetchone()
check("GBGB: a result with SPs still to come is official, and says how many (no_sp)",
      s4["source"] == "gbgb" and s4["winner_sp"] == "" and json.loads(s4["ran"])["no_sp"] == 5, dict(s4))
fake[0]["races"][-1] = gb_race(4, "21:45", [gb_dog(1, 41, "Early Winner", 1, "7/4")]
                               + [gb_dog(t, 40 + t, "Dog 4%d" % t, t, "%d/1" % t) for t in range(2, 7)])
asked_paths = []
real_get = gbgb._get
gbgb._get = lambda path, params, cache_ok: asked_paths.append(path) or fake
gbgb.settle_live(con, DAY, tracks={"hove"})
check("GBGB: tracks leaves out the other meetings", asked_paths == [] and
      con.execute("SELECT winner_sp FROM outcomes WHERE race_id='s4'").fetchone()[0] == "")
gbgb.settle_live(con, DAY, tracks={"romford"})
s4 = con.execute("SELECT * FROM outcomes WHERE race_id='s4'").fetchone()
check("GBGB: asked again, the official result gets the SPs typed in since",
      asked_paths == ["/results/meeting/1"] and s4["winner_sp"] == "7/4" and json.loads(s4["ran"])["no_sp"] == 0, dict(s4))
check("GBGB: ...and GBGB's copy of the race has the losers' SPs",
      con.execute("SELECT sp FROM runs WHERE race_id='g4' AND trap=3").fetchone()[0] == "3/1")
gbgb._get = real_get

# ---------------------------------------------------------------- GBGB's copy of our race: a loser's SP, a dead heat
# Our live races have no results of their own in runs (the job settles from GBGB alone): GBGB's copy ('g' + its id)
# has every dog's SP. Saturday 12 Dec's losers showed no SP because only our race's own rows were looked at.


def pick(race_id, trap, name, created=DAY + " 07:45"):
    con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""", (race_id, "model", "live", trap, name, 0.45, 0.1, "v4", created, 1.0))


check("GBGB: our race is matched to its copy", db.gbgb_race(con, "s2") == "g2" and db.gbgb_race(con, "s3") == "g3"
      and db.gbgb_race(con, "n1") is None, (db.gbgb_race(con, "s2"), db.gbgb_race(con, "s3")))
pick("s2", 3, "Dog 3"); pick("s3", 2, "DH Two")
got = {b["race_id"]: b for b in bets.rows(con)}
l, dh = got["s2"], got["s3"]
check("bets: a loser's official SP comes from GBGB's copy of the race",
      (l["status"], l["bookie_sp"], l["bookie_sp_text"], l["pl_bookie"]) == ("lost", 4.0, "3/1", -1), dict(l))
check("bets: a dead heat's second winner is found in GBGB's copy: half the stake at 5/2, half lost",
      (dh["status"], dh["bookie_sp"], dh["pl_bookie"]) == ("won", 3.5, 0.75), dict(dh))

# which days are asked about again, and for which meetings
asked = []
gbgb.settle_live = lambda con_, day, tracks=None: asked.append((day, tracks)) or 0
race("t1", "12:00", day="2026-12-10")
con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
               VALUES('t1','model','live',1,'Dog t1',0.3,0.1,'v4','2026-12-10 07:45',1.0)""")
con.execute("INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners, source) VALUES('t1',1,'Dog t1','2/1',1,'gbgb')")
settle.settle_gbgb_past(con, throttle=False)
check("GBGB: a settled day without who ran is asked about again, every meeting (not held yet)",
      ("2026-12-10", None) in asked, asked)
check("GBGB: a day held in full is asked about again for its picks' tracks only", (DAY, {"romford"}) in asked, asked)


def t1_ran(winner_sp="2/1", **extra):
    con.execute("UPDATE outcomes SET winner_sp=?, ran=? WHERE race_id='t1'",
                (winner_sp, json.dumps(dict({"listed": 6, "ran": [[1, "Dog t1"]] + OTHERS}, **extra))))
    return "2026-12-10" in settle.gbgb_wanted(con)


check("GBGB: who ran from before no_sp was saved: asked again", t1_ran() is True)
check("GBGB: SPs still to come: asked again", t1_ran(no_sp=2) is True)
check("GBGB: the winner's SP still to come: asked again", t1_ran(winner_sp="", no_sp=0) is True)
check("GBGB: complete: not asked again", t1_ran(no_sp=0) is False)

# a pick GBGB shows as a non-runner is checked again through the day after the race, then left
from datetime import date, timedelta  # noqa: E402
for rid, ago in (("y1", 1), ("y2", 2)):
    d = (date.today() - timedelta(days=ago)).isoformat()
    con.execute("INSERT INTO races(race_id, race_dt, track_id, track, distance, grade) VALUES(?,?,?,?,?,?)",
                (rid, d + " 13:00", "2", "Hove", 500, "A2"))
    con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,'model','live',1,?,0.45,0.1,'v4',?,1.0)""", (rid, "Dog " + rid, d + " 07:45"))
    official(rid, 2, "B Dog", OTHERS)
    con.execute("UPDATE outcomes SET ran=? WHERE race_id=?", (json.dumps({"listed": 6, "ran": OTHERS, "no_sp": 0}), rid))
want = settle.gbgb_wanted(con)
y1, y2 = [(date.today() - timedelta(days=n)).isoformat() for n in (1, 2)]
check("GBGB: a non-runner the day after the race: asked again", "hove" in want.get(y1, set()), want.get(y1))
check("GBGB: a non-runner after that: left as it is", "hove" not in want.get(y2, set()), want.get(y2))

# ---------------------------------------------------------------- Telegram
b_void, b_lost = got["n1"], got["n4"]
text = telegram_posts.result_text(b_void)
check("Telegram: a void bet's post", "<b>Void</b>" in text and "Non-runner: stake back" in text and "unit" not in text, text)
fix = telegram_posts.result_text(b_void, was="lost")
check("Telegram: a loss that was a non-runner gets a correction",
      "the official result is void (a non-runner), not a loss." in fix, fix)
fix = telegram_posts.result_text(b_lost, was="void")
check("Telegram: a void that GBGB says ran gets a correction", "the official result is a loss, not void (a non-runner)." in fix, fix)
check("Telegram: a void bet is settled, at 0 units", telegram_posts.settled(b_void) and telegram_posts.units(b_void) == 0.0)
tally = telegram_posts.tally([b_void, b_lost])
check("Telegram: a void bet isn't staked or returned",
      tally == "1 unit staked - 0.00 units returned - <b>−1.00 unit</b>", tally)


class FakeStore:
    def __init__(self, posts):
        self.rows = {p["key"]: dict(p) for p in posts}

    def get_all(self, table, params, order):
        return list(self.rows.values())

    def upsert(self, table, rows, on):
        for r in rows:
            self.rows[r["key"]] = dict(r)

    def delete(self, table, **kw):
        self.rows.pop(kw["key"][3:], None)


sent = []
telegram_posts.send = sent.append
telegram_posts.GAP_S = 0
posted = lambda key, status=None: {"key": key, "day": DAY, "race_ids": ["n1", "n4"] if key.startswith("bets:") else [key[7:]],
                                   "status": status, "units": None, "sent": True}
store = FakeStore([posted("bets:" + DAY), posted("result:n1", "lost"), posted("result:n4", "lost")])
telegram_posts.run(con, store, now=datetime(2026, 12, 12, 7, 0))
fixes = [t for t in sent if "Correction" in t]
summary = [t for t in sent if t.startswith("🐕 <b>Greyhound results for")]
check("Telegram run: the loss posted for a non-runner is corrected, once",
      len(fixes) == 1 and "Dog n1" in fixes[0] and "fix:n1:void" in store.rows, fixes)
check("Telegram run: the day's results show it as void, not staked",
      len(summary) == 1 and "void (non-runner)" in summary[0] and "1 unit staked" in summary[0], summary)
sent.clear()
telegram_posts.run(con, store, now=datetime(2026, 12, 12, 7, 15))
check("Telegram run: nothing is posted twice", not any("Correction" in t or t.startswith("🐕 <b>Greyhound results for") for t in sent), sent)

con.close()
if failures:
    print("%d failed" % failures)
    sys.exit(1)
print("all passed")
