"""Model v4 (Dec 2026): a boosted-tree model (5 averaged copies) trained with LightGBM on a year of GBGB races.
It uses the v3 form columns plus trap, field size, track, distance, grade class and dog details
(age, sex, days since a bitch's last season, sire).

This file scores races in plain Python from model_v4.json, so lightgbm does NOT need to be installed.
Bet rule (set where bets are counted): 1 unit at 40%+ win chance, 2 units at 50%+."""
import json
import math
import os
import re
from datetime import date

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model_v4.json")
_M = None


class _Tree:
    __slots__ = ("feat", "thr", "dtype", "left", "right", "leaf", "cat_b", "cat_t", "single")

    def __init__(self, kv):
        self.leaf = [float(v) for v in kv["leaf_value"].split()]
        self.single = int(kv["num_leaves"]) == 1
        if self.single:
            return
        self.feat = [int(v) for v in kv["split_feature"].split()]
        self.thr = [float(v) for v in kv["threshold"].split()]
        self.dtype = [int(v) for v in kv["decision_type"].split()]
        self.left = [int(v) for v in kv["left_child"].split()]
        self.right = [int(v) for v in kv["right_child"].split()]
        if int(kv.get("num_cat", "0")) > 0:
            self.cat_b = [int(v) for v in kv["cat_boundaries"].split()]
            self.cat_t = [int(v) for v in kv["cat_threshold"].split()]
        else:
            self.cat_b = self.cat_t = None

    def value(self, x):
        if self.single:
            return self.leaf[0]
        node = 0
        while node >= 0:
            fval = x[self.feat[node]]
            dt = self.dtype[node]
            if dt & 1:  # categorical
                go_left = False
                if not (fval != fval):
                    iv = int(fval)
                    if iv >= 0:
                        ci = int(self.thr[node])
                        lo, hi = self.cat_b[ci], self.cat_b[ci + 1]
                        word = iv // 32
                        if word < hi - lo and (self.cat_t[lo + word] >> (iv % 32)) & 1:
                            go_left = True
            else:
                missing = (dt >> 2) & 3   # 0 none, 1 zero, 2 nan
                default_left = bool(dt & 2)
                if fval != fval and missing != 2:
                    fval = 0.0
                if (missing == 1 and -1e-35 <= fval <= 1e-35) or (missing == 2 and fval != fval):
                    go_left = default_left
                else:
                    go_left = fval <= self.thr[node]
            node = self.left[node] if go_left else self.right[node]
        return self.leaf[~node]


def _parse(text):
    trees, cur = [], None
    for line in text.splitlines():
        if line.startswith("Tree="):
            cur = {}
            trees.append(cur)
        elif cur is not None and "=" in line and not line.startswith("end of trees"):
            k, v = line.split("=", 1)
            cur[k] = v
        elif line.startswith("end of trees"):
            break
    return [_Tree(t) for t in trees]


def params():
    global _M
    if _M is None and os.path.exists(PATH):
        with open(PATH) as f:
            m = json.load(f)
        m["forests"] = [_parse(t) for t in m["boosters"]]
        del m["boosters"]
        _M = m
    return _M


MON = {m: i + 1 for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split())}
SEAS = {"Ja": 1, "Fe": 2, "Mr": 3, "Ap": 4, "My": 5, "Jn": 6, "Jy": 7, "Au": 8, "Se": 9, "Oc": 10, "No": 11, "De": 12}
NAN = float("nan")


def months_old(born, dt):
    m = re.match(r"([A-Za-z]{3})-(\d{4})", born or "")
    if not m:
        return NAN
    return (int(dt[:4]) - int(m.group(2))) * 12 + int(dt[5:7]) - MON.get(m.group(1).title(), 6)


def season_days(s, dt):
    m = re.match(r"(\d{2})\.([A-Za-z]{2})\.(\d{2})", s or "")
    if not m or m.group(2) not in SEAS:
        return NAN
    try:
        d0 = date(2000 + int(m.group(3)), SEAS[m.group(2)], int(m.group(1)))
    except ValueError:
        return NAN
    return (date.fromisoformat(dt[:10]) - d0).days


def gclass(g):
    m = re.match(r"[A-Za-z]+", g or "")
    return {"A": 0, "D": 1, "S": 2, "OR": 3, "HP": 4, "B": 5, "H": 6}.get(m.group(0).upper() if m else "", 7)


def score(race, runners, race_dt, X, dogs):
    """X: the v3 column dicts from model.design (one per runner, same order).
    dogs: {normalised name: (born, sex, season, sire)}. Returns win chances that add up to 1."""
    m = params()
    from model import V3_COLS
    from db import norm
    n = len(runners)
    tr = m["tracks"].get(str(race["track_id"]), -1)
    rows = []
    for r, x in zip(runners, X):
        born, sex, season, sire = dogs.get(norm(r["name"]), ("", "", "", ""))
        sd = season_days(season, race_dt) if sex == "b" else NAN
        extra = [float(r["trap"]), float(n), float(tr), float(race["distance"] or 0), float(gclass(race.get("grade"))),
                 float(months_old(born, race_dt)), 1.0 if sex == "b" else 0.0,
                 sd if (sd == sd and 0 <= sd < 400) else NAN, float(m["sires"].get(sire, -1))]
        rows.append([float(x[c]) if x[c] is not None else NAN for c in V3_COLS] + extra)
    probs = []
    for row in rows:
        p = 0.0
        for forest in m["forests"]:
            raw = sum(t.value(row) for t in forest)
            p += 1.0 / (1.0 + math.exp(-raw))
        probs.append(p / len(m["forests"]))
    s = sum(probs)
    return [p / s for p in probs]
