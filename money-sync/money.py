"""Turns what Monzo and Trading 212 say into the app's tables."""

import base64
import time
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import requests

UK = ZoneInfo("Europe/London")
FIXED_COSTS = "Fixed Monthly Costs"
T212 = "https://live.trading212.com/api/v0"
T212_ACCOUNTS = [("invest", "Trading 212 Invest"), ("isa", "Trading 212 Stocks ISA")]


def now():
    return datetime.now(timezone.utc).isoformat()


def uk_date(stamp):
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(UK).date().isoformat()


def to_payment(tx):
    """A Monzo transaction as a payment to sort, or None if it isn't spending.
    Left out: declined, moves to and from your own pots, and money coming in
    (pay, transfers). Refunds from a shop are kept, as money back."""
    if tx.get("decline_reason") or not tx.get("amount"):
        return None
    meta = tx.get("metadata") or {}
    if meta.get("pot_id") or str(tx.get("description", "")).startswith("pot_") or tx.get("scheme") == "uk_retail_pot":
        return None
    merchant = tx.get("merchant") if isinstance(tx.get("merchant"), dict) else None
    shop = (merchant or {}).get("name")
    amount = -tx["amount"] / 100
    if amount < 0 and not shop:
        return None
    name = shop or (tx.get("counterparty") or {}).get("name") or tx.get("description") or "Monzo payment"
    return {
        "source": "monzo", "source_id": tx["id"], "paid_at": tx["created"],
        "date": uk_date(tx["created"]), "merchant": str(name)[:120], "amount": round(amount, 2),
    }


def save_payments(store, user_id, payments):
    """Adds new payments. One still waiting to be sorted gets its amount
    updated if the bank changed it (like a hotel's final bill). Says how many were new."""
    added = 0
    for i in range(0, len(payments), 50):
        chunk = payments[i:i + 50]
        ids = ",".join(f'"{p["source_id"]}"' for p in chunk)
        have = {r["source_id"]: r for r in store.get(
            "payments", select="id,source_id,status,amount", user_id=f"eq.{user_id}", source="eq.monzo", source_id=f"in.({ids})",
        )}
        new = [{**p, "user_id": user_id} for p in chunk if p["source_id"] not in have]
        if new:
            store.insert("payments", new, ignore_duplicates_on="user_id,source,source_id")
            added += len(new)
        for p in chunk:
            old = have.get(p["source_id"])
            if old and old["status"] == "to_sort" and round(float(old["amount"]), 2) != p["amount"]:
                store.update("payments", {"amount": p["amount"], "merchant": p["merchant"]}, id=f"eq.{old['id']}")
    return added


def save_balance(store, user_id, source, account, name, balance):
    store.upsert("live_balances", {
        "user_id": user_id, "source": source, "account": account, "name": name,
        "balance": round(balance, 2), "updated_at": now(),
    }, "user_id,source,account")


def sync_monzo(monzo, store, user_id, since):
    accounts = monzo.accounts()
    added = 0
    for acc in accounts:
        bal = monzo.get("/balance", {"account_id": acc["id"]})
        save_balance(store, user_id, "monzo", acc["id"], "Monzo current account", bal["balance"] / 100)
        for pot in monzo.get("/pots", {"current_account_id": acc["id"]})["pots"]:
            if not pot.get("deleted"):
                save_balance(store, user_id, "monzo", pot["id"], f"Monzo pot: {pot['name']}", pot["balance"] / 100)
        # One payment can turn up in two pages, so each is only handled once.
        txs = {t["id"]: t for t in monzo.transactions(acc["id"], since)}.values()
        added += save_payments(store, user_id, [p for p in map(to_payment, txs) if p])
    return added


def sync_t212(store, user_id, keys):
    """keys: {'invest': (key, secret), 'isa': (key, secret)}, whichever you have."""
    done = 0
    for kind, name in T212_ACCOUNTS:
        if kind not in keys:
            continue
        key, secret = keys[kind]
        auth = base64.b64encode(f"{key}:{secret}".encode()).decode()
        r = requests.get(f"{T212}/equity/account/summary", timeout=30, headers={"Authorization": f"Basic {auth}"})
        if not r.ok:
            raise RuntimeError(f"Trading 212 said {r.status_code} for {name}")
        save_balance(store, user_id, "t212", kind, name, float(r.json()["totalValue"]))
        done += 1
        time.sleep(1)
    return done


