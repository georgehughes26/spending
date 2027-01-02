"""SQLite storage plus converters from Racing Post rows to model runs."""
import gzip
import json
import math
import os
import re
import shutil
import sqlite3
from datetime import date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("GREYHOUNDS_DB") or os.path.join(HERE, "greyhounds.db")
LIVE_START = "2026-12-10"  # live tracking counts from this day; earlier days are shown as replays
TEST_DAYS = ["2026-12-09"]  # shown live end to end, but kept out of every total

# Handicap races are left out entirely: never picked, scored or bet, not on the All races tab, not replayed, and not
# training races. A handicap is graded HC or HP, or flagged by GBGB (races.hcap, from raceHandicap, on GBGB's own
# copies). Racing Post's cards and Betfair's market names don't carry the flag, so the grade decides for our races:
# on 566 of our races matched to GBGB's copies (Oct to 13 Dec 2026) the two agreed every time (15 handicaps).
# A dog's past handicap runs still count in its form, as they did when v4.1 was trained and tested.
HANDICAP_GRADES = ("HC", "HP")


def is_handicap(grade, hcap=None):
    return bool(hcap) or (grade or "").strip().upper() in HANDICAP_GRADES


def handicap_sql(r="r"):
    """SQL that's true for a handicap race, for the races table under the alias `r`."""
    return "(upper(trim(COALESCE(%s.grade,''))) IN ('HC','HP') OR COALESCE(%s.hcap,0)=1)" % (r, r)

# Trap and trainer win rates (stats_before) count only the runs in this many days before each day.
# seed.py keeps this much form for the cloud, so its rates are the same as the research copy's.
STATS_DAYS = 150
# The cloud copy of the database, gzipped, stays under this. Supabase's free plan takes files up to 50 MB,
# and the limit is on the file uploaded: the gzipped copy is about a third of the database.
MAX_MB = 45
MB = 1024 * 1024


def size_mb(path):
    return os.path.getsize(path) / MB


def pack(path, gz_path):
    """gzips the database for Storage (about a third of the size)."""
    tmp = gz_path + ".part"
    with open(path, "rb") as f, open(tmp, "wb") as raw:
        with gzip.GzipFile(filename="greyhounds.db", mode="wb", fileobj=raw, mtime=0) as g:
            shutil.copyfileobj(f, g, 1 << 20)
    os.replace(tmp, gz_path)


def unpack(gz_path, path):
    tmp = path + ".part"
    try:
        with gzip.open(gz_path, "rb") as g, open(tmp, "wb") as f:
            shutil.copyfileobj(g, f, 1 << 20)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise
    os.replace(tmp, path)

