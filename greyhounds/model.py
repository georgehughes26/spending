"""The scoring model: 5 factors, fixed weights, one pick per race.

Every past run is first normalised into the same shape, whether it came from
a live race card or from our own results history, so live picks and
backtest picks use exactly the same inputs:

    {"date": "YYYY-MM-DD HH:MM", "track_id": "73", "distance": 260, "trap": 3,
     "grade": "D4", "pos": 1, "adj_time": 16.33, "remarks": "QAw,ALed,Mid"}

adj_time is the run time corrected for the going (Racing Post's CalTm).
"""
import re

MODEL_VERSION = "v1"

WEIGHTS = {"speed": 0.40, "early": 0.25, "traffic": 0.15, "form": 0.10, "grade": 0.10}
WEIGHTS_SPRINT = {"speed": 0.30, "early": 0.35, "traffic": 0.15, "form": 0.10, "grade": 0.10}
SPRINT_MAX_M = 300

SPEED_ZERO_GAP = 0.50   # 0.5s slower than the fastest dog scores 0 for speed
MISSING_SPEED = 0.25    # dog with no usable times at this track & distance
MISSING_FORM = 0.30
MIN_COVERAGE = 0.5  # at least half the field must have a timed run at this track & distance, else skip

TROUBLE = re.compile(r"(crd|bmp|blk|baulk|fell|chk|stb|hmp|fcd|knk|ckd|imp)")
EARLY_RULES = [
    (re.compile(r"^vqaw"), 1.5),
    (re.compile(r"^qaw"), 1.0),
    (re.compile(r"^ep"), 1.0),
    (re.compile(r"^aled"), 1.5),
    (re.compile(r"^l(e)?d1"), 1.0),           # RP "Ld1", GBGB "Led1"
    (re.compile(r"^ld-"), 1.0),               # RP "Ld-2" led to 2nd bend
    (re.compile(r"^l(e)?dto"), 1.0),          # GBGB "LedTo3"
    (re.compile(r"^(bmp|crd)l(e)?d1"), 0.75), # GBGB "Bmp&Led1"
    (re.compile(r"^l(e)?drnup"), 1.0),
    (re.compile(r"^l(e)?d(from|fr)1"), 0.75),
    (re.compile(r"^vsaw"), -1.5),
    (re.compile(r"^saw"), -1.0),
    (re.compile(r"^(msd|missed|mssd|mis)brk"), -1.5),
    (re.compile(r"^(bmp|crd|blk)rnup"), -0.5),
    (re.compile(r"^(bmp|crd|blk)1"), -0.25),
]
FORM_POINTS = {1: 1.0, 2: 0.7, 3: 0.45, 4: 0.25, 5: 0.1, 6: 0.0}


# ---------------------------------------------------------------- remarks

def tokens(remarks):
    out = []
    for t in (remarks or "").split(","):
        t = t.strip().lower().replace(" ", "").replace("&", "")
        if t:
            out.append(t)
    return out


def has_trouble(remarks):
    return any(TROUBLE.search(t) for t in tokens(remarks))


def early_value(remarks):
    v = 0.0
    for t in tokens(remarks):
        for rx, pts in EARLY_RULES:
            if rx.search(t):
                v += pts
                break
    return max(-1.5, min(1.5, v))


def style_value(remarks):
    """0 = rails, 1 = middle, 2 = wide; None if the remarks don't say."""
    vals = []
    for t in tokens(remarks):
        if t.startswith("rls"):
            vals.append(0.5 if "mid" in t else 0.0)
        elif t.startswith("mid"):
            vals.append(1.5 if ("w" in t[3:] and "rls" not in t) else (0.5 if "rls" in t else 1.0))
        elif t in ("w", "wd", "vw", "wide", "vwide") or t.startswith("wide") \
                or t.startswith("ranwide") or re.match(r"^v?w\d", t):
            vals.append(2.0)
    if not vals:
        return None
    return sum(vals) / len(vals)


# ---------------------------------------------------------------- grades

def grade_rank(g):
    g = (g or "").upper().strip()
    if g.startswith("OR") or g in ("IT", "S", "HP", "IV"):
        return ("OPEN", 0)
    m = re.match(r"^([A-Z]+)(\d+)$", g)
    if m:
        return (m.group(1), int(m.group(2)))
    return (g, None)


