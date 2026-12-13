"""Test harness for bet rules on walk-forward (out-of-sample) predictions. Units only.
DEV = Sept 2020 - Apr 2024 (choose rules here), HOLD = May 2024 - Dec 2026 (judge here only).
"""
import numpy as np
import pandas as pd

import paths

DB = str(paths.DB)
COMM = 0.05
BANDS = [1, 2, 3, 5, 8, 13, 21, 34, 1001]
SHADE = np.array([-0.118, -0.11, -0.129, -0.182, -0.209, -0.265, -0.318, -0.657])


def bookie_early(mwap):
    c = pd.cut(mwap, BANDS, labels=False).fillna(0).astype(int)
    return 1 + (mwap - 1) * np.exp(SHADE[c])


def harville_place(df, k_col="places", sims=3000):
    """P(top-k finish) per runner from normalised win probs (Harville/Plackett-Luce, via Gumbel sampling)."""
    out = np.zeros(len(df))
    rng = np.random.default_rng(0)
    for rid, idx in df.groupby("race_id").indices.items():
        p = df.p.values[idx]; k = int(df[k_col].values[idx][0]); n = len(p)
        if k <= 0:
            continue
        if n <= k:
            out[idx] = 1.0; continue
        g = rng.gumbel(size=(sims, n)) + np.log(np.clip(p, 1e-9, 1))
        top = np.argpartition(-g, k - 1, axis=1)[:, :k]
        out[idx] = np.bincount(top.ravel(), minlength=n) / sims
    return out


def ew_terms(field, handicap):
    """bet365 standard UK each-way terms -> (places, fraction)"""
    places = np.where(field <= 4, 0, np.where(field <= 7, 2, 3))
    frac = np.where(field <= 7, 0.25, 0.2)
    h = handicap == 1
    places = np.where(h & (field >= 12) & (field <= 15), 3, places)
    frac = np.where(h & (field >= 12), 0.25, frac)
    places = np.where(h & (field >= 16), 4, places)
    return places, frac


def load(tag="v4free"):
    O = pd.read_parquet(f"{DB}/oos_{tag}.parquet")
    O = O[O.mkt_p.notna() & O.mwap.notna() & O.bsp.notna() & O.sp.notna()].copy()
    O["n_in"] = O.groupby("race_id").race_id.transform("size")
    O = O[O.n_in == O.field]                        # complete races only
    O["season"] = np.where(O.dt.dt.month >= 5, O.dt.dt.year, O.dt.dt.year - 1)
    O["DEV"] = O.dt < "2024-05-01"
    O["bk"] = bookie_early(O.mwap)
    O["bog"] = np.maximum(O.bk, O.sp)
    O["edge"] = O.p * O.mwap - 1
    O["edge_bk"] = O.p * O.bk - 1                   # edge vs the (estimated) bookie early price
    O["fair"] = 1 / O.p
    O["mrank"] = O.groupby("race_id").mkt_p.rank(ascending=False, method="first")
    O["prank"] = O.groupby("race_id").p.rank(ascending=False, method="first")
    O["places"], O["ewfrac"] = ew_terms(O.field.values, O.handicap.values)
    O["placed"] = (O.pos.fillna(99) <= O.places).astype(int)
    return O


def win_pl(d, price, exch):
    w = d.win == 1
    return np.where(w, (d[price] - 1) * ((1 - COMM) if exch else 1), -1.0)


def ew_pl(d, price):
    """each-way: 1u win + 1u place (2u staked) at bookie price col, standard terms"""
    win = np.where(d.win == 1, d[price] - 1, -1.0)
    plc = np.where(d.placed == 1, (d[price] - 1) * d.ewfrac, -1.0)
    plc = np.where(d.places == 0, 0.0, plc)          # no place part when win-only
    return win + plc


def lay_pl(d):
    """lay 1u stake at BSP: lose (bsp-1) if it wins, win 1u less commission otherwise"""
    return np.where(d.win == 1, -(d.bsp - 1), 1 * (1 - COMM))


def summary(B, pl_cols=("BSP", "BOG", "SP")):
    r = dict(bets=len(B), winners=int(B.win.sum()))
    for c in pl_cols:
        r[c] = round(float(B[c].sum()), 1)
    return r


def by_season(B, col="BOG"):
    return B.groupby("season")[col].sum().round(1).to_dict()


def worst_run(B, col="BOG"):
    c = B.sort_values("dt")[col].cumsum().values
    return round(float((np.maximum.accumulate(c) - c).max()), 1) if len(c) else 0.0
