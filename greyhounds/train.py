"""TRAIN: fit model v2's weights on past races and test them on later, unseen races.

    python3 train.py --train-start 2026-11-18 --test-start 2026-12-02 --end 2026-12-08

Uses the same feature code as live picks (model.design), so what is tested is what runs.
Writes model_v2.json only if asked (--save). Needs numpy and scipy (Claude runs this).
"""
import argparse
import json
from datetime import date

import numpy as np
from scipy.optimize import minimize

import db
import model


def dataset(con, start, end):
    races = con.execute("""SELECT r.* FROM races r JOIN outcomes o ON o.race_id = r.race_id
                           WHERE r.race_id LIKE 'g%' AND COALESCE(r.trial,0)=0 AND COALESCE(r.hcap,0)=0
                             AND r.race_dt >= ? AND substr(r.race_dt,1,10) <= ? ORDER BY r.race_dt""",
                        (start, end)).fetchall()
    stats_cache, out = {}, []
    for ra in races:
        field = con.execute("SELECT * FROM runs WHERE race_id=?", (ra["race_id"],)).fetchall()
        if len(field) < 4 or not any(f["pos"] == 1 for f in field):
            continue
        day = ra["race_dt"][:10]
        if day not in stats_cache:
            stats_cache[day] = db.stats_before(con, day)
        runners = [{"trap": f["trap"], "dog_id": f["dog_id"], "name": f["name"],
                    "runs": db.history_runs(con, f["dog_id"], ra["race_dt"])} for f in field]
        rc = {"track_id": ra["track_id"], "distance": ra["distance"], "grade": ra["grade"]}
        X, raw = model.design(rc, runners, ra["race_dt"], stats_cache[day])
        cov = sum(1 for f in raw if f["t_best"] is not None) / float(len(raw))
        out.append({"race": ra["race_id"], "dt": ra["race_dt"],
                    "X": np.array([[x[c] for c in model.V2_COLS] for x in X]),
                    "y": np.array([1.0 if f["pos"] == 1 else 0.0 for f in field]),
                    "dec": np.array([db.sp_decimal(f["sp"]) or np.nan for f in field]), "cov": cov})
    return out


def fit(train, lam):
    allX = np.vstack([r["X"] for r in train])
    mu, sd = allX.mean(0), allX.std(0)
    sd[sd == 0] = 1.0

    def nll(w):
        s, g = 0.0, np.zeros_like(w)
        for r in train:
            Z = (r["X"] - mu) / sd
            z = Z @ w
            p = np.exp(z - z.max()); p /= p.sum()
            y = r["y"] / r["y"].sum()
            s -= float(np.sum(y * np.log(p + 1e-12)))
            g -= Z.T @ (y - p)
        n = len(train)
        return s / n + lam * float(w @ w), g / n + 2 * lam * w

    w = minimize(nll, np.zeros(len(model.V2_COLS)), jac=True, method="L-BFGS-B").x
    return mu, sd, w


def evaluate(data, mu, sd, w, min_cov=0.5):
    n = wins = 0; pl = ll = llm = 0.0; fav_w = fav_pl = 0.0
    for r in data:
        if r["cov"] < min_cov:
            continue
        z = ((r["X"] - mu) / sd) @ w
        p = np.exp(z - z.max()); p /= p.sum()
        i = int(np.argmax(p)); y = r["y"]; dec = r["dec"]
        n += 1; wins += y[i]; pl += (dec[i] - 1 if y[i] and dec[i] == dec[i] else -1)
        ll -= np.log(p[y.argmax()] + 1e-12)
        imp = np.where(dec == dec, 1 / np.nan_to_num(dec, nan=1e9), 1e-9); imp /= imp.sum()
        llm -= np.log(imp[y.argmax()] + 1e-12)
        f = int(np.argmax(imp)); fav_w += y[f]; fav_pl += (dec[f] - 1 if y[f] else -1)
    return {"races": n, "strike": round(100 * wins / n, 1), "roi": round(100 * pl / n, 1),
            "logloss": round(ll / n, 4), "market_logloss": round(llm / n, 4),
            "fav_strike": round(100 * fav_w / n, 1), "fav_roi": round(100 * fav_pl / n, 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train-start", required=True)
    ap.add_argument("--test-start", required=True)
    ap.add_argument("--end", default=date.today().isoformat())
    ap.add_argument("--lam", type=float, default=3e-3)
    ap.add_argument("--save", action="store_true", help="refit on all data and write model_v2.json")
    args = ap.parse_args()
    con = db.connect()
    data = dataset(con, args.train_start, args.end)
    train = [r for r in data if r["dt"] < args.test_start]
    test = [r for r in data if r["dt"] >= args.test_start]
    print("train races %d, test races %d" % (len(train), len(test)))
    mu, sd, w = fit(train, args.lam)
    print("TRAIN", evaluate(train, mu, sd, w))
    res = evaluate(test, mu, sd, w)
    print("TEST ", res)
    for c, v in sorted(zip(model.V2_COLS, w), key=lambda t: -abs(t[1])):
        print("   %-13s %+.3f" % (c, v))
    if args.save:
        mu, sd, w = fit(data, args.lam)  # final weights use every race
        with open(model.V2_PATH, "w") as f:
            json.dump({"cols": model.V2_COLS, "mu": list(mu), "sd": list(sd), "w": list(w), "lam": args.lam,
                       "trained": "%s to %s" % (args.train_start, args.end), "out_of_sample_test": res}, f, indent=1)
        print("saved", model.V2_PATH)


if __name__ == "__main__":
    main()