SCHEMA = """
CREATE TABLE IF NOT EXISTS races (
    race_id   TEXT PRIMARY KEY,
    race_dt   TEXT,          -- 'YYYY-MM-DD HH:MM'
    track_id  TEXT,
    track     TEXT,
    distance  INTEGER,
    grade     TEXT,
    country   TEXT,
    going     INTEGER,
    rp_trap   INTEGER,       -- Racing Post's own selection
    rp_name   TEXT
);
CREATE TABLE IF NOT EXISTS runs (       -- full results: also our form history
    race_id   TEXT,
    dog_id    TEXT,
    name      TEXT,
    trap      INTEGER,
    pos       INTEGER,
    adj_time  REAL,
    remarks   TEXT,
    sp        TEXT,
    fav       TEXT,
    PRIMARY KEY (race_id, dog_id)
);
CREATE TABLE IF NOT EXISTS outcomes (
    race_id     TEXT PRIMARY KEY,
    winner_trap INTEGER,
    winner_name TEXT,
    winner_sp   TEXT,
    winner_fav  TEXT,
    n_winners   INTEGER,     -- >1 means dead heat
    fav_trap    INTEGER,
    fav_sp      TEXT,
    runners     INTEGER
);
CREATE TABLE IF NOT EXISTS bf_runners (  -- Betfair selection id -> trap, saved each morning
    market_id    TEXT,
    selection_id TEXT,
    trap         INTEGER,
    name         TEXT,
    PRIMARY KEY (market_id, selection_id)
);
CREATE TABLE IF NOT EXISTS bf_markets (  -- every Betfair market seen (even if not picked yet)
    market_id TEXT PRIMARY KEY,
    track     TEXT,
    race_dt   TEXT
);
CREATE TABLE IF NOT EXISTS prices (      -- Betfair best back price: first seen and last before the off
    market_id    TEXT,
    selection_id TEXT,
    open_price   REAL,
    open_size    REAL,
    open_at      TEXT,
    last_price   REAL,
    last_size    REAL,
    last_at      TEXT,
    PRIMARY KEY (market_id, selection_id)
);
CREATE TABLE IF NOT EXISTS bsp (         -- Betfair Starting Price for every runner, kept after official results arrive
    market_id    TEXT,
    selection_id TEXT,
    bsp          REAL,
    won          INTEGER,
    PRIMARY KEY (market_id, selection_id)
);
CREATE TABLE IF NOT EXISTS gbgb_days (  -- days whose GBGB results are fully downloaded
    day       TEXT PRIMARY KEY,
    races     INTEGER,
    fetched   TEXT
);
CREATE TABLE IF NOT EXISTS picks (
    race_id   TEXT,
    source    TEXT,          -- model / rp / fav / claude
    mode      TEXT,          -- live / backtest
    trap      INTEGER,
    name      TEXT,
    score     REAL,
    margin    REAL,
    version   TEXT,
    created   TEXT,
    PRIMARY KEY (race_id, source, mode)
);
CREATE TABLE IF NOT EXISTS rp_asked (   -- the one Racing Post request a day: when it was made and how it went
    day       TEXT PRIMARY KEY,
    at        TEXT,
    result    TEXT
);
CREATE TABLE IF NOT EXISTS rp_index (   -- that request's answer, kept so later runs don't ask again
    day       TEXT,
    rid       TEXT,
    track     TEXT,
    race_dt   TEXT,
    grade     TEXT,
    distance  INTEGER,
    rp_trap   INTEGER,
    rp_name   TEXT,
    PRIMARY KEY (day, rid)
);
CREATE TABLE IF NOT EXISTS gbgb_tries (  -- when each day's GBGB results were last asked for
    day       TEXT PRIMARY KEY,
    at        TEXT
);
CREATE TABLE IF NOT EXISTS pushed (      -- what the page's gh_races table holds, so only changes are sent
    race_id   TEXT PRIMARY KEY,
    hash      TEXT
);
CREATE TABLE IF NOT EXISTS meta (
    key       TEXT PRIMARY KEY,
    value     TEXT
);
CREATE TABLE IF NOT EXISTS dog_info (    -- GBGB dog details for model v4 (latest seen)
    dog_id    TEXT PRIMARY KEY,
    born      TEXT,
    sex       TEXT,
    season    TEXT,
    sire      TEXT,
    dam       TEXT
);
CREATE TABLE IF NOT EXISTS bet365_prices (  -- first bet365 win price seen for a bet (MoviOdds), never changed
    race_id   TEXT,
    trap      INTEGER,
    price     REAL,
    frac      TEXT,
    seen_at   TEXT,          -- UK time, 'YYYY-MM-DD HH:MM'
    price_ts  TEXT,
    PRIMARY KEY (race_id, trap)
);
CREATE TABLE IF NOT EXISTS bet365_results (  -- same-day result from bet365 (MoviOdds), until GBGB's next day
    race_id     TEXT,
    trap        INTEGER,
    pos         INTEGER,
    name        TEXT,
    sp_frac     TEXT,
    sp          REAL,
    fav         INTEGER,
    status      TEXT,        -- result_interim / result_final
    resulted_at TEXT,
    PRIMARY KEY (race_id, trap)
);
DROP TABLE IF EXISTS bf_projected;     -- was Betfair's projected SP: the delayed app key never returns one (Dec 2026)
CREATE TABLE IF NOT EXISTS replay_bsp (   -- Betfair SP of every runner in a replayed race, from Betfair's historic files (seed.py)
    race_id   TEXT,
    trap      INTEGER,
    bsp       REAL,
    PRIMARY KEY (race_id, trap)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS dead_heats (   -- every winner of a dead heat, from runs (pos 1), kept by seed.py when it
    race_id   TEXT,                       -- trims the runs: outcomes keeps only one winner
    trap      INTEGER,
    sp        TEXT,
    PRIMARY KEY (race_id, trap)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS pushed_bets (  -- what the page's gh_bets table holds, so only changes are sent
    race_id   TEXT PRIMARY KEY,
    hash      TEXT
);
"""


