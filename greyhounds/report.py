"""Scoreboard: strike rate and £1 level-stakes P/L at SP for each pick source.

    python3 report.py                 # everything
    python3 report.py --mode live
    python3 report.py --mode backtest

Sources: model (the maths), rp (Racing Post's pick), fav (the SP favourite),
claude (Claude's hand-picked Valley / top card).
Writes export/graded_picks.csv and export/summary.csv for the dashboard.
"""
import argparse
import csv
import os

import db

SOURCES = ["model", "claude", "rp", "fav"]


def graded(con, mode=None, start=None, end=None, day=None):
    q = """SELECT p.race_id, p.source, p.mode, p.trap, p.name, p.score, p.margin, p.version, p.coverage,
                  r.race_dt, r.track, r.grade, r.distance,
                  o.winner_trap, o.winner_name, o.winner_sp, o.n_winners, o.runners
           FROM picks p JOIN races r ON r.race_id = p.race_id
           JOIN outcomes o ON o.race_id = p.race_id
           WHERE NOT (p.mode = 'live' AND p.source IN ('model', 'claude', 'george') AND p.created >= r.race_dt)"""
    args = []
    if mode:
        q += " AND p.mode = ?"; args.append(mode)
    q += " AND NOT (p.mode = 'live' AND substr(r.race_dt,1,10) < ?)"; args.append(db.LIVE_START)
    if day:
        q += " AND substr(r.race_dt,1,10) = ?"; args.append(day)
    if start:
        q += " AND r.race_dt >= ?"; args.append(start)
    if end:
        q += " AND substr(r.race_dt,1,10) <= ?"; args.append(end)
    q += " ORDER BY r.race_dt, p.source"
    out = []
    for row in con.execute(q, args).fetchall():
        d = dict(row)
        if (d["n_winners"] or 1) > 1:
            winners = {w["trap"]: w["sp"] for w in
                       con.execute("SELECT trap, sp FROM runs WHERE race_id=? AND pos=1", (d["race_id"],))}
            if not winners:
                winners = {d["winner_trap"]: d["winner_sp"]}
        else:
            winners = {d["winner_trap"]: d["winner_sp"]}
        won = d["trap"] in winners
        dec = db.sp_decimal(winners.get(d["trap"])) if won else None
        if won:
            d["profit"] = round(dec / len(winners) - 1, 3) if dec else 0.0
        else:
            d["profit"] = -1.0
        d["won"] = 1 if won else 0
        d["sp"] = winners.get(d["trap"], "") if won else ""
        out.append(d)
    return out


def summarise(rows):
    n = len(rows)
    wins = sum(r["won"] for r in rows)
    pl = sum(r["profit"] for r in rows)
    return {"races": n, "wins": wins,
            "strike_pct": round(100.0 * wins / n, 1) if n else 0.0,
            "pl": round(pl, 2), "roi_pct": round(100.0 * pl / n, 1) if n else 0.0}


def _table(title, groups):
    print("\n" + title)
    print("  %-22s %6s %5s %8s %9s %7s" % ("", "Races", "Wins", "Strike", "P/L (£1)", "ROI"))
    for label, rows in groups:
        if not rows:
            continue
        s = summarise(rows)
        print("  %-22s %6d %5d %7.1f%% %+9.2f %+6.1f%%" %
              (label, s["races"], s["wins"], s["strike_pct"], s["pl"], s["roi_pct"]))


def bettable(rows):
    """Keep only races where the model had enough form to make a real pick (for every source)."""
    from model import MIN_COVERAGE
    ok = {r["race_id"] for r in rows if r["source"] == "model"
          and (r["coverage"] is None or r["coverage"] >= MIN_COVERAGE)}
    low = {r["race_id"] for r in rows if r["source"] == "model"} - ok
    return [r for r in rows if r["race_id"] in ok], len(low)


def print_summary(con, mode=None, start=None, end=None, day=None, title="Summary"):
    rows, skipped = bettable(graded(con, mode, start, end, day))
    if not rows:
        print("\n%s: no settled picks yet%s." % (title, " (%d races skipped for too little form)" % skipped if skipped else ""))
        return
    if skipped:
        title += "  [%d races skipped: too little form]" % skipped
    by = {s: [r for r in rows if r["source"] == s] for s in SOURCES}
    _table(title, [(s, by[s]) for s in SOURCES])

    m = by["model"]
    buckets = [("  margin < 0.02", lambda x: x < 0.02), ("  margin 0.02-0.05", lambda x: 0.02 <= x < 0.05),
               ("  margin 0.05-0.10", lambda x: 0.05 <= x < 0.10), ("  margin 0.10+", lambda x: x >= 0.10)]
    _table("Model by confidence (score gap to 2nd)",
           [(lab, [r for r in m if r["margin"] is not None and f(r["margin"])]) for lab, f in buckets])

    claude_races = {r["race_id"] for r in by["claude"]}
    if claude_races:
        _table("Head to head on Claude's races",
               [(s, [r for r in by[s] if r["race_id"] in claude_races]) for s in SOURCES])


def export(con):
    rows = graded(con)
    outdir = os.path.join(db.HERE, "export")
    os.makedirs(outdir, exist_ok=True)
    cols = ["race_dt", "track", "grade", "distance", "runners", "race_id", "mode", "source", "version",
            "trap", "name", "score", "margin", "winner_trap", "winner_name", "won", "sp", "profit"]
    with open(os.path.join(outdir, "graded_picks.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    with open(os.path.join(outdir, "summary.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["mode", "source", "races", "wins", "strike_pct", "pl", "roi_pct"])
        for mode in ("live", "backtest"):
            for s in SOURCES:
                sub = [r for r in rows if r["mode"] == mode and r["source"] == s]
                if sub:
                    x = summarise(sub)
                    w.writerow([mode, s, x["races"], x["wins"], x["strike_pct"], x["pl"], x["roi_pct"]])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["live", "backtest"])
    args = ap.parse_args()
    con = db.connect()
    print_summary(con, mode=args.mode, title="Scoreboard (%s)" % (args.mode or "all"))
    export(con)
    print("\nExported to export/graded_picks.csv and export/summary.csv")


if __name__ == "__main__":
    main()