def grade_move(today, last):
    """1 = dropping in class, 0.5 = same / unknown, 0 = going up."""
    if not today or not last:
        return 0.5
    tl, tn = grade_rank(today)
    ll, ln = grade_rank(last)
    if ll == "OPEN" and tl != "OPEN":
        return 1.0
    if tl == "OPEN" and ll != "OPEN":
        return 0.0
    if tl != ll or tn is None or ln is None:
        return 0.5
    if tn > ln:
        return 1.0
    if tn < ln:
        return 0.0
    return 0.5


def card_class_score(grades):
    """Average class of a card (lower = higher graded). Opens count as 0."""
    nums = []
    for g in grades:
        letter, n = grade_rank(g)
        if letter == "OPEN":
            nums.append(0)
        elif n is not None:
            nums.append(n)
    return sum(nums) / len(nums) if nums else 99


# ---------------------------------------------------------------- factors

def _relevant(runs, track_id, distance):
    return [r for r in runs if str(r["track_id"]) == str(track_id)
            and int(r["distance"] or 0) == int(distance)]


def speed_time(rel):
    clean = [r["adj_time"] for r in rel[:5] if r.get("adj_time") and not has_trouble(r["remarks"])]
    pool = clean[:4] or [r["adj_time"] for r in rel[:5] if r.get("adj_time")][:4]
    if not pool:
        return None
    best = sorted(pool)[:2]
    return sum(best) / len(best)


def early_score_raw(runs):
    vals = [early_value(r["remarks"]) for r in runs[:5] if r.get("remarks")]
    return sum(vals) / len(vals) if vals else None


def dog_style(runs, fallback=None):
    vals = [s for s in (style_value(r["remarks"]) for r in runs[:6]) if s is not None]
    if vals:
        return sum(vals) / len(vals)
    if fallback == "W":
        return 2.0
    if fallback == "M":
        return 1.0
    return 1.0


def form_score(runs):
    pts = []
    for r in runs:
        if has_trouble(r["remarks"]):
            continue
        pts.append(FORM_POINTS.get(r["pos"], 0.0))
        if len(pts) == 3:
            break
    return sum(pts) / len(pts) if pts else MISSING_FORM


def traffic_scores(field):
    """field: list of dicts with trap, style. Returns {trap: 0..1}."""
    occupied = {d["trap"] for d in field}
    out = {}
    for d in field:
        pen = 0.0
        for o in field:
            if o is d:
                continue
            gap = abs(o["trap"] - d["trap"])
            if gap > 2:
                continue
            w = 1.0 if gap == 1 else 0.5
            # paths cross: a dog inside you wants to go wider than you,
            # or a dog outside you wants to come in further than you.
            if o["trap"] < d["trap"] and o["style"] - d["style"] >= 0.75:
                pen += w
            elif o["trap"] > d["trap"] and d["style"] - o["style"] >= 0.75:
                pen += w
        bonus = 0.0
        for adj in (d["trap"] - 1, d["trap"] + 1):
            if 1 <= adj <= 6 and adj not in occupied:
                bonus += 0.25
        if d["trap"] in (1, 2) and d["style"] <= 0.5:
            bonus += 0.25
        if d["trap"] in (5, 6) and d["style"] >= 1.5:
            bonus += 0.25
        raw = 1.0 - 0.5 * pen + bonus
        out[d["trap"]] = max(0.0, min(1.25, raw)) / 1.25
    return out


# ---------------------------------------------------------------- race

def score_race(race, runners):
    """race: {track_id, distance, grade}; runners: [{trap, dog_id, name, runs, wide}]
    runs must be newest first and strictly before the race.
    Returns runners sorted best first, each with 'total' and factor scores.
    """
    dist = int(race["distance"])
    w = WEIGHTS_SPRINT if dist <= SPRINT_MAX_M else WEIGHTS

    rows = []
    for r in runners:
        runs = r["runs"]
        rel = _relevant(runs, race["track_id"], dist)
        rows.append({
            "trap": int(r["trap"]), "dog_id": r.get("dog_id"), "name": r.get("name"),
            "n_rel": len(rel),
            "t": speed_time(rel),
            "ep_raw": early_score_raw(runs),
            "style": dog_style(runs, r.get("wide")),
            "form": form_score(runs),
            "grade": grade_move(race.get("grade"), rel[0]["grade"] if rel else None),
        })

    times = [x["t"] for x in rows if x["t"] is not None]
    best_t = min(times) if times else None
    eps = [x["ep_raw"] for x in rows if x["ep_raw"] is not None]
    lo, hi = (min(eps), max(eps)) if eps else (0, 0)
    traffic = traffic_scores(rows)

    for x in rows:
        if x["t"] is None or best_t is None:
            x["speed"] = MISSING_SPEED
        else:
            x["speed"] = max(0.0, 1.0 - (x["t"] - best_t) / SPEED_ZERO_GAP)
        if x["ep_raw"] is None:
            x["early"] = 0.3
        elif hi - lo < 1e-9:
            x["early"] = 0.5
        else:
            x["early"] = (x["ep_raw"] - lo) / (hi - lo)
        x["traffic"] = traffic[x["trap"]]
        x["total"] = round(sum(w[k] * x[k] for k in w), 4)

    rows.sort(key=lambda x: (-x["total"], x["trap"]))
    return rows