def active_fixed_costs(store, user_id, month):
    costs = store.get("fixed_costs", select="amount,start_month,end_month", user_id=f"eq.{user_id}")
    return sum(float(c["amount"] or 0) for c in costs
               if c["start_month"] <= month and not (c["end_month"] and c["end_month"] <= month))


def add_days(day, n):
    return (date.fromisoformat(day) + timedelta(days=n)).isoformat()


def month_on(month, n):
    y, m = divmod(int(month[:4]) * 12 + int(month[5:7]) - 1 + n, 12)
    return f"{y}-{m + 1:02d}-01"


def last_day(month):
    return add_days(month_on(month, 1), -1)


def default_period(entries, month):
    """The payday dates a month uses when it has none of its own, the same as
    the app: the day after last month's payday, up to a month later. Or the
    calendar month, if last month has no payday dates either."""
    before = next((e for e in entries if e["month"] == month_on(month, -1)), None)
    if not before or not before.get("period_end"):
        return month, last_day(month)
    start = add_days(before["period_end"], 1)
    target = month_on(start[:8] + "01", 1)
    # The same day a month on, or that month's last day if it's shorter.
    # ISO dates compare as text, so "2027-02-30" counts as after the 28th.
    one_on = min(target[:8] + start[8:], last_day(target))
    return start, add_days(one_on, -1)


def month_for(entries, day):
    """The pay month a day belongs to, worked out like the app does. None if
    it falls between two months' payday dates."""
    for e in entries:
        if e.get("period_start") and e.get("period_end") and e["period_start"] <= day <= e["period_end"]:
            return e["month"]
    month = day[:8] + "01"
    for m in (month_on(month, -1), month, month_on(month, 1)):
        e = next((x for x in entries if x["month"] == m), None)
        if e and e.get("period_start") and e.get("period_end"):
            continue
        start, end = default_period(entries, m)
        if start <= day <= end:
            return m
    return None


def update_pots(store, user_id, today=None):
    """Puts each linked pot's balance into the closing balances of the pay
    month today is in, so the dashboard shows it. After payday that's the next
    month, so the month just ended keeps its balance from the day before
    payday. Pots you type in by hand are left alone."""
    pots = store.get("savings_pots", select="id,live_source", user_id=f"eq.{user_id}", live_source="not.is.null")
    live = {f"{b['source']}:{b['account']}": float(b["balance"])
            for b in store.get("live_balances", select="source,account,balance", user_id=f"eq.{user_id}")}
    values = {p["id"]: live[p["live_source"]] for p in pots if p["live_source"] in live}
    if not values:
        return 0
    today = today or datetime.now(UK).date().isoformat()
    entries = store.get("monthly_entries", select="id,month,period_start,period_end,account_balances", user_id=f"eq.{user_id}")
    month = month_for(entries, today)
    if not month:
        print("Today is between two months' payday dates, so pots weren't updated. Check the dates in Data Entry.")
        return 0
    entry = next((e for e in entries if e["month"] == month), None)
    if entry:
        merged = {**(entry["account_balances"] or {}), **values}
        if merged != (entry["account_balances"] or {}):
            store.update("monthly_entries", {"account_balances": merged}, id=f"eq.{entry['id']}")
    else:
        store.insert("monthly_entries", [{
            "user_id": user_id, "month": month, "income": 0,
            "spending": {FIXED_COSTS: active_fixed_costs(store, user_id, month)},
            "account_balances": values, "goal_contributions": {}, "notes": "",
        }])
    return len(values)


def status(store, user_id, **fields):
    store.upsert("money_sync", {"user_id": user_id, **fields}, "user_id")


def default_since(days=14):
    return datetime.fromordinal(date.today().toordinal() - days).replace(tzinfo=timezone.utc).isoformat()
