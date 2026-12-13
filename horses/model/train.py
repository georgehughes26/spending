#!/usr/bin/env python3
"""
Walk-forward form-only model (never sees a price).
  python train.py --step 3 --tag v1        # retrain every 3 months (fast)
  python train.py --step 1 --seeds 5 --tag final
Saves out-of-sample predictions to db/oos_<tag>.parquet
"""
import argparse, json, time
from pathlib import Path
import numpy as np
import pandas as pd
import lightgbm as lgb

import paths

DB = paths.DB

EXCLUDE = {
    # ids / text
    "race_id", "horse_id", "horse", "status", "casualty", "trainer_id", "trainer", "jockey_id", "jockey", "owner",
    "foaled", "sp_frac", "comment", "medication", "headgear", "hg_l1", "jockey_l1", "trainer_l1", "rtype_l1",
    "dt", "off_time", "time", "course", "going_code", "age_band", "ord", "date",
    # outcomes of THIS race
    "pos", "inc", "btn", "btn_c", "win", "placed", "completed", "fell_ur", "fell", "pu", "posn", "fig", "spd",
    "race_std", "_std_in", "w_dev", "win_time_s", "fav", "sp",
    "c_err", "c_bad_err", "c_led", "c_prom", "c_held", "c_keen", "c_stay", "c_weak", "c_trouble", "c_easy",
    "c_outpaced",
    # market (kept out of the form model)
    "event_id", "selection_id", "bsp", "ppwap", "morningwap", "ppmax", "ppmin", "ipmax", "ipmin",
    "morningtradedvol", "pptradedvol", "iptradedvol", "win_lose", "event_name", "menu_hint", "hm_bf", "dt_bf",
    "mwap", "mkt_p_raw", "mkt_p", "mkt_book", "mkt_cover", "bsp_p_raw", "bsp_p",
}
CATS = {"rtype": ["CHASE", "HURDLE", "NHF", "HUNT"], "sex": None, "course": None}

PARAMS = dict(objective="binary", learning_rate=0.03, num_leaves=63, min_data_in_leaf=200,
              feature_fraction=0.5, bagging_fraction=0.8, bagging_freq=1, lambda_l2=10.0,
              max_bin=255, verbose=-1, num_threads=2)


def load(U=None):
    """features.parquet (or the features frame given) ready for the models."""
    if U is None:
        U = pd.read_parquet(DB / "features.parquet")
    for c in CATS:
        U[c] = U[c].astype("category")
    U["rtype_l1"] = U["rtype_l1"].map({"CHASE": 0, "HURDLE": 1, "NHF": 2, "HUNT": 3})
    U["rtype_l1c"] = U["rtype_l1"]
    U["has_hg"] = (U.headgear.fillna("").str.len() > 0).astype(int)
    U["handicap"] = U.handicap.astype(int)
    for b in ["novice", "beginners", "maiden", "mares", "juvenile", "conditional", "amateur", "selling"]:
        U[b] = U[b].astype(int)
    U["ym"] = U.dt.dt.year * 100 + U.dt.dt.month
    return U


def feat_cols(U):
    cols = []
    for c in U.columns:
        if c in EXCLUDE or c == "ym":
            continue
        if c in CATS or pd.api.types.is_numeric_dtype(U[c]) or pd.api.types.is_bool_dtype(U[c]):
            cols.append(c)
    return cols


def ds(d, F, offset):
    return lgb.Dataset(d[F], d.win, init_score=(d.mkt_logit.values if offset else None))


def norm_race(df, col):
    return df[col] / df.groupby("race_id")[col].transform("sum")


NOVOL = False
MKT_FEATS = ["mkt_p", "mkt_logit", "mkt_rk", "mkt_book", "mkt_lvol", "mkt_volshare", "mwap"]


