"""Tests for horses/telegram.py: a day of horse posts against a fake Supabase and a fake Telegram. Nothing is sent.

    python3 -B horses/test_telegram.py
"""
import os
import sys
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import telegram as ht  # noqa: E402

tg = ht.tg
UK = ht.UK
failed = []


def check(what, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failed.append(what)
        if detail:
            print("     ", detail)


class Store:
    """Just enough of greyhounds/supa.py: eq. filters, one order and a limit."""

    def __init__(self, tables):
        self.t = tables

    def _rows(self, table, params):
        params = dict(params)
        rows = [r for r in self.t.get(table, []) if all(str(r.get(k)) == v[3:] for k, v in params.items()
                                                        if isinstance(v, str) and v.startswith("eq."))]
        if params.get("order", "").endswith(".desc"):
            col = params["order"][:-5]
            rows = sorted(rows, key=lambda r: str(r.get(col)), reverse=True)
        return rows[:int(params["limit"])] if "limit" in params else rows

    def get(self, table, params):
        return [dict(r) for r in self._rows(table, params)]

    def get_all(self, table, params, order):
        return self.get(table, params)

    def upsert(self, table, rows, on_conflict):
        have = self.t.setdefault(table, [])
        for row in rows:
            old = next((r for r in have if all(r.get(k) == row.get(k) for k in on_conflict.split(","))), None)
            if old:
                old.update(row)
            else:
                have.append(dict(row))

    def delete(self, table, key):
        self.t[table] = [r for r in self.t.get(table, []) if r["key"] != key[3:]]


def bet(race, sel, horse, course, off_at, stake, price, frac, conf, day="2026-12-29"):
    return dict(day=day, pick_time="0930", race_id=race, selection_id=sel, horse=horse, course=course, off_at=off_at,
                stake=stake, b365_price=price, b365_frac=frac, confidence=conf, settled_at=None, result=None, pos=None,
                price_bog=None, pl_bog=None, dead_heat=False, settle_note=None)


def settle(b, result, pl, bog=None, pos=None, note=None):
    b.update(settled_at="2026-12-29T15:00:00+00:00", result=result, pl_bog=pl, price_bog=bog or b["b365_price"], pos=pos,
             settle_note=note)


A = bet("1.1", "11", "Cobbler's Lad", "Kelso", "2026-12-29T13:05:00+00:00", 2, 9.0, "8/1", 7)
B = bet("1.2", "22", "Eastern Fire", "Kelso", "2026-12-29T13:40:00+00:00", 1, 5.0, "4/1", 3)
C = bet("1.3", "33", "Turbocharged", "Newbury", "2026-12-29T14:15:00+00:00", 1, 7.0, "6/1", 2)
D = bet("1.0", "44", "Yesterday's Horse", "Ayr", "2026-12-28T14:00:00+00:00", 1, 6.0, "5/1", 2, day="2026-12-28")
E = bet("1.9", "55", "Never Posted", "Ayr", "2026-12-28T15:00:00+00:00", 2, 6.0, "5/1", 6, day="2026-12-28")
F = bet("2.1", "66", "Still Running", "Wetherby", "2026-12-30T13:00:00+00:00", 1, 4.0, "3/1", 1, day="2026-12-30")
settle(D, "lost", -2.0)
settle(E, "won", 30.0)
earlier = "2026-12-28T10:00:00+00:00"
store = Store({
    "horse_bets": [A, B, C, D, E, F],
    "horse_races": [{"race_id": "1.1", "day": "2026-12-29", "off_at": "2026-12-29T13:05:00+00:00"},
                    {"race_id": "1.5", "day": "2026-12-29", "off_at": "2026-12-29T15:30:00+00:00"},
                    {"race_id": "2.1", "day": "2026-12-30", "off_at": "2026-12-30T13:00:00+00:00"}],
    "horse_results": [{"race_id": "1.1", "selection_id": "11", "sp_frac": "9/1"}],
    "horse_pick_runs": [],
    tg.TABLE: [  # yesterday's horse posts (D only, not E), and a greyhound post of today's
        {"key": "horse-bets:2026-12-28", "day": "2026-12-28", "race_ids": ["1.0:44"], "status": None, "units": None,
         "sent": True, "posted_at": earlier, "messages": {"c": 1}},
        {"key": "horse-result:1.0:44", "day": "2026-12-28", "race_ids": ["1.0:44"], "status": "lost", "units": -2.0,
         "sent": True, "posted_at": earlier, "messages": {"c": 2}},
        {"key": "horse-day:2026-12-28", "day": "2026-12-28", "race_ids": [], "status": None, "units": None,
         "sent": True, "posted_at": earlier, "messages": {"c": 3}},
        {"key": "bets:2026-12-29", "day": "2026-12-29", "race_ids": ["g1"], "status": None, "units": None,
         "sent": True, "posted_at": earlier, "messages": {"c": 4}},
    ],
})

sent = []
tg.configured = lambda: True
tg.GAP_S = 0
tg.send = lambda text: sent.append(text) or {"c": 100 + len(sent)}


def at(day, hm):
    return datetime.fromisoformat("%sT%s:00" % (day, hm)).replace(tzinfo=UK)


def new(day, hm):
    before = len(sent)
    ht.run(store, now=at(day, hm))
    return sent[before:]


check("Before the 09:30 picks are made, nothing is posted", new("2026-12-29", "09:10") == [], sent)

store.t["horse_pick_runs"].append({"day": "2026-12-29", "pick_time": "0930", "picks": 3, "note": None})
got = new("2026-12-29", "09:34")
listing = got[0] if got else ""
check("Once they're made, the day's picks go out in one post", len(got) == 1, got)
check("The list is labelled as horse racing", listing.startswith("🐎 <b>Horse racing bets for Tue 29 Dec</b>"), listing)
check("Each pick: time and course, the horse, then the price, stake each way and confidence",
      "13:05 Kelso\nCobbler&#x27;s Lad\n8/1 · 2 units each-way · confidence 7/10" in listing, listing)
check("Units staked count both halves of each way", listing.endswith("3 bets - 8 units staked"), listing)
check("In time order", listing.index("13:05") < listing.index("13:40") < listing.index("14:15"), listing)
check("A second run posts nothing again", new("2026-12-29", "09:40") == [], sent)
check("The greyhounds' own bets don't take in the horse posts", tg.Poster(store, at("2026-12-29", "09:40")).posted_bets() == {"g1"})

settle(A, "won", 21.6, bog=10.0, pos=1)
got = new("2026-12-29", "13:30")
check("A winner paid at the SP: OI OIII!, the race, the horse, the SP it was paid at, the units",
      got == ["✅ <b>OI OIII!</b>\n13:05 Kelso\nCobbler&#x27;s Lad\nWon at 9/1\n<b>+21.60 units</b>"], got)

settle(B, "placed", -0.2, pos=3)
settle(C, "void", 0.0, note="didn't run")
got = new("2026-12-29", "14:30")
check("A placer says where it finished and at what price",
      "🟡 <b>Placed</b>\n13:40 Kelso\nEastern Fire\nPlaced 3rd at 4/1\n<b>−0.20 units</b>" in got, got)
check("A non-runner is void, stake back", "↩️ <b>Void</b>\n14:15 Newbury\nTurbocharged\nNon-runner: stake back" in got, got)
check("No day's results while a race is still to go off", not any("results for" in t for t in got), got)

got = new("2026-12-29", "15:40")
summary = got[0] if got else ""
check("After the last race, the day's results go out once", len(got) == 1 and summary.startswith(
    "🐎 <b>Horse racing results for Tue 29 Dec</b>"), got)
check("The day's results list each pick", "✅ 13:05 Kelso\nCobbler&#x27;s Lad\n+21.60 units" in summary
      and "↩️ 14:15 Newbury\nTurbocharged\nvoid (non-runner)" in summary, summary)
check("Today's total leaves the void pick out", "Today: 6 units staked - 27.40 units returned - <b>+21.40 units</b>" in summary, summary)
check("The month and the total count only picks that were posted (not 28 Dec's unposted winner)",
      "December: 8 units staked - 27.40 units returned - <b>+19.40 units</b>" in summary
      and "Total: 8 units staked - 27.40 units returned - <b>+19.40 units</b>" in summary, summary)
check("Nothing goes out twice", new("2026-12-29", "16:10") == [], sent)

settle(B, "lost", -2.0, pos=5)
A["pl_bog"] = 21.0
got = new("2026-12-30", "07:10")
check("A result settled again differently gets a correction",
      any(t.startswith("<b>Correction for Tue 29 Dec</b>: the result is now a loss, not a place.\n❌ <b>Lost</b>") for t in got), got)
check("So do different units", any("it comes to +21.00 units, not +21.60" in t for t in got), got)
check("A correction goes out once", new("2026-12-30", "07:40") == [], sent)

store.t["horse_pick_runs"].append({"day": "2026-12-30", "pick_time": "0930", "picks": 1, "note": None})
new("2026-12-30", "09:34")
store.t["horse_pick_runs"].append({"day": "2026-12-31", "pick_time": "0930", "picks": 0, "note": "no races"})
got = new("2026-12-31", "09:45")
check("A pick that never settled still gets its day's results with the next morning's job",
      any(t.startswith("🐎 <b>Horse racing results for Wed 30 Dec</b>") and "➖ 13:00 Wetherby\nStill Running\nno result" in t
          for t in got), got)
check("A day with no races says so", "🐎 <b>No horse racing bets for Thu 31 Dec</b>: no GB jumps races today." in got, got)

late = ht.bet_block(dict(A), at("2026-12-29", "14:00"))
check("A pick listed after its race is marked already run", late.endswith("confidence 7/10 · already run"), late)
check("No price fraction: the decimal price", ht.taken(dict(A, b365_frac=None)) == "9.00")
check("Ordinals", [ht.ordinal(n) for n in (1, 2, 3, 4, 11, 12, 13, 21, 22)] == ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"])

print("all passed" if not failed else "%d failed" % len(failed))
sys.exit(1 if failed else 0)