def connect():
    con = sqlite3.connect(DB_PATH, timeout=60)  # wait for the other job instead of failing with "locked"
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    def add_col(table, col, typ):
        if col not in {r[1] for r in con.execute("PRAGMA table_info(%s)" % table)}:
            con.execute("ALTER TABLE %s ADD COLUMN %s %s" % (table, col, typ))
    add_col("picks", "coverage", "REAL")     # share of dogs with form at this track & distance
    add_col("races", "market_id", "TEXT")    # Betfair market, for same-day results
    add_col("outcomes", "source", "TEXT")    # betfair (provisional, Betfair SP) / gbgb (official SP) / rp / manual
    for col, typ in (("sec", "REAL"), ("btn", "REAL"), ("wt", "REAL"), ("trainer", "TEXT")):
        add_col("runs", col, typ)            # sectional, beaten distance, weight, trainer (GBGB)
    add_col("races", "trial", "INTEGER")     # 1 = trial (no betting): used as form only
    add_col("races", "hcap", "INTEGER")
    add_col("outcomes", "ran", "TEXT")       # GBGB: who ran, for non-runners (gbgb.who_ran, didnt_run)
    return con


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M")


# ------------------------------------------------------------ converters

def _f(x):
    try:
        v = float(x)
        return v if v > 0 else None
    except (TypeError, ValueError):
        return None


def _going(x):
    try:
        return int(str(x).strip())
    except (TypeError, ValueError):
        return 0


def _pos(x):
    m = re.match(r"^\s*(\d+)", str(x or ""))
    return int(m.group(1)) if m else 7


def _dist(x):
    m = re.match(r"^\s*(\d+)", str(x or ""))
    return int(m.group(1)) if m else 0


def run_from_card_form(f):
    """A row from a live race card's form tab -> model run (None for trials)."""
    if (f.get("trialFlag") or "NT") != "NT":
        return None
    return {
        "date": (f.get("raceTime") or "")[:16],
        "track_id": str(f.get("trackId") or ""),
        "distance": _dist(f.get("distanceTitle")),
        "trap": _pos(f.get("trap")),
        "grade": f.get("gradeCde") or "",
        "pos": _pos(f.get("rOutcomeId") or f.get("outcomeDesc")),
        "adj_time": _f(f.get("calcRTimes")),
        "remarks": f.get("closeUpCmnt") or "",
    }


def save_result_meeting(con, track, race_id, rp_pick=None):
    """Store race meta for the meeting and the full field for race_id.

    track: the object returned by rp.race_results(). Returns number of runners saved.
    """
    metas = {str(r["raceId"]): r for r in track.get("races", [])}
    meta = metas.get(str(race_id))
    rows = (track.get("results") or {}).get(str(race_id)) or []
    if not meta:
        return 0
    going = _going(meta.get("goTypeNum"))
    con.execute("""INSERT INTO races(race_id, race_dt, track_id, track, distance, grade, country, going, rp_trap, rp_name)
                   VALUES(?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(race_id) DO UPDATE SET going=excluded.going, grade=excluded.grade,
                     distance=excluded.distance, rp_trap=COALESCE(excluded.rp_trap, races.rp_trap),
                     rp_name=COALESCE(excluded.rp_name, races.rp_name)""",
                (str(race_id), (meta.get("raceDate") or "")[:16], str(meta.get("trackId")),
                 track.get("track"), _dist(meta.get("distance")), meta.get("raceGrade"),
                 meta.get("country"), going,
                 rp_pick[0] if rp_pick else None, rp_pick[1] if rp_pick else None))
    saved = 0
    for r in rows:
        if str(r.get("isNonRunner")) == "1" or not r.get("dogId"):
            continue
        raw = _f(r.get("calcRTimeS"))
        adj = round(raw + going / 100.0, 2) if raw else None
        con.execute("""INSERT OR REPLACE INTO runs(race_id, dog_id, name, trap, pos, adj_time, remarks, sp, fav)
                       VALUES(?,?,?,?,?,?,?,?,?)""",
                    (str(race_id), str(r["dogId"]), r.get("name"), _pos(r.get("trap")),
                     _pos(r.get("position")), adj, r.get("withdrawreason") or "",
                     r.get("fract") or "", r.get("favFlag") or ""))
        saved += 1
    if saved:
        _save_outcome(con, race_id)
    return saved


