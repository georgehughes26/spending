#!/usr/bin/env python3
"""Score one day as if live with the each-way rule (free inputs only).
Win model (no-volume, market offset) + place model, both trained only on races BEFORE the day.
Rule: every runner with EW edge > 0 at the estimated bet365 early price, morning price 2.0-12.0.
Settles 1u win + 1u place at bet365 BOG estimate (max of early estimate and SP).
   python live_ew.py 2026-12-12
(From ~/horses/live/live_ew.py, the research reference; only the paths changed. Needs db/features.parquet.)
"""
import sys
import numpy as np, pandas as pd, lightgbm as lgb
import paths, train, lab

DAY = pd.Timestamp(sys.argv[1])
LO, HI = 2.0, 12.0
train.NOVOL = True
train.PARAMS.update(learning_rate=0.02, num_leaves=15, min_data_in_leaf=1000)
lg = lambda x: np.log(np.clip(x, 1e-4, 1 - 1e-4) / (1 - np.clip(x, 1e-4, 1 - 1e-4)))

U = train.load()
FW = train.feat_cols(U) + [f for f in train.MKT_FEATS if f not in ("mkt_lvol", "mkt_volshare")]
U = train.add_mkt(U)
U = U[(U.ym >= 201811) & (U.dt <= DAY)].copy()
U["places"], U["ewfrac"] = lab.ew_terms(U.field.values, U.handicap.values)
U["placed"] = (U.pos.fillna(99) <= U.places).astype(int)
tr, te = U[U.dt < DAY], U[U.dt == DAY].copy()
print(f"{DAY.date()}: {te.race_id.nunique()} races, {len(te)} runners with a morning price; training on {len(tr):,} runners")


def fit_predict(trn, tst, feats, target, offset_col, seeds):
    mk = lambda d: lgb.Dataset(d[feats], d[target], init_score=d[offset_col].values)
    cut = trn.dt.max() - pd.Timedelta(days=90)
    a, b = trn[trn.dt <= cut], trn[trn.dt > cut]
    m = lgb.train(train.PARAMS, mk(a), 3000, valid_sets=[mk(b)], callbacks=[lgb.early_stopping(100, verbose=False)])
    nr = max(int(m.best_iteration * 1.1) + 10, 60)
    out = np.zeros(len(tst))
    for s in seeds:
        p = dict(train.PARAMS, seed=s, bagging_seed=s, feature_fraction_seed=s)
        mm = lgb.train(p, mk(trn), nr)
        out += 1 / (1 + np.exp(-(mm.predict(tst[feats], raw_score=True) + tst[offset_col].values))) / len(seeds)
    return out


# win model
pw = fit_predict(tr, te, FW, "win", "mkt_logit", [17, 18, 19])
te["p"] = pw / pd.Series(pw, index=te.index).groupby(te.race_id).transform("sum")
# place model (market Harville place chance as the offset)
for d in (tr, te):
    tmp = d[["race_id", "places"]].copy(); tmp["p"] = d.mkt_p.values
    d["pp_mkt"] = lab.harville_place(tmp); d["pp_logit"] = lg(d.pp_mkt)
trp, tep = tr[tr.places > 0], te[te.places > 0]
FP = FW + ["places", "pp_mkt"]
te.loc[tep.index, "pp_model"] = fit_predict(trp, tep, FP, "placed", "pp_logit", [31, 32])
# Harville place chance from the win model, calibrated (DEV logistic fit)
te["pplace"] = lab.harville_place(te)
te["pplace_c"] = 1 / (1 + np.exp(-(0.81743723 * lg(te.pplace) - 0.12780593)))
te["ppa"] = (te.pp_model + te.pplace_c) / 2
# prices + EV
te["bk"] = lab.bookie_early(te.mwap)
te["bog"] = np.maximum(te.bk, te.sp)
P = te.bk
te["ev"] = te.p * (P - 1) - (1 - te.p) + te.ppa * (P - 1) * te.ewfrac - (1 - te.ppa)
te["EW_BOG"] = lab.ew_pl(te, "bog"); te["EW_SP"] = lab.ew_pl(te, "sp")
pd.to_pickle(te, paths.DB / f"live_ew_{DAY.date()}.pkl")

B = te[(te.places > 0) & (te.ev > 0) & (te.mwap >= LO) & (te.mwap <= HI)].sort_values("off" if "off" in te else "race_id")
cols = [c for c in ["off", "time", "course", "horse", "horse_name", "race_id"] if c in B.columns]
print(B[cols + ["field", "places", "mwap", "bk", "sp", "bsp", "pos", "ev", "EW_BOG"]].round(2).to_string())
print(f"\n{len(B)} bets, {int(B.win.sum())} won, {int(B.placed.sum())} placed | bet365 BOG est {B.EW_BOG.sum():+.2f}u | at SP {B.EW_SP.sum():+.2f}u")
