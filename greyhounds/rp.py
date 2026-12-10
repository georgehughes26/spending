"""Racing Post Greyhounds data client.

Talks to the JSON endpoints behind greyhoundbet.racingpost.com.
Polite by design: one request at a time with a delay, and past data is
cached on disk so nothing is downloaded twice.
"""
import hashlib
import http.client
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://greyhoundbet.racingpost.com"
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(HERE, "cache")
DELAY = 4.0  # seconds between requests (Racing Post blocked us at 0.6s)
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0 Safari/537.36")

try:  # use certifi's certificate bundle when available (fixes python.org installs on Mac)
    import certifi
    SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CTX = None



class Blocked(Exception):
    """The site refused us (403/429) or stayed too busy (503). Stop and try again later.

    `code` says which: 403 or 429 means refused, 5xx means busy."""

    def __init__(self, code=None):
        super().__init__("HTTP %s" % code if code else "refused")
        self.code = code

    @property
    def refused(self):
        return self.code in (403, 429)


_last = [0.0]
stats = {"requests": 0, "cache_hits": 0}


def _get(path, params, cache_ok=True, base=None, delay=None, referer=None):
    qs = urllib.parse.urlencode(params, safe=",:")
    url = (base or BASE) + path + ("?" + qs if qs else "")
    key = hashlib.sha1(url.encode()).hexdigest()
    cpath = os.path.join(CACHE_DIR, key[:2], key + ".json")
    if cache_ok and os.path.exists(cpath):
        stats["cache_hits"] += 1
        with open(cpath) as f:
            return json.load(f)

    body = None
    for attempt in range(4):
        wait = (DELAY if delay is None else delay) - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Accept": "*/*",
                "Accept-Language": "en-GB,en;q=0.9",  # required: server returns 406 without it
                "Referer": referer or (BASE + "/"),
                "X-Requested-With": "XMLHttpRequest",
                "Sec-Fetch-Dest": "empty",
                "Sec-Fetch-Mode": "cors",
                "Sec-Fetch-Site": "same-origin",
            })
            with urllib.request.urlopen(req, timeout=30, context=SSL_CTX) as r:
                body = r.read().decode("utf-8")
            _last[0] = time.time()
            stats["requests"] += 1
            break
        except urllib.error.HTTPError as e:
            _last[0] = time.time()
            if e.code in (403, 429):
                raise Blocked(e.code)
            if e.code in (500, 502, 503, 504):  # server busy: back off properly
                if attempt == 3:
                    raise Blocked(e.code)
                wait_s = (15, 45, 90)[attempt]
                print("\n  ! server busy (HTTP %d), waiting %ds..." % (e.code, wait_s))
                time.sleep(wait_s)
                continue
            if e.code in (404, 406):  # retrying won't help
                print("  ! HTTP %d from Racing Post" % e.code)
                return None
            if attempt == 3:
                print("  ! giving up on request after 4 tries:", e)
                return None
            time.sleep(3 * (attempt + 1))
        except urllib.error.URLError as e:
            _last[0] = time.time()
            if "CERTIFICATE_VERIFY_FAILED" in str(e):
                raise SystemExit(
                    "Python can't verify SSL certificates. Fix: run\n"
                    "    python3 -m pip install --user certifi\n"
                    "then try again.")
            if attempt == 3:
                print("  ! giving up on request after 4 tries:", e)
                return None
            time.sleep(3 * (attempt + 1))
        except (TimeoutError, ConnectionError, http.client.HTTPException) as e:
            # slow or dropped connection: wait and try again; if it keeps happening, stop cleanly
            # (Blocked, as busy) so nothing is saved half-done and a later run carries on from here
            _last[0] = time.time()
            if attempt == 3:
                raise Blocked()
            wait_s = (15, 45, 90)[attempt]
            print("\n  ! no answer in time (%s), waiting %ds..." % (type(e).__name__, wait_s))
            time.sleep(wait_s)
            continue

    if not body or not body.strip():
        return None
    try:
        data = json.loads(body)
    except ValueError:
        return None
    if cache_ok:
        os.makedirs(os.path.dirname(cpath), exist_ok=True)
        with open(cpath, "w") as f:
            json.dump(data, f)
    return data


def meetings(date, cache_ok=False):
    """All meetings for a date (YYYY-MM-DD). Each has track_id, track and races[]."""
    d = _get("/meeting/blocks.sd",
             {"r_date": date, "view": "meetings", "blocks": "header,list"},
             cache_ok=cache_ok)
    if not d or "list" not in d:
        return []
    return d["list"].get("items", []) or []


def card_form(race_id, date):
    """Race card form for an upcoming race: list of dogs, each with forms[]."""
    d = _get("/card/blocks.sd",
             {"race_id": race_id, "r_date": date, "tab": "form", "blocks": "form"},
             cache_ok=False)
    if not d or "form" not in d or "dogs" not in d["form"]:
        return None
    return d["form"]["dogs"]


def race_results(race_id, track_id, date, r_time, cache_ok=True):
    """Results for a meeting, with the full field for race_id.

    Returns the 'track' object: races[] (meta incl. going) and results{race_id: [rows]}.
    """
    d = _get("/results/blocks.sd",
             {"race_id": race_id, "track_id": track_id, "r_date": date,
              "r_time": r_time,
              "blocks": "meetingHeader,results-meeting-pager,list"},
             cache_ok=cache_ok)
    if not d or "list" not in d or "track" not in d["list"]:
        return None
    return d["list"]["track"]