def _save_outcome(con, race_id):
    rows = con.execute("SELECT * FROM runs WHERE race_id=? ORDER BY pos", (race_id,)).fetchall()
    winners = [r for r in rows if r["pos"] == 1]
    if not winners:
        return
    favs = [r for r in rows if (r["fav"] or "").strip()]
    fav = sorted(favs, key=lambda r: r["trap"])[0] if favs else None
    w = winners[0]
    con.execute("""INSERT OR REPLACE INTO outcomes(race_id, winner_trap, winner_name, winner_sp, winner_fav,
                     n_winners, fav_trap, fav_sp, runners) VALUES(?,?,?,?,?,?,?,?,?)""",
                (race_id, w["trap"], w["name"], w["sp"], w["fav"], len(winners),
                 fav["trap"] if fav else None, fav["sp"] if fav else None, len(rows)))


def save_outcomes_light(con, track):
    """Winner, SP and favourite for every race in a meeting, from ONE results request.

    The meeting page lists the first 3 home in each race. If the favourite isn't
    among them it was unplaced, stored as fav_trap = 0 (a losing favourite).
    Doesn't touch the runs table, so form history isn't affected.
    """
    metas = {str(r["raceId"]): r for r in track.get("races", [])}
    saved = 0
    for rid, rows in (track.get("results") or {}).items():
        rid = str(rid)
        rows = [r for r in rows if str(r.get("isNonRunner")) != "1"]
        winners = [r for r in rows if _pos(r.get("position")) == 1]
        if not winners or con.execute("SELECT 1 FROM outcomes WHERE race_id=?", (rid,)).fetchone():
            continue
        favs = sorted([r for r in rows if (r.get("favFlag") or "").strip()], key=lambda r: _pos(r.get("trap")))
        fav = favs[0] if favs else None
        w = winners[0]
        meta = metas.get(rid) or {}
        con.execute("""INSERT OR IGNORE INTO races(race_id, race_dt, track_id, track, distance, grade, country, going)
                       VALUES(?,?,?,?,?,?,?,?)""",
                    (rid, (meta.get("raceDate") or "")[:16], str(meta.get("trackId") or ""), track.get("track"),
                     _dist(meta.get("distance")), meta.get("raceGrade"), meta.get("country"),
                     _going(meta.get("goTypeNum"))))
        con.execute("""INSERT INTO outcomes(race_id, winner_trap, winner_name, winner_sp, winner_fav,
                         n_winners, fav_trap, fav_sp, runners) VALUES(?,?,?,?,?,?,?,?,?)""",
                    (rid, _pos(w.get("trap")), w.get("name"), w.get("fract") or "", w.get("favFlag") or "",
                     len(winners), _pos(fav.get("trap")) if fav else 0, fav.get("fract") if fav else "", None))
        saved += 1
    return saved


def norm(name):
    """Dog names compared across sources: lower case, letters and digits only."""
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


# ------------------------------------------------------------ non-runners

def dog_key(name):
    """A dog's name for telling dogs apart across sources: as norm(), without Betfair's ' (res)' on a reserve or
    bet365's 'Trap 4 (...)' around a name. '' when there's no name to go on (bet365's bare 'Trap 4')."""
    s = re.sub(r"\s*\(res\)\s*$", "", (name or "").strip(), flags=re.I)
    s = re.sub(r"^trap\s*\d+\s*\((.*)\)$", r"\1", s, flags=re.I)
    return "" if re.fullmatch(r"trap\s*\d*", s.strip(), flags=re.I) else norm(s)


def not_in_ran(ran, name):
    """Whether GBGB's official result (outcomes.ran, gbgb.who_ran) leaves this dog out of the dogs that ran: it's
    listed with no position, SP or run time, or a reserve ran in its place. None when there's no result to go on."""
    r = json.loads(ran) if ran else None
    if not r or not r.get("ran"):
        return None
    return dog_key(name) not in {dog_key(n) for _, n in r["ran"]}


