#!/usr/bin/env python3
"""Load Betfair BSP files and match to runners by date + off time + horse name.
(From ~/horses/live/build_bf.py: paths from paths.py, and the steps as functions so the daily refresh can
match one day's file.)"""
import glob, re
from pathlib import Path
import pandas as pd
import numpy as np
import paths

DB = paths.DB
FILES = str(paths.RAW / "raw/betfair/dwbfpricesukwin*.csv")
NUMS = ["bsp", "ppwap", "morningwap", "ppmax", "ppmin", "ipmax", "ipmin",
        "morningtradedvol", "pptradedvol", "iptradedvol", "win_lose"]


def norm(s):
    s = str(s).lower()
    s = re.sub(r"\s*\((?:[a-z]{2,3})\)\s*$", "", s)  # country suffix
    s = re.sub(r"^\d+\.\s*", "", s)                   # '1. Name'
    return re.sub(r"[^a-z0-9]", "", s)


def read_files(fs):
    dfs = []
    for f in fs:
        try:
            d = pd.read_csv(f, dtype=str)
        except Exception:
            continue
        d.columns = [c.lower() for c in d.columns]
        dfs.append(d)
    return prepare(pd.concat(dfs, ignore_index=True))


def prepare(B):
    """Betfair win-file rows (all text, lower-case columns) -> typed, with date, minutes and name key."""
    B = B.drop_duplicates(["event_id", "selection_id"]).copy()
    for c in NUMS:
        B[c] = pd.to_numeric(B[c], errors="coerce")
    dt = pd.to_datetime(B.event_dt, format="%d-%m-%Y %H:%M", errors="coerce")
    B["date"] = dt.dt.strftime("%Y-%m-%d")
    B["hm"] = dt.dt.hour * 60 + dt.dt.minute
    B = B[B.menu_hint.fillna("").str.contains(r"GB|^[A-Z]", regex=True)]
    B["key"] = B.selection_name.map(norm)
    return B


def match(R, U, B):
    """Runners (with their races) + Betfair rows -> runners_bf: each runner with the Betfair row whose time is
    nearest, by date + horse name (handles BST/GMT offsets)."""
    U = U.merge(R[["race_id", "date", "time"]], on="race_id")
    U["key"] = U.horse.map(norm)
    U["hm"] = U.time.str.slice(0, 2).astype(int) * 60 + U.time.str.slice(3, 5).astype(int)
    cand = U[["race_id", "horse_id", "date", "key", "hm"]].merge(
        B[["date", "key", "hm", "event_id", "selection_id", "bsp", "ppwap", "morningwap", "ppmax", "ppmin",
           "ipmax", "ipmin", "morningtradedvol", "pptradedvol", "iptradedvol", "win_lose", "event_name", "menu_hint"]],
        on=["date", "key"], suffixes=("", "_bf"))
    cand["dt"] = (cand.hm - cand.hm_bf).abs()
    cand = cand[cand.dt <= 75].sort_values("dt").drop_duplicates(["race_id", "horse_id"])
    M = U.merge(cand.drop(columns=["date", "key", "hm"]), on=["race_id", "horse_id"], how="left")
    return M.drop(columns=["key", "hm", "date", "time"]), cand


if __name__ == "__main__":
    B = read_files(sorted(glob.glob(FILES)))
    B.to_parquet(DB / "betfair_raw.parquet")
    print("betfair rows", len(B))
    R = pd.read_parquet(DB / "races.parquet")
    U = pd.read_parquet(DB / "runners.parquet")
    M, cand = match(R, U, B)
    print("time offset distribution", cand.dt.value_counts().head(6).to_dict())
    M.to_parquet(DB / "runners_bf.parquet")
    run = M[M.status == "RUNNER"]
    print("runners", len(run), "with BSP", run.bsp.notna().sum(), "with morning WAP", run.morningwap.notna().sum())
    yr = run.assign(y=run.race_id.map(R.set_index("race_id").date).str[:4])
    print(yr.groupby("y").apply(lambda g: f"{g.bsp.notna().mean():.3f} bsp / {g.morningwap.notna().mean():.3f} mwap", include_groups=False))
    # winner consistency check: SL pos==1 vs BF win_lose
    w = run[run.bsp.notna()]
    print("winner agreement", ((w.pos == 1) == (w.win_lose == 1)).mean())
