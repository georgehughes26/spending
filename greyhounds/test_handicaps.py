"""Tests for leaving handicap races out (graded HC or HP, or flagged by GBGB): no handicap race may reach scoring
(the morning picks, the replays, the v1 re-picks) or the page (bets, All races), and the Telegram posts already
sent about one are edited once. Uses a throwaway database, a fake model, a fake Supabase and a fake Telegram, so
it needs no keys and sends nothing.

There's no training here to test: model_v4.json was trained on the Mac, and its walk-forward set (replay_v4.csv)
has no handicap races (checked on 15 Dec 2026 against the research copy's GBGB data: none of 41,676 races).

    python3 -B greyhounds/test_handicaps.py
"""
import json
import os
import sys
import tempfile
from datetime import date, datetime, timedelta

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
TMP = tempfile.mkdtemp()
os.environ["GREYHOUNDS_DB"] = os.path.join(TMP, "test.db")  # never the real database
os.environ["TELEGRAM_BOT_TOKEN"] = "fake"                    # api() is replaced below: nothing is sent
os.environ["TELEGRAM_CHAT_ID"] = "chan"
import bets  # noqa: E402
import db  # noqa: E402
import export_dashboard  # noqa: E402
import model  # noqa: E402
import morning  # noqa: E402
import replay  # noqa: E402
import settle  # noqa: E402
import telegram_posts  # noqa: E402

failures = 0


def check(what, ok, detail=""):
    global failures
    print("%s %s%s" % ("ok  " if ok else "FAIL", what, "" if ok else " %r" % (detail,)))
    failures += 0 if ok else 1


# ---------------------------------------------------------------- the rule
check("rule: HC and HP are handicaps, whatever the case or spaces",
      db.is_handicap("HC") and db.is_handicap(" hp ") and db.is_handicap("Hp"))
check("rule: GBGB's flag is a handicap whatever the grade", db.is_handicap("A5", 1) and db.is_handicap(None, True))
check("rule: other grades aren't", not any(db.is_handicap(g) for g in ("A5", "OR", "OR3", "H1", "S2", "IV", "", None)))

# ---------------------------------------------------------------- scoring: the model never sees a handicap race
scored = []


def fake_pick(race, runners, race_dt, stats):
    """Stands in for the model. Fails the test outright if a handicap race reaches it."""
    if db.is_handicap(race.get("grade")):
        raise AssertionError("a handicap race reached scoring: grade %r" % race.get("grade"))
    scored.append(race.get("grade"))
    ranked = [{"trap": r["trap"], "name": r["name"], "total": 0.5 - 0.1 * i, "t": 1.0} for i, r in enumerate(runners)]
    return ranked, "v4"


model.pick = fake_pick
con = db.connect()
DAY = "2026-12-11"


def runners(n=6):
    return [{"trap": t, "dog_id": None, "name": "Dog %d" % t} for t in range(1, n + 1)]


def card(rid, hhmm, grade):
    return {"rid": rid, "race_dt": "%s %s" % (DAY, hhmm), "track": "Romford", "grade": grade, "distance": 400,
            "rp_pick": None, "runners": runners()}


# the morning picks: one race of each kind
picked, _ = morning.score_and_save(con, DAY, [card("m1", "13:00", "HC"), card("m2", "13:15", "A5"),
                                              card("m3", "13:30", "HP"), card("m4", "13:45", "hp")])
saved = {r[0] for r in con.execute("SELECT race_id FROM picks WHERE source='model' AND mode='live'")}
check("morning: only the race that isn't a handicap is scored and picked", picked == 1 and saved == {"m2"}, saved)
check("morning: a handicap race isn't even saved to the races the job reads",
      not con.execute("SELECT 1 FROM races WHERE race_id IN ('m1','m3','m4')").fetchone())

# the picks job: Betfair's handicap markets never come up as races to pick
seen = []
morning.betfair.races_for = lambda day: [
    {"market_id": "1.1", "track": "Romford", "race_dt": "2099-01-01 13:00", "grade": "HC", "distance": 400, "runners": []},
    {"market_id": "1.2", "track": "Romford", "race_dt": "2099-01-01 13:15", "grade": "A5", "distance": 400, "runners": []}]
morning.races_from_betfair = lambda con_, day, bf: seen.extend(b["market_id"] for b in bf) or []
morning.pick(con, "2099-01-01")
check("picks job: a handicap market on Betfair is left out before anything else", seen == ["1.2"], seen)

# the replays after 9 Dec: GBGB's own races, by flag or grade
RDAY = "2026-12-12"
for rid, grade, hcap in (("g901", "HP", 1), ("g902", "HP", 0), ("g903", "A3", 1), ("g904", "A4", 0)):
    con.execute("""INSERT INTO races(race_id, race_dt, track_id, track, distance, grade, country, trial, hcap)
                   VALUES(?,?,?,?,?,?,?,?,?)""", (rid, RDAY + " 14:%s" % rid[-2:], "gb:Romford", "Romford", 400, grade, "GB", 0, hcap))
    con.execute("INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners) VALUES(?,1,'Dog 1','2/1',1)", (rid,))
    for t in range(1, 7):
        con.execute("INSERT INTO runs(race_id, dog_id, name, trap, pos, sp) VALUES(?,?,?,?,?,?)",
                    (rid, "gd%s%d" % (rid, t), "Dog %d" % t, t, t, "%d/1" % t))
