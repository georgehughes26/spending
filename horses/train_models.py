"""TRAIN: the monthly retrain (Phase 2 of ~/horses/HORSES_SPEC.md). Paper only.

    python horses/train_models.py

Trains the win model (3 seeds) and the place model (2 seeds) on all the history in Storage (model/history), exactly
as the research reference live_ew.py does for a day, and saves them as LightGBM .txt files with meta.json to
model/current, plus a copy in model/archive/<last day trained on>. The picks (horses/picks.py) load model/current;
nothing else trains.

Run by .github/workflows/horses-train.yml on the 1st of each month, or by hand. Needs pandas, pyarrow and lightgbm.
Takes a few minutes. Logs show counts only.
"""
import json
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "model"))
sys.path.insert(0, str(HERE))
sys.path.append(str(HERE / ".." / "greyhounds"))  # after ours: it has a history.py and settle.py too
import stored  # noqa: E402
import supa  # noqa: E402

BUCKET = "horses"
HISTORY = "model/history"


def main():
    import pandas as pd
    import features
    import score
    import train
    store = supa.store()
    work = Path(tempfile.mkdtemp())
    have = [stored.get(store, "%s/%s" % (HISTORY, n)) for n in ("races.parquet", "runners_bf.parquet")]
    if None in have:
        print("Storage has no %s yet: upload the seed first (horses/README.md)." % HISTORY)
        return 1
    t0 = time.time()
    U = features.build(pd.read_parquet(have[0]), pd.read_parquet(have[1]))
    U = train.load(U)
    fw = score.win_features(U)
    U = score.prepare(U)
    t1 = time.time()
    win, place, meta = score.train_all(U, fw)
    meta["trained_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    out = work / "models"
    out.mkdir()
    files = score.save(win, place, meta, out)
    t2 = time.time()
    # Check the saved files load and score before they replace the current ones.
    w2, p2, m2 = score.load(out)
    last = U[U.dt == U.dt.max()]
    check = score.score(last, w2, p2, m2["fw"], m2["fp"])
    if check.p.isna().any() or not (check.p.between(0, 1).all() and check.ppa.dropna().between(0, 1).all()):
        print("The new models gave bad numbers on the last day; model/current left as it was.")
        return 1
    names = sorted(n for n in files if n != "meta.json") + ["meta.json"]   # meta last
    kind = lambda n: "application/json" if n.endswith(".json") else "text/plain"
    for n in names:
        store.upload(BUCKET, "model/archive/%s/%s" % (meta["trained_through"], n), str(files[n]), kind(n))
    for n in names:
        stored.put(store, "model/current/%s" % n, files[n], kind(n))
    print("Trained on %d runners in %d races to %s; %d win and %d place rounds. Saved to model/current. "
          "[features %.0fs, training %.0fs]" % (meta["rows"], meta["races"], meta["trained_through"],
                                                 meta["rounds_win"], meta["rounds_place"], t1 - t0, t2 - t1))
    return 0


if __name__ == "__main__":
    try:
        rc = main()
    finally:
        stored.report()
    sys.exit(rc)
