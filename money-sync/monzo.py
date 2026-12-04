"""Monzo's own API, for your own account only. Read only: it never moves money."""

import json
import time
from datetime import datetime, timezone

import requests

API = "https://api.monzo.com"


class NotConnected(Exception):
    pass


class Monzo:
    """Keeps the saved login fresh. Monzo gives a new refresh token every time
    and the old one stops working, so each new one is saved straight away."""

    def __init__(self, store, user_id, client_id, client_secret, answer=None):
        """answer: Monzo's reply when you've just logged in. Without it, the
        saved login is used."""
        self.store, self.user_id = store, user_id
        self.client = {"client_id": client_id, "client_secret": client_secret}
        if answer:
            self.save(answer)
            return
        rows = store.get("money_tokens", select="monzo", user_id=f"eq.{user_id}")
        if not rows or not rows[0]["monzo"]:
            raise NotConnected
        self.tokens = json.loads(rows[0]["monzo"])

    def save(self, answer):
        self.tokens = {
            "access_token": answer["access_token"],
            "refresh_token": answer["refresh_token"],
            "expires_at": time.time() + int(answer.get("expires_in", 21600)),
        }
        self.store.upsert(
            "money_tokens",
            {"user_id": self.user_id, "monzo": json.dumps(self.tokens), "updated_at": datetime.now(timezone.utc).isoformat()},
            "user_id",
        )

    def refresh(self):
        r = requests.post(f"{API}/oauth2/token", timeout=30, data={
            **self.client, "grant_type": "refresh_token", "refresh_token": self.tokens["refresh_token"],
        })
        if not r.ok:
            raise NotConnected
        self.save(r.json())

    def get(self, path, params=None, retry=True):
        if self.tokens.get("expires_at", 0) - 300 < time.time():
            self.refresh()
        r = requests.get(f"{API}{path}", params=params, timeout=30,
                         headers={"Authorization": f"Bearer {self.tokens['access_token']}"})
        if r.status_code == 401 and retry:
            self.refresh()
            return self.get(path, params, retry=False)
        if r.status_code == 403:
            raise PermissionError("Monzo needs approving in the Monzo app")
        if not r.ok:
            raise RuntimeError(f"Monzo said {r.status_code} to {path}")
        return r.json()

    def accounts(self):
        found = self.get("/accounts", {"account_type": "uk_retail"})["accounts"]
        return [a for a in found if not a.get("closed")]

    def transactions(self, account_id, since):
        """Every transaction since a date, 100 at a time."""
        out, cursor = [], since
        while True:
            page = self.get("/transactions", {
                "account_id": account_id, "since": cursor, "limit": 100, "expand[]": "merchant",
            })["transactions"]
            out += page
            if len(page) < 100:
                return out
            cursor = page[-1]["id"]