scored.clear()
replay.replay_day(con, RDAY)
done = {r[0] for r in con.execute("SELECT race_id FROM picks WHERE mode='replay' AND source='model'")}
check("replays: flagged or graded HC/HP races are never replayed", done == {"g904"} and scored == ["A4"], (done, scored))

# the re-pick of old v1 picks: ours graded HC, or GBGB's copy flagged
for rid, grade, g in (("v1a", "HC", "g904"), ("v1b", "A4", "g901"), ("v1c", "A4", "g904")):
    hhmm = con.execute("SELECT substr(race_dt,12,5) FROM races WHERE race_id=?", (g,)).fetchone()[0]
    con.execute("INSERT INTO races(race_id, race_dt, track_id, track, distance, grade, country) VALUES(?,?,?,?,?,?,?)",
                (rid, "%s %s" % (RDAY, hhmm), "gb:Romford", "Romford", 400, grade, "GB"))
    con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,'model','live',1,'Dog 1',0.3,0.1,'v1',?,1.0)""", (rid, RDAY + " 07:45"))
scored.clear()
n = settle.repick_v1_with_v2(con)
check("v1 re-picks: a handicap, by our grade or GBGB's copy, is never re-scored", n == 1 and scored == ["A4"], (n, scored))
con.execute("DELETE FROM picks WHERE race_id LIKE 'v1%'")

# ---------------------------------------------------------------- the page: bets and All races
BDAYS = ("2026-12-11", "2026-12-12")


def bet(rid, day, hhmm, grade, winner=1, dog=None):
    """A 1-unit bet (45%) on trap 1, settled officially (trap `winner` won)."""
    con.execute("INSERT INTO races(race_id, race_dt, track_id, track, distance, grade, country) VALUES(?,?,?,?,?,?,?)",
                (rid, "%s %s" % (day, hhmm), "gb:Romford", "Romford", 400, grade, "GB"))
    con.execute("""INSERT INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,'model','live',1,?,0.45,0.1,'v4',?,1.0)""", (rid, dog or "Dog " + rid, day + " 07:45"))
    con.execute("INSERT INTO bet365_prices(race_id, trap, price, frac, seen_at, price_ts) VALUES(?,1,3.0,'2/1',?,'')",
                (rid, day + " 09:01"))
    con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, n_winners, source, ran)
                   VALUES(?,?,?,?,1,'gbgb',?)""", (rid, winner, "Dog", "2/1",
                                                    json.dumps({"listed": 6, "ran": [[t, "Dog %s %d" % (rid, t)] for t in range(2, 7)]
                                                                + [[1, dog or "Dog " + rid]], "no_sp": 0})))


bet("h1", BDAYS[0], "16:09", "HC", winner=2, dog="Cooga Layla")
bet("n1", BDAYS[0], "17:00", "A5", winner=1)
bet("n2", BDAYS[1], "18:00", "A4", winner=2)
bet("h2", BDAYS[1], "19:51", "HP", winner=2, dog="Footfield Angel")
con.commit()
ids = [b["race_id"] for b in bets.rows(con)]
check("bets: handicap bets aren't on the page or in its totals", ids == ["n1", "n2"], ids)
hc = [b["race_id"] for b in bets.rows(con, handicaps=True)]
check("bets: ...and can still be read for putting the posts right", hc == ["h1", "h2"], hc)
listed = {x["race_id"] for x in export_dashboard.rows(con)}
check("All races: no handicap race is listed, live or replay",
      not listed & {"h1", "h2", "m1", "m3", "m4", "g901", "g902", "g903"} and {"n1", "n2", "m2", "g904"} <= listed, listed)

# ---------------------------------------------------------------- Telegram: the posts already sent


class FakeStore:
    def __init__(self, posts, ids=True):
        self.rows = {p["key"]: dict(p) for p in posts}
        self.ids = ids

    def get_all(self, table, params, order):
        if "messages" in params["select"] and not self.ids:
            raise RuntimeError("column gh_telegram.messages does not exist")
        return [dict(r) for r in self.rows.values()]

    def upsert(self, table, rows, on):
        for r in rows:
            self.rows[r["key"]] = dict(r)

    def delete(self, table, **kw):
        self.rows.pop(kw["key"][3:], None)


def post(key, minutes, race_ids=None, status=None):
    day = key.split(":")[1] if key.startswith(("bets:", "day:")) else (BDAYS[0] if key.split(":")[1] in ("h1", "n1") else BDAYS[1])
    return {"key": key, "day": day, "race_ids": race_ids if race_ids is not None else
            ([] if key.startswith("day:") else [key.split(":")[1]]), "status": status, "units": None, "sent": True,
            "posted_at": (datetime(2026, 12, 11, 8, 0) + timedelta(minutes=minutes)).isoformat() + "+00:00"}


