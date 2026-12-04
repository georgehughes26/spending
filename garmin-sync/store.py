"""Reads and writes the app's Supabase tables with the secret key."""

import requests


class Store:
    def __init__(self, url, key):
        self.base = url.rstrip("/") + "/rest/v1/"
        self.headers = {"apikey": key, "Content-Type": "application/json"}
        # Older Supabase keys also go in Authorization. The newer sb_secret_
        # ones must not.
        if key.startswith("eyJ"):
            self.headers["Authorization"] = f"Bearer {key}"

    def _call(self, method, path, **kwargs):
        headers = {**self.headers, **kwargs.pop("headers", {})}
        r = requests.request(method, self.base + path, headers=headers, timeout=30, **kwargs)
        if not r.ok:
            # Never echo the response body: run logs may be visible to others.
            raise RuntimeError(f"Database said {r.status_code} to {method} {path.split('?')[0]}")
        return r.json() if r.content else None

    def get(self, table, **params):
        return self._call("GET", table, params=params)

    def upsert(self, table, row, on_conflict):
        self._call(
            "POST", table, params={"on_conflict": on_conflict}, json=row,
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        )

    def insert(self, table, rows, ignore_duplicates_on=None):
        params, prefer = {}, "return=minimal"
        if ignore_duplicates_on:
            params["on_conflict"] = ignore_duplicates_on
            prefer = "resolution=ignore-duplicates,return=minimal"
        self._call("POST", table, params=params, json=rows, headers={"Prefer": prefer})

    def update(self, table, fields, **params):
        self._call("PATCH", table, params=params, json=fields, headers={"Prefer": "return=minimal"})

    def delete(self, table, **params):
        self._call("DELETE", table, params=params, headers={"Prefer": "return=minimal"})

    def user_id(self, name):
        rows = self.get("users", select="id", name=f"ilike.{name}")
        if not rows:
            raise RuntimeError("That account name isn't in the app")
        return rows[0]["id"]
