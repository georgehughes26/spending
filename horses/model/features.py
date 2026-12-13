#!/usr/bin/env python3
"""
Build per-runner features using ONLY information from earlier dates.
Output: db/features.parquet (one row per runner that ran).
(From ~/horses/live/features.py: the same steps as a function, build(R, U), so the live scoring can add
today's cards first. Races on a `live` date are kept although they have no result yet. One fix: a stable sort
for the speed standards, below.)
"""
import re
from pathlib import Path
import numpy as np
import pandas as pd
import paths

DB = paths.DB


def build(R, U, live=()):
    """races + runners_bf -> features. `live`: dates (Timestamps) whose races are scored before they're run."""
    R = R.copy()
    U = U.drop(columns=["dt"], errors="ignore")
    live = pd.to_datetime(pd.Series(list(live), dtype="object"))

    R["dt"] = pd.to_datetime(R.date)
    R = R[R.rtype != "OTHER"].copy()
    U = U.merge(R[["race_id", "dt", "off_time", "time", "course", "dist_f", "going_code", "rtype", "race_class",
                   "handicap", "grade", "novice", "beginners", "maiden", "mares", "juvenile", "conditional",
                   "amateur", "selling", "prize1", "runners", "win_time_s", "age_band"]], on="race_id")
    U = U[U.status == "RUNNER"].copy()
    U["jockey_id"] = U.jockey_id.fillna(-1)
    U = U.drop_duplicates(["race_id", "horse_id"])
    # drop ghost duplicate races (listed twice by the source; the copy has no result)
    has_w = U.groupby("race_id").pos.transform(lambda x: (x == 1).any())
    U = U[has_w | U.dt.isin(live)].copy()  # live days' races have no result yet
    U["ord"] = U.dt.values.astype("datetime64[D]").astype(np.int64)
    U = U.sort_values(["dt", "time", "race_id", "cloth"]).reset_index(drop=True)

    GOING = {"HVY": 6, "HY": 6, "SFT": 5, "S": 5, "YS": 4.5, "GS": 4, "GD": 3, "G": 3, "GF": 2, "FM": 1,
             "STD": 3, "SLW": 4, "STS": 3.5}
    U["going_n"] = U.going_code.map(GOING)
    # fallback from going text
    gtxt = U.going_code.isna()
    if gtxt.any():
        pass

    # ---------- outcome-derived fields for each run (used only as history) ----------
    U["win"] = (U.pos == 1).astype(int)
    U["placed"] = (U.pos.fillna(99) <= 3).astype(int)
    U["completed"] = U.pos.notna().astype(int)
    U["fell_ur"] = U.casualty.isin(["Fell", "UnseatedRider", "BroughtDown", "SlippedUp"]).astype(int)
    U["fell"] = U.casualty.isin(["Fell", "UnseatedRider"]).astype(int)
    U["pu"] = (U.casualty == "PulledUp").astype(int)
    U["btn_c"] = U.btn.clip(upper=40)
    U["posn"] = U.pos / U.runners  # normalised finishing position
    U["wt_c"] = U.wt - U.claim.fillna(0)

    c = U.comment.fillna("").str.lower()
    U["c_err"] = c.str.count(r"mistake|blunder|hit \w|not fluent|awkward|pecked|jumped (?:left|right)|slow \d|untidy|clumsy")
    U["c_bad_err"] = c.str.count(r"blunder|bad mistake|serious mistake|pecked")
    U["c_led"] = c.str.contains(r"\bled\b|made all|made most|disputed lead|soon led").astype(int)
    U["c_prom"] = c.str.contains(r"prominent|tracked lead|chased lead|pressed lead|close up|handy").astype(int)
    U["c_held"] = c.str.contains(r"held up|in rear|towards rear|behind").astype(int)
    U["c_keen"] = c.str.contains(r"keen|pulled hard|took a strong hold").astype(int)
    U["c_stay"] = c.str.contains(r"stayed on|kept on|ran on|plugged on").astype(int)
    U["c_weak"] = c.str.contains(r"weakened|tired|no extra|faded|beaten").astype(int)
    U["c_trouble"] = c.str.contains(r"hampered|bumped|squeezed|short of room|not clear run|interfered|carried").astype(int)
    U["c_easy"] = c.str.contains(r"easily|readily|comfortably|impressive|cosily").astype(int)
    U["c_outpaced"] = c.str.contains(r"outpaced").astype(int)
    U["ws"] = U.medication.fillna("").str.contains("WS").astype(int)

    # ---------- performance figure (lbs) for each run ----------
    lpl = (32.0 / U.dist_f.clip(14, 36)).astype(float)   # lbs per length, ~2 at 2m, ~1.3 at 3m
    U["lpl"] = lpl
    top_wt = U.groupby("race_id").wt_c.transform("max")
    raw = U.or_ + lpl * U.btn_c - (U.wt_c - top_wt)          # implied race standard from each rated finisher
    # use rated finishers in first half of field
    half = U.pos <= (U.runners / 2).clip(lower=3)
    U["_std_in"] = raw.where(U.or_.notna() & U.pos.notna() & half)
    std = U.groupby("race_id")._std_in.transform("median")
    nstd = U.groupby("race_id")._std_in.transform("count")
    std = std.where(nstd >= 2)
    U["fig"] = std - lpl * U.btn_c + (U.wt_c - top_wt)
    U.loc[U.pos.isna(), "fig"] = np.nan
    U["race_std"] = std

    # ---------- speed figure (lbs) from times ----------
    # standard time per course/type/approx distance from winning times, going allowance per meeting-day
    wt_ = U[U.pos == 1].drop_duplicates("race_id")[["race_id", "course", "rtype", "dist_f", "win_time_s", "dt", "going_n"]].dropna(subset=["win_time_s"])
    wt_ = wt_[(wt_.win_time_s > 150) & (wt_.win_time_s < 900)]
    wt_["dkey"] = (wt_.dist_f * 2).round() / 2
    wt_["spf"] = wt_.win_time_s / wt_.dist_f
    # standard = median of PRIOR winning times only (strictly earlier dates) -> no future information
    # stable: same-day races keep their order, so past figures don't move when later days are added (the research
    # version's default sort changed about 11,000 of 254,000, by up to 55 lbs, when one day was added)
    wt_ = wt_.sort_values("dt", kind="stable")
    gk = wt_.groupby(["course", "rtype", "dkey"]).spf
    wt_["spf_std"] = gk.transform(lambda x: x.expanding().median().shift(1))
    wt_["std_n"] = gk.cumcount()
    # same-day races at same course/key share the shift problem only if two races on one day; acceptable
    wt_ = wt_[wt_.std_n >= 8]
    wt_["dev"] = wt_.spf - wt_.spf_std
    wt_ = wt_[wt_.dev.abs() < 2.0]
    allow = wt_.groupby(["course", "dt"]).dev.median().rename("allow")
    wt_ = wt_.join(allow, on=["course", "dt"])
    wt_["w_dev"] = (wt_.dev - wt_.allow) * wt_.dist_f      # seconds vs standard after going allowance
    U = U.merge(wt_[["race_id", "w_dev"]], on="race_id", how="left")
    sec_per_len = 0.22
    U["spd"] = -(U.w_dev + U.btn_c * sec_per_len) / sec_per_len * U.lpl + (U.wt_c - 154)
    U.loc[U.pos.isna() | (U.btn_c > 30), "spd"] = np.nan
    U["spd"] = U.spd.clip(-120, 160)

    # ---------- horse history features (prior runs only) ----------
    U = U.sort_values(["horse_id", "ord", "time"]).reset_index(drop=True)
    g = U.groupby("horse_id", sort=False)


    def prev(col, k=1):
        return g[col].shift(k)


    U["h_runs"] = g.cumcount()
    U["days_since"] = U.ord - prev("ord")
    U["days_since2"] = prev("ord") - prev("ord", 2)
    for k in (1, 2, 3):
        U[f"fig_l{k}"] = prev("fig", k)
        U[f"posn_l{k}"] = prev("posn", k)
        U[f"btn_l{k}"] = prev("btn_c", k)
        U[f"spd_l{k}"] = prev("spd", k)
    U["fig_best3"] = U[["fig_l1", "fig_l2", "fig_l3"]].max(axis=1)
    U["fig_mean3"] = U[["fig_l1", "fig_l2", "fig_l3"]].mean(axis=1)
    U["spd_best3"] = U[["spd_l1", "spd_l2", "spd_l3"]].max(axis=1)
    U["spd_mean3"] = U[["spd_l1", "spd_l2", "spd_l3"]].mean(axis=1)


    def expanding_prior(col, fn):
        s = g[col].shift(1)
        return s.groupby(U.horse_id).transform(lambda x: getattr(x.expanding(), fn)())


    # rolling over last 6 prior runs
    def roll_prior(col, n, fn):
        s = g[col].shift(1)
        return getattr(s.groupby(U.horse_id).rolling(n, min_periods=1), fn)().reset_index(level=0, drop=True)


    U["fig_best6"] = roll_prior("fig", 6, "max")
    U["fig_best_all"] = expanding_prior("fig", "max")
    U["spd_best6"] = roll_prior("spd", 6, "max")
    U["h_wins"] = g.win.cumsum() - U.win
    U["h_places"] = g.placed.cumsum() - U.placed
    U["h_fell"] = g.fell.cumsum() - U.fell
    U["h_pu"] = g.pu.cumsum() - U.pu
    U["h_err6"] = roll_prior("c_err", 6, "sum")
    U["h_bad_err6"] = roll_prior("c_bad_err", 6, "sum")
    U["h_led6"] = roll_prior("c_led", 6, "mean")
    U["h_prom6"] = roll_prior("c_prom", 6, "mean")
    U["h_held6"] = roll_prior("c_held", 6, "mean")
    U["h_keen6"] = roll_prior("c_keen", 6, "mean")
    U["h_stay6"] = roll_prior("c_stay", 6, "mean")
    U["h_weak6"] = roll_prior("c_weak", 6, "mean")
    U["h_fellur6"] = roll_prior("fell_ur", 6, "sum")
    U["h_pu6"] = roll_prior("pu", 6, "sum")
    for col in ["c_err", "c_led", "c_prom", "c_held", "c_stay", "c_weak", "c_trouble", "c_easy", "c_outpaced", "pu", "fell_ur", "win", "placed"]:
        U[f"{col}_l1"] = prev(col)
    U["or_l1"] = prev("or_")
    U["or_chg"] = U.or_ - U.or_l1
    U["wt_l1"] = prev("wt_c")
    U["wt_chg"] = U.wt_c - U.wt_l1
    U["class_l1"] = prev("race_class")
    U["class_chg"] = U.race_class - U.class_l1
    U["prize_l1"] = prev("prize1")
    U["prize_ratio"] = np.log1p(U.prize1) - np.log1p(U.prize_l1)
    U["dist_l1"] = prev("dist_f")
    U["dist_chg"] = U.dist_f - U.dist_l1
    U["going_l1"] = prev("going_n")
    U["going_chg"] = U.going_n - U.going_l1
    U["rtype_l1"] = prev("rtype")
    U["hg_l1"] = prev("headgear")
    U["hg_change"] = (U.headgear.fillna("") != U.hg_l1.fillna("")).astype(int).where(U.h_runs > 0)
    U["jockey_l1"] = prev("jockey_id")
    U["jockey_change"] = (U.jockey_id != U.jockey_l1).astype(int).where(U.h_runs > 0)
    U["trainer_l1"] = prev("trainer_id")
    U["trainer_change"] = (U.trainer_id != U.trainer_l1).astype(int).where(U.h_runs > 0)
    U["ws_first"] = ((U.ws == 1) & (g.ws.cumsum() - U.ws == 0)).astype(int)
    U["is_chase"] = (U.rtype.isin(["CHASE", "HUNT"])).astype(int)
    U["h_chase_runs"] = g.is_chase.cumsum() - U.is_chase
    U["chase_debut"] = ((U.is_chase == 1) & (U.h_chase_runs == 0)).astype(int)
    U["h_hdl_runs"] = (U.rtype == "HURDLE").astype(int).groupby(U.horse_id).cumsum() - (U.rtype == "HURDLE").astype(int)
    U["is_hcap"] = U.handicap.astype(int)
    U["h_hcap_runs"] = g.is_hcap.cumsum() - U.is_hcap
    U["hcap_debut"] = ((U.is_hcap == 1) & (U.h_hcap_runs == 0)).astype(int)
    U["season_first"] = (U.days_since > 120).astype(int).where(U.h_runs > 0)

    # same race-type figures
    U["fig_same_type"] = np.nan
    for t in ["CHASE", "HURDLE"]:
        m = U.rtype == t
        s = U.fig.where(m)
        best = s.groupby(U.horse_id).transform(lambda x: x.shift(1).expanding().max())
        U.loc[m, "fig_same_type"] = best[m]

    # course / distance / going suitability (prior)
    def prior_group_stat(keys, col, fn="mean"):
        k = U[keys].astype(str).agg("|".join, axis=1) if isinstance(keys, list) else U[keys].astype(str)
        s = U[col]
        cs = s.groupby([U.horse_id, k]).cumsum() - s
        cn = s.groupby([U.horse_id, k]).cumcount()
        return cs, cn


    U["course_wins"], U["course_runs"] = prior_group_stat("course", "win")
    U["dband"] = pd.cut(U.dist_f, [0, 17.5, 20.5, 23.5, 26.5, 99], labels=False)
    U["dband_wins"], U["dband_runs"] = prior_group_stat("dband", "win")
    U["gband"] = pd.cut(U.going_n, [0, 2.5, 3.5, 4.6, 99], labels=False)
    U["gband_wins"], U["gband_runs"] = prior_group_stat("gband", "win")
    fs = U.fig.fillna(0); fc = U.fig.notna().astype(int)
    for band in ["dband", "gband"]:
        s1 = fs.groupby([U.horse_id, U[band]]).cumsum() - fs
        n1 = fc.groupby([U.horse_id, U[band]]).cumsum() - fc
        U[f"fig_mean_{band}"] = (s1 / n1).where(n1 > 0)
    # stamina: best figure achieved at >= today's distance - 1f
    U["max_dist_placed"] = U.dist_f.where(U.placed == 1).groupby(U.horse_id).transform(lambda x: x.shift(1).expanding().max())
    U["stays"] = (U.dist_f - U.max_dist_placed)

    # ---------- today vs history ----------
    U["or_vs_best3"] = U.fig_best3 - U.or_
    U["or_vs_best6"] = U.fig_best6 - U.or_
    U["or_vs_last"] = U.fig_l1 - U.or_
    U["rating_proxy"] = U.or_.fillna(U.fig_mean3)

    # ---------- trainer / jockey form (strictly prior days) ----------
    def person_form(idcol, windows=(14, 30, 365), extra_key=None, prefix=None):
        prefix = prefix or idcol.replace("_id", "")
        keys = [idcol] + ([extra_key] if extra_key else [])
        d = U.groupby(keys + ["dt"]).agg(n=("win", "size"), w=("win", "sum"), p=("placed", "sum")).reset_index()
        d = d.sort_values(keys + ["dt"])
        out = []
        for w in windows:
            r = (d.set_index("dt").groupby(keys)[["n", "w", "p"]]
                 .rolling(f"{w}D", closed="left").sum().reset_index())
            r = r.rename(columns={"n": f"{prefix}_n{w}", "w": f"{prefix}_w{w}", "p": f"{prefix}_p{w}"})
            out.append(r.set_index(keys + ["dt"]))
        res = pd.concat(out, axis=1).reset_index()
        return res


    tf = person_form("trainer_id")
    U = U.merge(tf, on=["trainer_id", "dt"], how="left")
    jf = person_form("jockey_id")
    U = U.merge(jf, on=["jockey_id", "dt"], how="left")
    tjf = person_form("trainer_id", windows=(365,), extra_key="jockey_id", prefix="tj")
    U = U.merge(tjf, on=["trainer_id", "jockey_id", "dt"], how="left")
    tcf = person_form("trainer_id", windows=(730,), extra_key="course", prefix="tc")
    U = U.merge(tcf, on=["trainer_id", "course", "dt"], how="left")
    ttf = person_form("trainer_id", windows=(365,), extra_key="rtype", prefix="tt")
    U = U.merge(ttf, on=["trainer_id", "rtype", "dt"], how="left")


    def sr(w, n, k=5, base=0.11):
        return (w.fillna(0) + k * base) / (n.fillna(0) + k)


    for p, ws in [("trainer", (14, 30, 365)), ("jockey", (14, 30, 365)), ("tj", (365,)), ("tc", (730,)), ("tt", (365,))]:
        for w in ws:
            U[f"{p}_sr{w}"] = sr(U[f"{p}_w{w}"], U[f"{p}_n{w}"])
            U[f"{p}_pr{w}"] = sr(U[f"{p}_p{w}"], U[f"{p}_n{w}"], base=0.33)
    # jockey upgrade vs last ride's jockey
    jsr = U[["jockey_id", "dt", "jockey_sr365"]].drop_duplicates(["jockey_id", "dt"])
    U["jockey_sr_l1"] = np.nan  # approximate using previous run's jockey sr at that time
    U = U.sort_values(["horse_id", "ord", "time"]).reset_index(drop=True)
    U["jockey_sr_l1"] = U.groupby("horse_id").jockey_sr365.shift(1)
    U["jockey_upgrade"] = U.jockey_sr365 - U.jockey_sr_l1

    # ---------- race-relative features ----------
    rel_cols = ["rating_proxy", "or_", "fig_l1", "fig_best3", "fig_mean3", "fig_best6", "fig_best_all", "spd_best3",
                "spd_l1", "spd_best6", "or_vs_best3", "or_vs_best6", "trainer_sr30", "trainer_sr365", "jockey_sr365",
                "fig_same_type", "wt_c", "h_wins", "tj_sr365", "fig_mean_dband", "fig_mean_gband"]
    gr = U.groupby("race_id")
    for col in rel_cols:
        U[f"{col}_dmax"] = U[col] - gr[col].transform("max")
        U[f"{col}_rk"] = gr[col].rank(ascending=False, method="min")
        U[f"{col}_dmean"] = U[col] - gr[col].transform("mean")
    U["field"] = gr.horse_id.transform("size")
    U["month"] = U.dt.dt.month
    U["age_rel"] = U.age - gr.age.transform("mean")

    # ---------- market (only for stage-2 / betting, never in form model) ----------
    U["mwap"] = U.morningwap.where(U.morningwap > 1.0)
    U["mkt_p_raw"] = 1 / U.mwap
    U["mkt_p"] = U.mkt_p_raw / gr.mkt_p_raw.transform("sum")
    U["mkt_book"] = gr.mkt_p_raw.transform("sum")
    U["mkt_cover"] = gr.mwap.transform("count") / U.field
    U["bsp_p_raw"] = 1 / U.bsp
    U["bsp_p"] = U.bsp_p_raw / gr.bsp_p_raw.transform("sum")

    return U


if __name__ == "__main__":
    U = build(pd.read_parquet(DB / "races.parquet"), pd.read_parquet(DB / "runners_bf.parquet"))
    U.to_parquet(DB / "features.parquet")
    print(U.shape)
    print(U[["fig", "spd", "fig_l1", "or_vs_best3", "trainer_sr30", "days_since"]].describe().T)
