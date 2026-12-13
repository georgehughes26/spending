"""The model's fit, predict and bet rule: live_ew.py's maths split in two, so the monthly job can train and save
the models and the daily picks only load them (HORSES_SPEC.md, Phase 2).

    win model    LightGBM from the market (init_score = logit of the Betfair chance), 3 seeds, p normalised per race
    place model  same, target "placed under bet365 standard each-way terms", offset the market's Harville place
                 chance, 2 seeds -> pp_model
    ppa          (pp_model + calibrated Harville place chance from p) / 2
    ev           p*(P-1) - (1-p) + ppa*(P-1)*frac - (1-ppa), for 1u win + 1u place at bet365's price P
"""
import json

import numpy as np
import pandas as pd
import lightgbm as lgb

import lab
import train

WIN_SEEDS = (17, 18, 19)
PLACE_SEEDS = (31, 32)
CALIB = (0.81743723, -0.12780593)        # Harville place chance -> calibrated (logistic fit in the research)
FIRST_YM = 201811                        # training starts here, as live_ew
LO, HI = 2.0, 12.0                       # Betfair price range for a pick
BIG_EV = 0.2                             # above this: 2u each-way, else 1u
PARAMS = dict(train.PARAMS, learning_rate=0.02, num_leaves=15, min_data_in_leaf=1000)
NO_VOLUME = ("mkt_lvol", "mkt_volshare")  # the free delayed Betfair key shows no matched volume


def lg(x):
    x = np.clip(x, 1e-4, 1 - 1e-4)
    return np.log(x / (1 - x))


def win_features(U):
    """The win model's columns, from a train.load()ed frame (before add_mkt), as live_ew."""
    return train.feat_cols(U) + [f for f in train.MKT_FEATS if f not in NO_VOLUME]


def place_features(fw):
    return list(fw) + ["places", "pp_mkt"]


def prepare(U):
    """train.load()ed features -> the models' frame: races with every runner priced, from FIRST_YM, standard
    each-way terms, placed, and the market's Harville place chance. Harville is a simulation whose random draws
    follow the races in the frame, so call this on the training rows and on the day's rows separately, as live_ew."""
    U = train.add_mkt(U)
    U = U[U.ym >= FIRST_YM].copy()
    U["places"], U["ewfrac"] = lab.ew_terms(U.field.values, U.handicap.values)
    U["placed"] = (U.pos.fillna(99) <= U.places).astype(int)
    tmp = U[["race_id", "places"]].copy()
    tmp["p"] = U.mkt_p.values
    U["pp_mkt"] = lab.harville_place(tmp)
    U["pp_logit"] = lg(U.pp_mkt)
    return U


def fit(trn, feats, target, offset_col, seeds, params=PARAMS):
    """Rounds by early stopping on the last 90 days, then one model per seed on everything. As live_ew."""
    mk = lambda d: lgb.Dataset(d[feats], d[target], init_score=d[offset_col].values)
    cut = trn.dt.max() - pd.Timedelta(days=90)
    a, b = trn[trn.dt <= cut], trn[trn.dt > cut]
    m = lgb.train(params, mk(a), 3000, valid_sets=[mk(b)], callbacks=[lgb.early_stopping(100, verbose=False)])
    nr = max(int(m.best_iteration * 1.1) + 10, 60)
    models = [lgb.train(dict(params, seed=s, bagging_seed=s, feature_fraction_seed=s), mk(trn), nr) for s in seeds]
    return models, nr


def predict(models, tst, feats, offset_col):
    out = np.zeros(len(tst))
    for m in models:
        out += 1 / (1 + np.exp(-(m.predict(tst[feats], raw_score=True) + tst[offset_col].values))) / len(models)
    return out


def train_all(U, fw):
    """All of a prepared frame -> (win models, place models, meta). `fw`: win_features() of the loaded frame."""
    fp = place_features(fw)
    win, nr_w = fit(U, fw, "win", "mkt_logit", WIN_SEEDS)
    up = U[U.places > 0]
    place, nr_p = fit(up, fp, "placed", "pp_logit", PLACE_SEEDS)
    meta = dict(fw=fw, fp=fp, rounds_win=nr_w, rounds_place=nr_p, win_seeds=list(WIN_SEEDS),
                place_seeds=list(PLACE_SEEDS), params=PARAMS, calib=list(CALIB), rows=int(len(U)),
                races=int(U.race_id.nunique()), trained_through=str(U.dt.max().date()))
    return win, place, meta


def score(te, win, place, fw, fp):
    """The day's prepared rows -> p, pp_model, pplace_c and ppa. As live_ew."""
    te = te.copy()
    pw = predict(win, te, fw, "mkt_logit")
    te["p"] = pw / pd.Series(pw, index=te.index).groupby(te.race_id).transform("sum")
    te["pp_model"] = np.nan
    tep = te[te.places > 0]
    if len(tep):
        te.loc[tep.index, "pp_model"] = predict(place, tep, fp, "pp_logit")
    te["pplace"] = lab.harville_place(te)
    te["pplace_c"] = 1 / (1 + np.exp(-(CALIB[0] * lg(te.pplace) + CALIB[1])))
    te["ppa"] = (te.pp_model + te.pplace_c) / 2
    return te


def ev(p, ppa, price, frac):
    """Value of 1u win + 1u place at `price` with each-way fraction `frac`, in units."""
    return p * (price - 1) - (1 - p) + ppa * (price - 1) * frac - (1 - ppa)


def is_pick(ev_, places, bf_price, price):
    """The spec's rule: each-way terms, ev > 0, Betfair price 2.0-12.0, a bet365 price to take."""
    return (places > 0) & (ev_ > 0) & (bf_price >= LO) & (bf_price <= HI) & pd.notna(price)


def stake(ev_):
    """Units each way."""
    return np.where(ev_ > BIG_EV, 2, 1)


def confidence(ev_):
    """Out of 10: a point for each 0.05 of ev, so 2u picks (ev over 0.2) are 5 and up and 0.45 or more is 10.
    In the research backtest the return per bet rose steadily with ev."""
    return np.clip(1 + np.floor(np.asarray(ev_, dtype=float) / 0.05 + 1e-9), 1, 10).astype(int)   # 0.15/0.05 is 2.999...


def save(win, place, meta, folder):
    """Boosters as LightGBM .txt files plus meta.json -> {file name: path}."""
    out = {}
    for kind, models, seeds in (("win", win, WIN_SEEDS), ("place", place, PLACE_SEEDS)):
        for m, s in zip(models, seeds):
            name = "%s_%d.txt" % (kind, s)
            m.save_model(str(folder / name))
            out[name] = folder / name
    (folder / "meta.json").write_text(json.dumps(dict(meta, files=sorted(out)), indent=1))
    out["meta.json"] = folder / "meta.json"
    return out


def load(folder):
    meta = json.loads((folder / "meta.json").read_text())
    win = [lgb.Booster(model_file=str(folder / ("win_%d.txt" % s))) for s in meta["win_seeds"]]
    place = [lgb.Booster(model_file=str(folder / ("place_%d.txt" % s))) for s in meta["place_seeds"]]
    return win, place, meta
