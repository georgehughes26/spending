"""Opens Garmin with the login saved by login.py."""

from contextlib import contextmanager
from datetime import datetime, timezone


class NotConnected(Exception):
    pass


@contextmanager
def garmin_session(store, user_id):
    from garminconnect import Garmin

    saved = store.get("health_garmin_tokens", select="tokens", user_id=f"eq.{user_id}")
    if not saved:
        raise NotConnected

    garmin = Garmin()

    def keep_login():
        # Garmin swaps the login for a new one now and then. Losing the new
        # one would mean logging in again.
        tokens = garmin.client.dumps()
        if garmin.client.di_refresh_token and tokens != saved[0]["tokens"]:
            store.upsert(
                "health_garmin_tokens",
                {"user_id": user_id, "tokens": tokens, "updated_at": datetime.now(timezone.utc).isoformat()},
                "user_id",
            )
            saved[0]["tokens"] = tokens

    try:
        garmin.login(saved[0]["tokens"])
        keep_login()
        yield garmin
    finally:
        keep_login()
