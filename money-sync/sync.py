"""Runs every 30 minutes with the Garmin sync: new Monzo payments to sort,
Monzo and Trading 212 balances, and your linked savings pots. Read only on
the bank side. Logs show counts only, never amounts or names."""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "garmin-sync"))
from store import Store  # noqa: E402

import money  # noqa: E402
from monzo import Monzo, NotConnected  # noqa: E402


def t212_keys():
    keys = {}
    for kind, _ in money.T212_ACCOUNTS:
        key, secret = os.environ.get(f"T212_{kind.upper()}_KEY"), os.environ.get(f"T212_{kind.upper()}_SECRET")
        if key and secret:
            keys[kind] = (key, secret)
    return keys


def main():
    client_id, client_secret = os.environ.get("MONZO_CLIENT_ID"), os.environ.get("MONZO_CLIENT_SECRET")
    keys = t212_keys()
    if not (client_id and client_secret) and not keys:
        print("Monzo and Trading 212 aren't set up yet. Nothing to do.")
        return

    store = Store(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])
    user_id = store.user_id(os.environ.get("APP_USER", "George"))
    failed = False

    if client_id and client_secret:
        try:
            added = money.sync_monzo(Monzo(store, user_id, client_id, client_secret), store, user_id, money.default_since())
            money.status(store, user_id, monzo_ok_at=money.now(), monzo_error=None)
            print(f"Monzo: {added} new payments.")
        except NotConnected:
            money.status(store, user_id, monzo_error="Monzo isn't connected, or needs connecting again. Run money-sync/monzo_login.py.")
            print("Monzo: not connected.")
            failed = True
        except Exception as err:
            money.status(store, user_id, monzo_error=f"Couldn't update from Monzo ({type(err).__name__}).")
            print(f"Monzo: failed ({type(err).__name__}).")
            failed = True
    elif store.get("money_tokens", select="monzo", user_id=f"eq.{user_id}", monzo="not.is.null"):
        # Connected, but GitHub can't see the keys, so Monzo would quietly stop updating.
        money.status(store, user_id, monzo_error="Monzo is connected, but MONZO_CLIENT_ID or MONZO_CLIENT_SECRET is missing from GitHub's Actions secrets.")
        print("Monzo: skipped. MONZO_CLIENT_ID or MONZO_CLIENT_SECRET isn't in GitHub's Actions secrets.")
        failed = True
    else:
        print("Monzo: not set up.")

    if keys:
        try:
            done = money.sync_t212(store, user_id, keys)
            money.status(store, user_id, t212_ok_at=money.now(), t212_error=None)
            print(f"Trading 212: {done} accounts.")
        except Exception as err:
            money.status(store, user_id, t212_error=f"Couldn't update from Trading 212 ({type(err).__name__}). Check the API key.")
            print(f"Trading 212: failed ({type(err).__name__}).")
            failed = True

    print(f"Savings pots updated: {money.update_pots(store, user_id)}.")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