def add_mkt(U):
    U = U[U.mkt_cover == 1].copy()          # races where every runner had a morning price
    U["mkt_logit"] = np.log(U.mkt_p / (1 - U.mkt_p))
    U["mkt_rk"] = U.groupby("race_id").mkt_p.rank(ascending=False, method="min")
    U["mkt_lvol"] = np.log1p(U.morningtradedvol)
    U["mkt_volshare"] = U.morningtradedvol / U.groupby("race_id").morningtradedvol.transform("sum")
    return U


def run(step=3, seeds=1, tag="v1", start=202009, end=202612, warm=201811, rounds=None, offset=False):
    U = load()
    F = feat_cols(U)
    if offset:
        U = add_mkt(U)
        F = F + ([f for f in MKT_FEATS if f not in ("mkt_lvol", "mkt_volshare")] if NOVOL else MKT_FEATS)
    print(len(F), "features", flush=True)
    U = U[U.ym >= warm].copy()
    months = sorted(m for m in U.ym.unique() if start <= m <= end)
    blocks = [months[i:i + step] for i in range(0, len(months), step)]
    outs = []
    t0 = time.time()
    for blk in blocks:
        tr = U[U.ym < blk[0]]
        te = U[U.ym.isin(blk)]
        if te.empty:
            continue
        # time-based validation slice: last 3 months of training for early stopping round count
        if rounds is None:
            vcut = sorted(tr.ym.unique())[-3]
            a, b = tr[tr.ym < vcut], tr[tr.ym >= vcut]
            m = lgb.train(PARAMS, ds(a, F, offset), 3000, valid_sets=[ds(b, F, offset)],
                          callbacks=[lgb.early_stopping(100, verbose=False)])
            nr = max(int(m.best_iteration * 1.1) + 10, 60)
        else:
            nr = rounds
        pred = np.zeros(len(te))
        for s in range(seeds):
            p = dict(PARAMS, seed=17 + s, bagging_seed=17 + s, feature_fraction_seed=17 + s)
            m = lgb.train(p, ds(tr, F, offset), nr)
            if offset:
                pred += 1 / (1 + np.exp(-(m.predict(te[F], raw_score=True) + te.mkt_logit.values))) / seeds
            else:
                pred += m.predict(te[F]) / seeds
        o = te[["race_id", "horse_id", "ym", "dt", "win", "pos", "sp", "bsp", "mwap", "mkt_p", "bsp_p",
                "morningtradedvol", "field", "rtype", "handicap", "race_class", "h_runs", "grade"]].copy()
        o["raw"] = pred
        o["p"] = norm_race(o, "raw")
        outs.append(o)
        ll_m = -np.mean(np.log(np.clip(o.p[o.win == 1], 1e-6, 1)))
        print(f"{blk[0]}-{blk[-1]}  train {len(tr):>6}  test races {o.race_id.nunique():>4}  rounds {nr:>4}  "
              f"winner logloss model {ll_m:.4f}  [{time.time() - t0:.0f}s]", flush=True)
    O = pd.concat(outs)
    O.to_parquet(DB / f"oos_{tag}.parquet")
    # feature importance from last model
    imp = pd.Series(m.feature_importance("gain"), index=F).sort_values(ascending=False)
    imp.to_csv(DB / f"imp_{tag}.csv")
    return O


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--step", type=int, default=3)
    ap.add_argument("--seeds", type=int, default=1)
    ap.add_argument("--tag", default="v1")
    ap.add_argument("--start", type=int, default=202009)
    ap.add_argument("--rounds", type=int, default=None)
    ap.add_argument("--offset", action="store_true")
    ap.add_argument("--novol", action="store_true")
    ap.add_argument("--lr", type=float, default=None)
    ap.add_argument("--leaves", type=int, default=None)
    ap.add_argument("--minleaf", type=int, default=None)
    a = ap.parse_args()
    if a.novol: NOVOL = True
    if a.lr: PARAMS["learning_rate"] = a.lr
    if a.leaves: PARAMS["num_leaves"] = a.leaves
    if a.minleaf: PARAMS["min_data_in_leaf"] = a.minleaf
    run(a.step, a.seeds, a.tag, a.start, rounds=a.rounds, offset=a.offset)
