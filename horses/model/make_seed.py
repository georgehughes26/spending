"""Builds the history seed for Storage (model/history) from the research data, on the Mac.

    HORSES_DB=<folder> python build_db.py && HORSES_DB=<folder> python build_bf.py
    HORSES_DB=<folder> python make_seed.py 2026-12-12 <out folder>

Keeps resulted races up to and including the day given (cards for later days are dropped) and writes
races.parquet, runners_bf.parquet and days.json (seed_through) to the out folder, ready to upload by hand.
After that, horses/history.py adds each day from the files the morning job keeps.
"""
import json
import sys
from pathlib import Path

import pandas as pd

import paths

through, out = sys.argv[1], Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
R = pd.read_parquet(paths.DB / "races.parquet")
U = pd.read_parquet(paths.DB / "runners_bf.parquet")
R = R[R.date <= through].sort_values(["date", "time", "race_id"]).reset_index(drop=True)
U = U[U.race_id.isin(R.race_id)].reset_index(drop=True)
R.to_parquet(out / "races.parquet")
U.to_parquet(out / "runners_bf.parquet")
(out / "days.json").write_text(json.dumps({"seed_through": through, "days": {}}, indent=1))
for n in ("races.parquet", "runners_bf.parquet", "days.json"):
    print("%-20s %6.1f MB" % (n, (out / n).stat().st_size / 1e6))
print("%d races, %d runner rows, %s to %s" % (len(R), len(U), R.date.min(), R.date.max()))
