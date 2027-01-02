"""The app's Supabase tables, from Python's standard library, with the secret key.

Errors never include what Supabase sent back, because the run logs are public.
"""
import json
import urllib.error
import urllib.parse
import urllib.request


class Failed(Exception):
    pass


class Store:
    def __init__(self, url, key):
        self.url = url.rstrip("/") + "/rest/v1/"
        self.headers = {"apikey": key}
        # Older Supabase keys also go in Authorization. The newer sb_secret_ ones must not.
        if key.startswith("eyJ"):
            self.headers["Authorization"] = "Bearer " + key

    def _call(self, method, table, params=None, body=None, prefer=None):
        url = self.url + table + ("?" + urllib.parse.urlencode(params) if params else "")
        headers = dict(self.headers)
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        if prefer:
            headers["Prefer"] = prefer
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            raise Failed("Supabase said %d to %s %s" % (e.code, method, table)) from None
        except urllib.error.URLError as e:
            raise Failed("Couldn't reach Supabase (%s)" % type(e.reason).__name__) from None
        return json.loads(raw) if raw else None

    def get(self, table, params):
        return self._call("GET", table, params) or []

    def upsert(self, table, rows, on_conflict):
        if rows:
            self._call("POST", table, {"on_conflict": on_conflict}, rows,
                       "resolution=merge-duplicates,return=minimal")

    def user_id(self, name):
        rows = self.get("users", {"select": "id", "name": "ilike." + name})
        if not rows:
            raise Failed("That account name isn't in the app")
        return rows[0]["id"]