# the channel: 1 is Telegram's "channel created", 4 someone else's post; the bot's posts in order around them
POSTS = [post("bets:" + BDAYS[0], 0, ["h1", "n1"]), post("result:h1", 500, status="lost"),
         post("result:n1", 560, status="won"), post("day:" + BDAYS[0], 600),
         post("bets:" + BDAYS[1], 1440, ["n2", "h2"]), post("result:n2", 2000, status="lost"),
         post("result:h2", 2150, status="lost"), post("day:" + BDAYS[1], 2200)]
CHANNEL = {1: "other", 2: "bets:" + BDAYS[0], 3: "result:h1", 4: "other", 5: "result:n1", 6: "day:" + BDAYS[0],
           7: "bets:" + BDAYS[1], 8: "result:n2", 9: "result:h2", 10: "day:" + BDAYS[1]}
calls = []


def fake_api(channel):
    def api(method, payload):
        calls.append((method, payload.get("message_id"), payload.get("text")))
        if method == "sendMessage":
            mid = max(channel) + 1
            channel[mid] = "new"
            return {"ok": True, "result": {"message_id": mid}}
        kind = channel.get(payload["message_id"])
        if kind is None:
            return {"ok": False, "error_code": 400, "description": "Bad Request: message to edit not found"}
        if kind == "other":
            return {"ok": False, "error_code": 400, "description": "Bad Request: message can't be edited"}
        if method == "editMessageReplyMarkup":
            return {"ok": False, "error_code": 400, "description": "Bad Request: message is not modified: specified new "
                    "message content and reply markup are exactly the same as a current content"}
        return {"ok": True, "result": {"message_id": payload["message_id"]}}
    return api


telegram_posts.GAP_S = 0
telegram_posts.api = fake_api(dict(CHANNEL))
store = FakeStore(POSTS)
NOW = datetime(2026, 12, 13, 7, 0)
telegram_posts.run(con, store, now=NOW)
edits = {mid: text for method, mid, text in calls if method == "editMessageText"}
check("Telegram: each earlier post is matched to its own message",
      all(store.rows[CHANNEL[m]].get("messages") == {"chan": m} for m in CHANNEL if CHANNEL[m] != "other"),
      {k: v.get("messages") for k, v in store.rows.items()})
check("Telegram: the posts edited are the handicap bets' results, the lists they were in and both days' results",
      sorted(edits) == [2, 3, 6, 7, 9, 10], sorted(edits))
check("Telegram: a handicap bet's result now says it's removed",
      "Removed" in edits[3] and "Cooga Layla" in edits[3] and "aren't covered" in edits[3] and "Lost" not in edits[3], edits[3])
check("Telegram: the bets list is written again without it, as it was then",
      "Cooga Layla" not in edits[2] and "Dog n1" in edits[2] and "1 bet - 1 unit staked" in edits[2], edits[2])
check("Telegram: the day's results and totals leave it out",
      "Cooga Layla" not in edits[6] and "Total: 1 unit staked" in edits[6], edits[6])
check("Telegram: a later day's running total leaves it out too",
      "Footfield Angel" not in edits[10] and "Total: 2 units staked" in edits[10], edits[10])
check("Telegram: the other bets' posts aren't touched", not {5, 8} & set(edits))
check("Telegram: each edit is recorded", all("edit:" + CHANNEL[m] in store.rows for m in edits))
calls.clear()
telegram_posts.run(con, store, now=NOW + timedelta(minutes=15))
check("Telegram: nothing is edited twice, or matched again", not calls, calls)

# a channel that doesn't add up (a message the records don't know about): nothing is edited
calls.clear()
odd = dict(CHANNEL)
odd[11] = "unknown"
telegram_posts.api = fake_api(odd)
store = FakeStore(POSTS)
telegram_posts.run(con, store, now=NOW)
check("Telegram: when the bot's messages and the records don't agree, nothing is edited",
      not [c for c in calls if c[0] == "editMessageText"] and not any(r.get("messages") for r in store.rows.values()))
calls.clear()
telegram_posts.run(con, store, now=NOW + timedelta(minutes=15))
check("Telegram: ...and the channel isn't gone through again until the next day", not calls, len(calls))

# before the migration: posts as usual, nothing edited
calls.clear()
telegram_posts.api = fake_api(dict(CHANNEL))
store = FakeStore(POSTS, ids=False)
telegram_posts.run(con, store, now=NOW)
check("Telegram: without gh_telegram.messages it edits nothing and asks for nothing",
      not calls and not any(k.startswith("edit:") for k in store.rows), calls)

# from now on a post keeps its message id
telegram_posts.api = fake_api(dict(CHANNEL))
store = FakeStore([])
p = telegram_posts.Poster(store, NOW)
p.post("bets:2026-12-16", "2026-12-16", "<b>Bets</b>", "list", [])
check("Telegram: a new post keeps its message id", store.rows["bets:2026-12-16"].get("messages") == {"chan": 11},
      store.rows["bets:2026-12-16"])

print("all passed" if not failures else "%d FAILED" % failures)
sys.exit(1 if failures else 0)
