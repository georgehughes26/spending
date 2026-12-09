"""Betfair data, read back from Supabase.

Betfair blocks GitHub's US servers, so the greyhounds-betfair Edge Function
(supabase/functions/greyhounds-betfair) talks to Betfair from London every
15 minutes and saves the day's races, opening prices and same-day results.
This module reads them in the shape the old direct Betfair client returned,
so morning.py and settle.py work as before. Nothing here talks to Betfair.
"""
import re
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import supa

UK = ZoneInfo("Europe/London")


class NotConfigured(Exception):
    pass


def _store():
    try:
        return supa.store()
    except supa.NotConfigured as e:
        raise NotConfigured(str(e))


def uk_time(ts):
    """'2026-12-09T21:46:00+00:00' -> '2026-12-09 21:46' (UK time, as the rest of the code uses)."""
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(UK).strftime("%Y-%m-%d %H:%M")


def utc_range(first_day, days=1):
    start = datetime.strptime(first_day, "%Y-%m-%d").replace(tzinfo=UK)
    end = (start + timedelta(days=days)).replace(tzinfo=UK)  # local midnight, even across a clock change
    return start.astimezone(timezone.utc).isoformat(), end.astimezone(timezone.utc).isoformat()


def markets(first_day, days=1):
    """The raw gh_bf_markets rows for these UK days."""
    start, end = utc_range(first_day, days)
    return _store().get_all("gh_bf_markets", [("select", "market_id,track,race_dt,name,distance,grade,runners"),
                                              ("race_dt", "gte." + start), ("race_dt", "lt." + end)],
                            "race_dt,market_id")


def dog_name(name):
    """Betfair marks a reserve as 'False Tears (res)'. Its form is under 'False Tears'."""
    return re.sub(r"\s*\(res\)\s*$", "", name or "", flags=re.I)


def races_for(day=None):
    """Every UK greyhound WIN market on `day` (YYYY-MM-DD, default today), started or not.

    Returns [{market_id, track, race_dt, name, distance, grade, runners: [{trap, name, selection_id}]}]."""
    day = day or date.today().isoformat()
    out = []
    for m in markets(day):
        runners = [{"trap": int(r["trap"]), "name": dog_name(r["name"]), "selection_id": str(r["selection_id"])}
                   for r in m.get("runners") or []]
        out.append({"market_id": m["market_id"], "track": m["track"], "race_dt": uk_time(m["race_dt"]),
                    "name": m.get("name") or "", "distance": m.get("distance") or 0,
                    "grade": m.get("grade") or "", "runners": sorted(runners, key=lambda x: x["trap"])})
    return out


def results(market_ids):
    """Settled results: {market_id: {"winners": [selection_id], "bsp": {selection_id: float}}}."""
    out = {}
    ids = list(market_ids)
    for i in range(0, len(ids), 100):
        for r in _store().get("gh_bf_results", {"select": "market_id,winners,bsp",
                                                "market_id": supa.in_list(ids[i:i + 100])}):
            if r.get("winners"):
                out[r["market_id"]] = {"winners": [str(w) for w in r["winners"]],
                                       "bsp": {str(k): float(v) for k, v in (r.get("bsp") or {}).items()}}
    return out


def opening_prices(market_ids):
    """{(market_id, selection_id): (price, size, seen at in UK time)} for these markets."""
    out = {}
    ids = list(market_ids)
    for i in range(0, len(ids), 100):
        for r in _store().get_all("gh_bf_prices", {"select": "market_id,selection_id,price,size,seen_at",
                                                   "market_id": supa.in_list(ids[i:i + 100])},
                                  "market_id,selection_id"):
            out[(r["market_id"], str(r["selection_id"]))] = (float(r["price"]),
                                                            float(r["size"]) if r.get("size") is not None else None,
                                                            uk_time(r["seen_at"]))
    return out