def coverage(ranked):
    """Share of the field with a usable time at this track and distance."""
    return round(sum(1 for x in ranked if x["t"] is not None) / float(len(ranked)), 2) if ranked else 0.0


# ======================================================================
# MODEL v2: inputs learned from data (fitted by train.py, saved in model_v2.json)
# ======================================================================
import json as _json
import math as _math
import os as _os
from datetime import datetime as _dt

V2_PATH = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "model_v2.json")
V2_COLS = ["t_best_gap", "t_best_na", "t_avg_gap", "t_avg_na", "t_last_gap", "t_last_na",
           "sec_best_gap", "sec_best_na", "sec_avg_gap", "sec_avg_na", "ep", "ep_rel",
           "pos_avg", "btn_avg", "winrate", "log_days", "long_rest", "n_same",
           "trap_wr", "trainer_wr", "gmove", "rails_in", "wide_out", "trial_last"]
_V2 = None

# v3 = v2 plus race comments, times at other distances, first-bend pace and recent form (Dec 2026).
# Tested walk-forward on autumn 2026 and winter 2025/26 before going live.
V3_PATH = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "model_v3.json")
V3_EXTRA = ["trouble_rate", "trouble_last", "unlucky_last", "won_last", "dist_change", "t_any_gap", "t_any_na",
            "early_rank", "lead_gap", "is_leader", "ins_faster", "out_faster", "squeezed", "trend"]
V3_COLS = V2_COLS + V3_EXTRA
_V3 = None


def v2_params():
    global _V2
    if _V2 is None and _os.path.exists(V2_PATH):
        with open(V2_PATH) as f:
            _V2 = _json.load(f)
    return _V2


def _parse(x):
    x = (x or "").strip()
    try:
        return _dt.strptime(x[:16], "%Y-%m-%d %H:%M")
    except ValueError:
        return _dt.strptime(x[:10] + " 12:00", "%Y-%m-%d %H:%M")  # some trials have no time


def _days(a, b):
    return (_parse(a) - _parse(b)).total_seconds() / 86400.0


def _mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def raw_features(race, runner, race_dt, stats):
    """One dog's raw inputs from its runs before the race (runs newest first)."""
    prior = [p for p in reversed(runner["runs"]) if p["date"] < race_dt and _days(race_dt, p["date"]) <= 120]
    same = [p for p in prior if str(p["track_id"]) == str(race["track_id"])
            and int(p["distance"] or 0) == int(race["distance"])][-6:]
    clean = [p for p in same if not has_trouble(p["remarks"])] or same
    adj = [p["adj_time"] for p in clean[-4:] if p.get("adj_time")]
    sec = [p["sec"] for p in same[-4:] if p.get("sec")]
    races_only = [p for p in prior if not p.get("trial")]
    last3 = [p for p in races_only if not has_trouble(p["remarks"])][-3:]
    stys = [s for s in (style_value(p["remarks"]) for p in prior[-6:]) if s is not None]
    ts = stats["trap"].get((str(race["track_id"]), int(race["distance"]), int(runner["trap"])), [0, 0])
    trainer = next((p.get("trainer") for p in reversed(prior) if p.get("trainer")), None)
    tr = stats["trainer"].get(trainer, [0, 0])
    lg = [p for p in prior if str(p["track_id"]) == str(race["track_id"])]
    gm = 0.0
    if lg:
        a, b = grade_rank(race.get("grade")), grade_rank(lg[-1]["grade"])
        if a[0] == b[0] and a[1] is not None and b[1] is not None:
            gm = float((a[1] > b[1]) - (a[1] < b[1]))
    return {
        "t_best": min(adj) if adj else None,
        "t_avg": _mean(sorted(adj)[:2]) if adj else None,
        "t_last": same[-1].get("adj_time") if same else None,
        "sec_best": min(sec) if sec else None,
        "sec_avg": _mean(sec[-3:]) if sec else None,
        "ep": _mean([early_value(p["remarks"]) for p in prior[-5:]]),
        "sty": _mean(stys),
        "pos_avg": _mean([p["pos"] for p in last3]),
        "btn_avg": _mean([0.0 if p["pos"] == 1 else (p.get("btn") if p.get("btn") is not None else 6.0) for p in last3]),
        "wins": sum(1 for p in races_only if p["pos"] == 1), "nraces": len(races_only),
        "days": _days(race_dt, prior[-1]["date"]) if prior else None,
        "n_same": len(same),
        "trap_wr": (ts[0] + 30 / 6.0) / (ts[1] + 30),
        "trainer_wr": (tr[0] + 20 / 6.0) / (tr[1] + 20),
        "gmove": gm,
        "trial_last": 1.0 if prior and prior[-1].get("trial") else 0.0,
    }


