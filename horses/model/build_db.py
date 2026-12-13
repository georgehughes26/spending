#!/usr/bin/env python3
"""Parse raw Sporting Life race JSON into races / runners parquet tables.
(From ~/horses/live/build_db.py: paths from paths.py, and parse_race() for a race already in memory.)"""
import gzip, json, glob, re, sys
from multiprocessing import Pool
from pathlib import Path
import pandas as pd
import paths

DATA = paths.RAW
OUT = paths.DB

FRAC = {"½": .5, "¼": .25, "¾": .75}
SPECIAL = {"dht": 0.0, "nse": 0.02, "sht-hd": 0.05, "shd": 0.05, "sh": 0.05, "hd": 0.1,
           "snk": 0.2, "nk": 0.25, "dist": 30.0}


def parse_len(s):
    if s is None:
        return None
    s = str(s).strip().lower()
    if not s:
        return None
    if s in SPECIAL:
        return SPECIAL[s]
    tot = 0.0
    ok = False
    for tok in s.replace("-", " ").split():
        if tok in SPECIAL:
            tot += SPECIAL[tok]; ok = True; continue
        num = ""
        for ch in tok:
            if ch.isdigit() or ch == ".":
                num += ch
            elif ch in FRAC:
                tot += FRAC[ch]; ok = True
        if num:
            try:
                tot += float(num); ok = True
            except ValueError:
                pass
    return tot if ok else None


def dist_f(s):
    if not s:
        return None
    m = re.findall(r"(\d+)\s*([mfy])", s)
    f = 0.0
    for n, u in m:
        n = int(n)
        f += n * 8 if u == "m" else n if u == "f" else n / 220
    return f or None


def time_s(s):
    if not s:
        return None
    m = re.match(r"(?:(\d+)m\s*)?([\d.]+)s", s.strip())
    if not m:
        return None
    return int(m.group(1) or 0) * 60 + float(m.group(2))


def weight_lbs(s):
    if not s:
        return None
    m = re.match(r"(\d+)-(\d+)", s)
    return int(m.group(1)) * 14 + int(m.group(2)) if m else None


def frac_to_dec(s):
    if not s:
        return None
    s = s.strip().upper().rstrip("FJC").strip()
    if s in ("EVS", "EVENS", "EVEN"):
        return 2.0
    m = re.match(r"(\d+)/(\d+)", s)
    if not m:
        return None
    return 1 + int(m.group(1)) / int(m.group(2))


def race_type(name):
    n = name.lower()
    if "hunters" in n or "hunter chase" in n or "hunters'" in n:
        return "HUNT"
    if "chase" in n:
        return "CHASE"
    if "hurdle" in n:
        return "HURDLE"
    if "flat" in n or "bumper" in n:
        return "NHF"
    return "OTHER"


def parse(f):
    try:
        r = json.load(gzip.open(f))
    except Exception:
        return None
    return parse_race(r)


def parse_race(r):
    rs = r["race_summary"]
    rid = rs["race_summary_reference"]["id"]
    name = rs.get("name") or ""
    nl = name.lower()
    prizes = (r.get("prizes") or {}).get("prize") or []
    p1 = None
    for p in prizes:
        if p.get("position") == 1:
            try:
                p1 = float(str(p.get("prize")).split()[0])
            except Exception:
                pass
    grade = 0
    m = re.search(r"grade (\d)", nl)
    if m:
        grade = int(m.group(1))
    elif "listed" in nl:
        grade = 4
    race = dict(
        race_id=rid, date=rs.get("date"), time=rs.get("time"), off_time=rs.get("off_time"),
        course=rs.get("course_name"), course_code=rs.get("course_shortcode"), name=name,
        race_class=pd.to_numeric(rs.get("race_class"), errors="coerce"),
        dist_f=dist_f(rs.get("distance")), going=rs.get("going"), going_code=rs.get("going_shortcode"),
        surface=(rs.get("course_surface") or {}).get("surface"), handicap=bool(rs.get("has_handicap")),
        rtype=race_type(name), age_band=rs.get("age"), win_time_s=time_s(rs.get("winning_time")),
        prize1=p1, grade=grade,
        novice=("novice" in nl), beginners=("beginners" in nl), maiden=("maiden" in nl),
        mares=("mares" in nl or "fillies" in nl), juvenile=("juvenile" in nl),
        conditional=("conditional" in nl), amateur=("amateur" in nl), selling=("selling" in nl or "claiming" in nl),
        nrated=bool(re.search(r"\(\d+-\d+\)|\b0-\d+\b", name)),
    )
    rows = []
    finishers = []
    for y in r.get("rides") or []:
        h = y.get("horse") or {}
        st = y.get("ride_status")
        cas = (y.get("casualty") or {}).get("reason")
        pos = y.get("finish_position") or None
        if pos == 0:
            pos = None
        hg = y.get("headgear") or []
        row = dict(
            race_id=rid, horse_id=(h.get("horse_reference") or {}).get("id"), horse=h.get("name"),
            status=st, casualty=cas, pos=pos, inc=parse_len(y.get("finish_distance")),
            cloth=y.get("cloth_number"),
            or_=y.get("official_rating"), wt=weight_lbs(y.get("handicap")), claim=y.get("jockey_claim") or 0,
            headgear="".join(sorted(x.get("symbol", "") for x in hg)),
            hg_first=int(any((x.get("count") == 1) for x in hg)),
            trainer_id=((y.get("trainer") or {}).get("business_reference") or {}).get("id"),
            trainer=(y.get("trainer") or {}).get("name"),
            jockey_id=((y.get("jockey") or {}).get("person_reference") or {}).get("id"),
            jockey=(y.get("jockey") or {}).get("name"),
            owner=(y.get("owner") or {}).get("name"),
            age=h.get("age"), sex=(h.get("sex") or {}).get("type"), foaled=h.get("foaled"),
            sp_frac=(y.get("betting") or {}).get("current_odds"),
            fav=bool((y.get("betting") or {}).get("favourite")),
            comment=y.get("ride_description"),
            medication=json.dumps(y.get("medication")) if y.get("medication") else None,
        )
        row["sp"] = frac_to_dec(row["sp_frac"])
        rows.append(row)
    # cumulative beaten lengths
    fin = sorted([x for x in rows if x["pos"] and x["status"] == "RUNNER"], key=lambda x: x["pos"])
    cum = 0.0
    for i, x in enumerate(fin):
        if i == 0:
            x["btn"] = 0.0
        else:
            inc = x["inc"]
            if inc is None:
                inc = 0.0 if x["pos"] == fin[i - 1]["pos"] else 3.0
            cum += inc
            x["btn"] = cum
    for x in rows:
        x.setdefault("btn", None)
    race["runners"] = sum(1 for x in rows if x["status"] == "RUNNER")
    return race, rows


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    fs = sorted(glob.glob(str(DATA / "raw_sl/races/*/*.json.gz")))
    print(len(fs), "files", flush=True)
    races, runners = [], []
    with Pool(2) as p:
        for i, res in enumerate(p.imap_unordered(parse, fs, chunksize=200)):
            if res:
                races.append(res[0]); runners.extend(res[1])
            if i % 5000 == 0:
                print(i, flush=True)
    R = pd.DataFrame(races).drop_duplicates("race_id")
    U = pd.DataFrame(runners).drop_duplicates(["race_id", "horse_id"])
    R.to_parquet(OUT / "races.parquet"); U.to_parquet(OUT / "runners.parquet")
    print(len(R), "races", len(U), "runner rows")
    print(R.rtype.value_counts()); print(U.status.value_counts())