def didnt_run(con, race_id, trap, name):
    """Whether the dog picked in this trap was a non-runner. A bet or pick on it is void (stake back), as
    bookmakers settle a bet taken at an early price on a named dog, even when a reserve runs from its trap.
      - GBGB's official result, once it's in (outcomes.ran): the dog isn't one of the dogs that ran. GBGB lists a
        non-runner with no position and no SP (Footfield Angel, Star Pelaw 19:51 on 12 Dec 2026, with two
        others). The job asks GBGB again through the day after the race (settle.settle_gbgb_past), so a dog
        whose result was only still to be typed in gets it, and the bet is settled again.
      - Before that: another dog ran from its trap (a reserve), as bet365's result or the winner shows.
    A dog that's taken out with no reserve, leaving its trap empty, is only known from GBGB's result."""
    key = dog_key(name)
    if not key:
        return False
    o = con.execute("SELECT winner_trap, winner_name, ran FROM outcomes WHERE race_id=?", (race_id,)).fetchone()
    gone = not_in_ran(o["ran"], name) if o else None
    if gone is not None:
        return gone
    other = lambda n: dog_key(n) not in ("", key)
    if o and o["winner_trap"] == trap and other(o["winner_name"]):
        return True
    return any(other(b["name"]) for b in con.execute("SELECT name FROM bet365_results WHERE race_id=? AND trap=?",
                                                     (race_id, trap)))


RUN_COLS = """ra.race_dt, ra.track_id, ra.distance, ra.grade, ru.trap, ru.pos, ru.adj_time, ru.remarks,
               ru.sec, ru.btn, ru.wt, ru.trainer, COALESCE(ra.trial, 0)"""


def _run(r, off=0):
    return {"date": r[off], "track_id": r[off + 1], "distance": r[off + 2], "grade": r[off + 3], "trap": r[off + 4],
            "pos": r[off + 5], "adj_time": r[off + 6], "remarks": r[off + 7], "sec": r[off + 8], "btn": r[off + 9],
            "wt": r[off + 10], "trainer": r[off + 11], "trial": r[off + 12]}


def gbgb_history(con):
    """Every GBGB run we hold (races and trials), as {normalised dog name: [runs, newest first]}."""
    out = {}
    q = "SELECT ru.name, " + RUN_COLS + """ FROM runs ru JOIN races ra ON ra.race_id = ru.race_id
           WHERE ra.race_id LIKE 'g%' ORDER BY ra.race_dt DESC"""
    for r in con.execute(q):
        out.setdefault(norm(r[0]), []).append(_run(r, 1))
    return out


def history_runs(con, dog_id, before_dt, limit=40):
    """A dog's runs from our results history strictly before before_dt, newest first."""
    q = "SELECT " + RUN_COLS + """ FROM runs ru JOIN races ra ON ra.race_id = ru.race_id
           WHERE ru.dog_id = ? AND ra.race_dt < ?
           ORDER BY ra.race_dt DESC LIMIT ?"""
    return [_run(tuple(r)) for r in con.execute(q, (dog_id, before_dt, limit))]


def stats_before(con, day):
    """Trap and trainer win records from completed races in the STATS_DAYS days before `day` (prior data only)."""
    start = (date.fromisoformat(day) - timedelta(days=STATS_DAYS)).isoformat()
    trap, trainer = {}, {}
    q = """SELECT ra.track_id, ra.distance, ru.trap, ru.trainer, ru.pos FROM runs ru JOIN races ra ON ra.race_id = ru.race_id
           WHERE ra.race_id LIKE 'g%' AND COALESCE(ra.trial,0)=0
             AND substr(ra.race_dt,1,10) >= ? AND substr(ra.race_dt,1,10) < ?"""
    for t, d, tp, tr, pos in con.execute(q, (start, day)):
        w = 1 if pos == 1 else 0
        a = trap.setdefault((t, d, tp), [0, 0]); a[0] += w; a[1] += 1
        if tr:
            b = trainer.setdefault(tr, [0, 0]); b[0] += w; b[1] += 1
    return {"trap": trap, "trainer": trainer, "std": track_standards(con, start, day), "dogs": dog_details(con)}


def dog_details(con):
    """{normalised dog name: (born, sex, season, sire)} for model v4."""
    out = {}
    q = """SELECT ru.name, d.born, d.sex, d.season, d.sire FROM dog_info d
           JOIN (SELECT dog_id, MAX(name) AS name FROM runs GROUP BY dog_id) ru ON ru.dog_id = d.dog_id"""
    for name, born, sex, season, sire in con.execute(q):
        if name:
            out[norm(name)] = (born or "", sex or "", season or "", sire or "")
    return out