def design(race, runners, race_dt, stats):
    """Raw inputs -> the model's columns (relative to the field, as fitted)."""
    raw = [raw_features(race, r, race_dt, stats) for r in runners]
    X = [dict() for _ in raw]
    for c in ("t_best", "t_avg", "t_last", "sec_best", "sec_avg"):
        vals = [f[c] for f in raw if f[c] is not None]
        lo = min(vals) if vals else None
        gaps = [min(f[c] - lo, 1.0) if f[c] is not None else None for f in raw]
        known = [g for g in gaps if g is not None]
        fill = max(known) if known else 0.5
        for x, g in zip(X, gaps):
            x[c + "_gap"] = g if g is not None else fill
            x[c + "_na"] = 0.0 if g is not None else 1.0
    eps = [f["ep"] if f["ep"] is not None else 0.0 for f in raw]
    mean_ep = sum(eps) / len(eps)
    for x, f, r, e in zip(X, raw, runners, eps):
        sty = f["sty"] if f["sty"] is not None else 1.0
        trap = int(r["trap"])
        days = f["days"] if f["days"] is not None else 30.0
        x.update({
            "ep": e, "ep_rel": e - mean_ep,
            "pos_avg": f["pos_avg"] if f["pos_avg"] is not None else 3.5,
            "btn_avg": min(f["btn_avg"], 10.0) if f["btn_avg"] is not None else 4.0,
            "winrate": (f["wins"] + 0.5) / (f["nraces"] + 3.0),
            "log_days": _math.log1p(min(days, 90.0)),
            "long_rest": 1.0 if (f["days"] is not None and f["days"] > 21) else 0.0,
            "n_same": _math.log1p(f["n_same"]),
            "trap_wr": f["trap_wr"], "trainer_wr": f["trainer_wr"], "gmove": f["gmove"],
            "rails_in": (1.0 if trap <= 2 else 0.0) * (2.0 - sty) / 2.0,
            "wide_out": (1.0 if trap >= 5 else 0.0) * sty / 2.0,
            "trial_last": f["trial_last"],
        })
    for x, e in zip(X, _v3_extra(race, runners, race_dt, raw, stats.get("std") or {})):
        x.update(e)
    return X, raw


