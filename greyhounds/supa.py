"""Supabase from Python's standard library: table reads and writes, and file storage.

Needs SUPABASE_URL and SUPABASE_SECRET_KEY (the GitHub secrets the other syncs use).
Errors never include what Supabase sent back, because the run logs are public.
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request

PAGE = 1000  # Supabase sends at most 1000 rows per request


class NotConfigured(Exception):
    pass


class Failed(Exception):
    pass


class Store:
    def __init__(self, url, key):
        self.url = url.rstrip("/")
        self.headers = {"apikey": key}
        # Older Supabase keys also go in Authorization. The newer sb_secret_ ones must not.
        if key.startswith("eyJ"):
            self.headers["Authorization"] = "Bearer " + key

    def _call(self, method, path, params=None, body=None, headers=None, ok=()):
        url = self.url + path + ("?" + urllib.parse.urlencode(params) if params else "")
        h = {**self.headers, **(headers or {})}
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
            h.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(url, data=body, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            if e.code in ok:
                return e.code, e.headers, b""
            raise Failed("Supabase said %d to %s %s" % (e.code, method, path.split("?")[0])) from None
        except urllib.error.URLError as e:
            raise Failed("Couldn't reach Supabase (%s)" % type(e.reason).__name__) from None

    # ---- tables

    def get(self, table, params):
        """`params` is a dict, or a list of (name, value) pairs when a column is filtered twice."""
        _, _, data = self._call("GET", "/rest/v1/" + table, params)
        return json.loads(data or b"[]")

    def get_all(self, table, params, order):
        """Every matching row, a page at a time. `order` must make the order fixed (end with the key)."""
        params = list(params.items()) if isinstance(params, dict) else list(params)
        out = []
        while True:
            rows = self.get(table, params + [("order", order), ("limit", PAGE), ("offset", len(out))])
            out += rows
            if len(rows) < PAGE:
                return out

    def count(self, table):
        _, headers, _ = self._call("GET", "/rest/v1/" + table, {"select": "*", "limit": 1},
                                   headers={"Prefer": "count=exact"})
        total = (headers.get("Content-Range") or "").rpartition("/")[2]
        return int(total) if total.isdigit() else 0

    def upsert(self, table, rows, on_conflict):
        if rows:
            self._call("POST", "/rest/v1/" + table, {"on_conflict": on_conflict}, rows,
                       {"Prefer": "resolution=merge-duplicates,return=minimal"})

    def delete(self, table, **params):
        self._call("DELETE", "/rest/v1/" + table, params, headers={"Prefer": "return=minimal"})

    # ---- files

    def file_version(self, bucket, name):
        """The stored file's ETag (changes whenever the file does), or None if it isn't there."""
        status, headers, _ = self._call("HEAD", "/storage/v1/object/%s/%s" % (bucket, name), ok=(400, 404))
        if status >= 400:
            return None
        return headers.get("ETag") or headers.get("Last-Modified") or ""

    def download(self, bucket, name, path):
        status, _, data = self._call("GET", "/storage/v1/object/%s/%s" % (bucket, name), ok=(400, 404))
        if status >= 400:
            return False
        tmp = path + ".part"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, path)
        return True

    def upload(self, bucket, name, path, content_type="application/octet-stream"):
        with open(path, "rb") as f:
            data = f.read()
        self._call("POST", "/storage/v1/object/%s/%s" % (bucket, name), body=data,
                   headers={"Content-Type": content_type, "x-upsert": "true", "Cache-Control": "no-cache"})


def in_list(values):
    """A PostgREST in.() filter, with each value quoted so dots and commas are safe."""
    return "in.(%s)" % ",".join('"%s"' % str(v).replace('"', "") for v in values)


_store = None


def store():
    global _store
    if _store is None:
        url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SECRET_KEY")
        if not url or not key:
            raise NotConfigured("SUPABASE_URL or SUPABASE_SECRET_KEY isn't set.")
        _store = Store(url, key)
    return _store