def track_standards(con, start, day):
    """Median run time at each track and distance over the same window (needs 30+ runs). Used by model v3
    to scale a dog's time at another distance to today's."""
    times = {}
    q = """SELECT ra.track_id, ra.distance, ru.adj_time FROM runs ru JOIN races ra ON ra.race_id = ru.race_id
           WHERE ra.race_id LIKE 'g%' AND ru.adj_time > 0
             AND substr(ra.race_dt,1,10) >= ? AND substr(ra.race_dt,1,10) < ?"""
    for t, d, a in con.execute(q, (start, day)):
        times.setdefault((str(t), int(d or 0)), []).append(a)
    out = {}
    for k, v in times.items():
        if len(v) >= 30:
            v.sort()
            m = len(v) // 2
            out[k] = v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2.0
    return out


def save_pick(con, race_id, source, mode, trap, name, score=None, margin=None, version=None, coverage=None):
    con.execute("""INSERT OR REPLACE INTO picks(race_id, source, mode, trap, name, score, margin, version, created, coverage)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (str(race_id), source, mode, int(trap), name, score, margin, version, now(), coverage))


# ------------------------------------------------------------ odds

# Racing Post / Betfair track name -> GBGB track name, only where they differ. morning.py warns about any track with no
# GBGB history: add it here if the names don't match.
TRACK_ALIASES = {}
GBGB_MATCH_S = 120   # our race and a GBGB race are the same race at the same track off within this many seconds


def gb_track(rp_name):
    return TRACK_ALIASES.get(rp_name, rp_name)


def gbgb_race(con, race_id):
    """GBGB's copy of our race: the race gbgb.save_meeting stored as 'g' + GBGB's id, with every dog's position and
    official SP. Our live races have no results of their own in runs (the job settles from GBGB alone), so a loser's
    SP, or a second winner of a dead heat, is found there. The same track, off within GBGB_MATCH_S seconds, as
    gbgb.settle_live matches them. None until GBGB's result is in."""
    if str(race_id).startswith("g"):
        return race_id
    r = con.execute("SELECT race_dt, track FROM races WHERE race_id=?", (race_id,)).fetchone()
    if not r or not r["race_dt"] or not r["track"]:
        return None
    fmt = "%Y-%m-%d %H:%M"
    try:
        at = datetime.strptime(r["race_dt"][:16], fmt)
    except ValueError:
        return None
    want = gb_track(r["track"]).lower()
    best, gap = None, GBGB_MATCH_S + 1
    for c in con.execute("SELECT race_id, race_dt, track FROM races WHERE race_id LIKE 'g%' AND substr(race_dt,1,10)=?",
                         (r["race_dt"][:10],)):
        if (c["track"] or "").lower() != want:
            continue
        try:
            d = abs((datetime.strptime(c["race_dt"][:16], fmt) - at).total_seconds())
        except ValueError:
            continue
        if d < gap:
            best, gap = c["race_id"], d
    return best


def dead_heat_winner(con, race_id, trap):
    """outcomes keeps only one winner of a dead heat (winner_trap). Did this trap win too? Checks its own
    finishing position in runs (our race's, else GBGB's copy of it), or dead_heats for races whose runs seed.py
    has trimmed. Returns a row whose [0] is that dog's own bookmaker SP, or None if it didn't win."""
    for rid in dict.fromkeys((race_id, gbgb_race(con, race_id))):
        r = rid and con.execute("SELECT sp FROM runs WHERE race_id=? AND trap=? AND pos=1", (rid, trap)).fetchone()
        if r:
            return r
    return con.execute("SELECT sp FROM dead_heats WHERE race_id=? AND trap=?", (race_id, trap)).fetchone()


def chance_pct(score):
    """A win chance as a whole percent, rounded down so it never shows more than the model gave:
    0.4996 -> 49 (a 1-unit bet, not 50), 0.246 -> 24 (under 25%). round() first so float noise
    such as 0.57 * 100 = 56.99999999999999 still gives 57."""
    return math.floor(round(100 * score, 6))


def sp_decimal(sp):
    """'5/2' -> 3.5, '4/6F' -> 1.667, 'EvsF' -> 2.0, 'BSP 3.45' -> 3.45. None if unreadable."""
    m = re.match(r"^\s*BSP\s+([\d.]+)", sp or "")
    if m:
        return float(m.group(1))
    s = (sp or "").upper().replace("F", "").replace("J", "").replace("C", "").strip()
    if s in ("EVS", "EVENS", "EV"):
        return 2.0
    m = re.match(r"^(\d+)/(\d+)$", s)
    if not m:
        return None
    return 1.0 + int(m.group(1)) / int(m.group(2))