def _v3_extra(race, runners, race_dt, raw, std):
    """The v3 columns: race comments, times at other distances (scaled by track standards),
    first-bend pace map and recent form. Track standards (median times) come in stats["std"]."""
    n = len(runners)
    tid, dist = str(race["track_id"]), int(race["distance"] or 0)
    s_here = std.get((tid, dist))
    per = []
    for r in runners:
        prior = [p for p in reversed(r["runs"]) if p["date"] < race_dt and _days(race_dt, p["date"]) <= 120]
        races_only = [p for p in prior if not p.get("trial")]
        tr = [has_trouble(p["remarks"]) for p in races_only[-6:]]
        last = races_only[-1] if races_only else None
        est = []
        if s_here:
            for p in prior[-10:]:
                if str(p["track_id"]) == tid and int(p["distance"] or 0) != dist and p.get("adj_time"):
                    so = std.get((tid, int(p["distance"] or 0)))
                    if so:
                        est.append(p["adj_time"] * s_here / so)
        per.append({
            "trouble_rate": (sum(tr) / len(tr)) if tr else 0.3,
            "trouble_last": 1.0 if (last and has_trouble(last["remarks"])) else 0.0,
            "unlucky_last": 1.0 if (last and has_trouble(last["remarks"]) and (last["pos"] or 6) >= 3) else 0.0,
            "won_last": 1.0 if (last and last["pos"] == 1) else 0.0,
            "dist_change": 1.0 if (last and int(last["distance"] or 0) != dist) else 0.0,
            "t_est": min(est) if est else None,
        })
    t_any = [f["t_best"] if f["t_best"] is not None else p["t_est"] for f, p in zip(raw, per)]
    known = [t for t in t_any if t is not None]
    lo = min(known) if known else None
    fill = max(t - lo for t in known) if known else 0.5
    ks = sorted(f["sec_best"] for f in raw if f["sec_best"] is not None)
    early = []
    for f in raw:
        if f["sec_best"] is not None and ks:
            early.append(-(f["sec_best"] - ks[0]) * 5.0)
        else:
            early.append((f["ep"] if f["ep"] is not None else 0.0) - 1.0)
    order = sorted(range(n), key=lambda i: -early[i])
    rank = [0] * n
    for k, i in enumerate(order):
        rank[i] = k + 1
    lead_gap = [0.0] * n
    if n >= 2:
        lead_gap[order[0]] = min(early[order[0]] - early[order[1]], 2.0)
    traps = [int(r["trap"]) for r in runners]
    by_trap = {t: i for i, t in enumerate(traps)}
    out = []
    for i, (f, p) in enumerate(zip(raw, per)):
        ins, outs = by_trap.get(traps[i] - 1), by_trap.get(traps[i] + 1)
        ins_f = 1.0 if (ins is not None and early[ins] > early[i] + 0.3) else 0.0
        out_f = 1.0 if (outs is not None and early[outs] > early[i] + 0.3) else 0.0
        out.append({
            "trouble_rate": p["trouble_rate"], "trouble_last": p["trouble_last"], "unlucky_last": p["unlucky_last"],
            "won_last": p["won_last"], "dist_change": p["dist_change"],
            "t_any_gap": min(t_any[i] - lo, 1.0) if t_any[i] is not None else min(fill, 1.0),
            "t_any_na": 0.0 if t_any[i] is not None else 1.0,
            "early_rank": (rank[i] - 1) / max(n - 1, 1),
            "lead_gap": lead_gap[i], "is_leader": 1.0 if rank[i] == 1 else 0.0,
            "ins_faster": ins_f, "out_faster": out_f, "squeezed": ins_f * out_f,
            "trend": (f["t_last"] - f["t_best"]) if (f["t_last"] is not None and f["t_best"] is not None) else 0.0,
        })
    return out


def score_race_v2(race, runners, race_dt, stats, params):
    X, raw = design(race, runners, race_dt, stats)
    cols, mu, sd, w = params["cols"], params["mu"], params["sd"], params["w"]
    z = [sum(w[i] * (x[c] - mu[i]) / sd[i] for i, c in enumerate(cols)) for x in X]
    m = max(z)
    e = [_math.exp(v - m) for v in z]
    tot = sum(e)
    rows = []
    for r, f, p in zip(runners, raw, e):
        rows.append({"trap": int(r["trap"]), "dog_id": r.get("dog_id"), "name": r.get("name"),
                     "t": f["t_best"], "prob": p / tot, "total": round(p / tot, 4)})
    rows.sort(key=lambda x: (-x["total"], x["trap"]))
    return rows


def v3_params():
    global _V3
    if _V3 is None and _os.path.exists(V3_PATH):
        with open(V3_PATH) as f:
            _V3 = _json.load(f)
    return _V3


def score_race_v4(race, runners, race_dt, stats):
    """Model v4 (model_v4.py / model_v4.json): boosted trees on the v3 columns plus dog details."""
    import model_v4
    X, raw = design(race, runners, race_dt, stats)
    probs = model_v4.score(race, runners, race_dt, X, stats.get("dogs") or {})
    rows = []
    for r, f, p in zip(runners, raw, probs):
        rows.append({"trap": int(r["trap"]), "dog_id": r.get("dog_id"), "name": r.get("name"),
                     "t": f["t_best"], "prob": p, "total": round(p, 4)})
    rows.sort(key=lambda x: (-x["total"], x["trap"]))
    return rows


def pick(race, runners, race_dt, stats):
    """The newest trained model: v4 (model_v4.json), else v3, else v2, else v1."""
    try:
        import model_v4
        if model_v4.params():
            return score_race_v4(race, runners, race_dt, stats), "v4"
    except Exception as e:  # never stop the day's picks: fall back to v3
        # the error's type only: the job's logs are public, and its message could name a dog
        print("  ! model v4 failed (%s), using v3" % type(e).__name__)
    params = v3_params()
    if params:
        return score_race_v2(race, runners, race_dt, stats, params), "v3"
    params = v2_params()
    if params:
        return score_race_v2(race, runners, race_dt, stats, params), "v2"
    return score_race(race, runners), MODEL_VERSION
