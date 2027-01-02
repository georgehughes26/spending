"""Copies Footy Sketched's YouTube and Instagram numbers into the app, for the Social tab.

Run every hour by .github/workflows/social-sync.yml, which supabase/social_timer.sql starts.
TikTok's numbers are typed in on the tab, because TikTok's API needs TikTok to review an app first.

YouTube: the public counts (views, likes, comments, subscribers), with an API key (YOUTUBE_API_KEY).
Instagram: each reel's views, reach, likes, comments, shares, saves, average watch time and skip rate,
with a token from Meta's developer site (INSTAGRAM_TOKEN). The job renews the token every day and keeps
the renewed one in social_tokens, so the secret only needs changing if the job stops for 60 days.

Each video's numbers are added to social_post_checks hourly for its first 2 days, then daily to 28 days,
then weekly, so the tab can compare videos at the same age.

The run logs are public: they show counts only, never numbers, titles, keys or tokens.
Python's standard library only.
"""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from store import Failed, Store

YT = "https://www.googleapis.com/youtube/v3/"
IG = "https://graph.instagram.com/"
IG_FIELDS = "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count"
# Reel insights with Instagram Login (Meta's Instagram Media Insights reference, read 2 Jan 2027).
# likes and comments are only used when the reel itself doesn't give its counts.
IG_METRICS = ("views", "reach", "likes", "comments", "shares", "saved", "ig_reels_avg_watch_time", "reels_skip_rate")
MAX_POSTS = 500                     # per platform, newest first
HOURLY_FOR = timedelta(hours=48)    # a video's history: hourly for 2 days,
DAILY_FOR = timedelta(days=28)      # then daily to 28 days, then weekly
SLACK = timedelta(minutes=10)       # the hourly runs don't start exactly an hour apart
RENEW_EVERY = timedelta(days=1)     # Instagram: a token can be renewed once it's a day old, and then lasts 60 days
NUMBERS = ("views", "likes", "comments", "shares", "saves", "reach", "avg_watch_s", "skip_rate")
CHECKED = ("views", "likes", "comments", "shares", "saves", "avg_watch_s")   # the columns of social_post_checks
COLUMNS = ("posted_at", "title", "url", "duration_s") + NUMBERS
NAMES = {"youtube": "YouTube", "instagram": "Instagram"}
README = "social-sync/README.md"


class ApiError(Exception):
    """A platform said no. Carries the HTTP status and the platform's own error code or reason, never the URL,
    which holds the key or token."""

    def __init__(self, status, code=None, reason=None):
        self.status, self.code, self.reason = status, code, reason
        extra = ", ".join(str(x) for x in (code, reason) if x is not None)
        super().__init__("%s%s" % (status, " (%s)" % extra if extra else ""))


class Problem(Exception):
    """Something for George to know or do, in words for the tab."""


class NotSetUp(Problem):
    pass


def fetch(url, params):
    req = urllib.request.Request(url + "?" + urllib.parse.urlencode(params), headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        code = reason = None
        try:
            err = json.loads(e.read() or b"{}").get("error")
        except (ValueError, OSError, AttributeError):
            err = None
        if isinstance(err, dict):
            code = err.get("code")
            first = (err.get("errors") or [{}])[0]           # YouTube's reason, e.g. quotaExceeded
            reason = first.get("reason") if isinstance(first, dict) else None
        raise ApiError(e.code, code, reason) from None
    except (urllib.error.URLError, TimeoutError):
        raise ApiError("unreachable") from None


# ------------------------------------------------------------------ small helpers

def num(v):
    try:
        return int(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def when(ts):
    """An ISO time from YouTube ('…Z'), Instagram ('…+0000') or Supabase -> an aware datetime."""
    ts = re.sub(r"([+-]\d\d)(\d\d)$", r"\1:\2", ts.replace("Z", "+00:00"))
    return datetime.fromisoformat(ts)


def iso(dt):
    return dt.astimezone(timezone.utc).isoformat()


def seconds(duration):
    """YouTube's ISO 8601 length ('PT1M11S') -> 71."""
    m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", duration or "")
    if not m or not any(m.groups()):
        return None
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + s


def first_line(caption):
    """A reel's caption -> its first line, without the hashtags."""
    for line in (caption or "").splitlines():
        line = re.split(r"(?:^|\s)#", line.strip())[0].strip()
        if line:
            return line[:140]
    return None


def due(posted_at, history_at, now):
    """Whether a video's numbers go into its history this run."""
    if history_at is None:
        return True
    age = now - posted_at
    gap = timedelta(hours=1) if age <= HOURLY_FOR else timedelta(days=1) if age <= DAILY_FOR else timedelta(days=7)
    return now - history_at >= gap - SLACK


# ------------------------------------------------------------------ YouTube

def youtube(key, handle):
    """The channel's numbers, and each public video's. Scheduled videos aren't public, so they come in once they're up."""
    items = fetch(YT + "channels", {"part": "contentDetails,statistics", "forHandle": handle, "key": key}).get("items")
    if not items:
        raise Problem("YouTube can't find the channel %s." % handle)
    stats = items[0].get("statistics") or {}
    account = {"followers": None if stats.get("hiddenSubscriberCount") else num(stats.get("subscriberCount")),
               "views": num(stats.get("viewCount")), "posts": num(stats.get("videoCount"))}
    uploads = ((items[0].get("contentDetails") or {}).get("relatedPlaylists") or {}).get("uploads")
    ids, page = [], None
    while uploads and len(ids) < MAX_POSTS:
        params = {"part": "contentDetails", "playlistId": uploads, "maxResults": 50, "key": key}
        if page:
            params["pageToken"] = page
        try:
            got = fetch(YT + "playlistItems", params)
        except ApiError as e:
            if e.status == 404:   # a channel with no videos yet has no uploads list
                break
            raise
        ids += [i["contentDetails"]["videoId"] for i in got.get("items") or []]
        page = got.get("nextPageToken")
        if not page:
            break
    posts = []
    for i in range(0, len(ids), 50):
        got = fetch(YT + "videos", {"part": "snippet,statistics,contentDetails", "id": ",".join(ids[i:i + 50]), "key": key})
        for v in got.get("items") or []:
            s, sn = v.get("statistics") or {}, v.get("snippet") or {}
            length = seconds((v.get("contentDetails") or {}).get("duration"))
            posts.append({
                "post_id": v["id"], "posted_at": when(sn["publishedAt"]), "title": sn.get("title"),
                "url": ("https://www.youtube.com/shorts/" if length is not None and length <= 180
                        else "https://www.youtube.com/watch?v=") + v["id"],
                "duration_s": length,
                "views": num(s.get("viewCount")), "likes": num(s.get("likeCount")), "comments": num(s.get("commentCount")),
            })
    return account, posts


# ------------------------------------------------------------------ Instagram

def insight_values(data):
    out = {}
    for d in data:
        values = d.get("values") or []
        out[d.get("name")] = values[0].get("value") if values else (d.get("total_value") or {}).get("value")
    return out


def reel_insights(token, media_id, refused):
    """A reel's insights. If Instagram won't give one of the metrics, each is asked for alone, and the one it
    refuses is left out for the rest of the run (as long as the reel gave others, so it's the metric's fault)."""
    wanted = [m for m in IG_METRICS if m not in refused]

    def ask(metrics):
        return fetch(IG + media_id + "/insights", {"metric": ",".join(metrics), "access_token": token}).get("data") or []

    try:
        data = ask(wanted)
    except ApiError as e:
        if e.status != 400 or e.code == 190:
            raise
        data, failed = [], []
        for metric in wanted:
            try:
                data += ask([metric])
            except ApiError as e2:
                if e2.status != 400 or e2.code == 190:
                    raise
                failed.append(metric)
        if data:
            refused.update(failed)
    v = insight_values(data)
    avg, skip = v.get("ig_reels_avg_watch_time"), v.get("reels_skip_rate")
    return {
        "views": num(v.get("views")), "reach": num(v.get("reach")), "shares": num(v.get("shares")),
        "saves": num(v.get("saved")), "likes": num(v.get("likes")), "comments": num(v.get("comments")),
        "avg_watch_s": round(avg / 1000, 2) if isinstance(avg, (int, float)) else None,   # Instagram gives milliseconds
        "skip_rate": round(float(skip), 2) if isinstance(skip, (int, float)) else None,
    }


def instagram(token, want):
    """The account's numbers, and each reel's. `want(media_id, posted_at)` says whether to ask for a reel's insights
    this run: every run for its first 28 days, then only when its history is due, as older reels barely change."""
    me = fetch(IG + "me", {"fields": "user_id,followers_count,media_count", "access_token": token})
    account = {"followers": num(me.get("followers_count")), "views": None, "posts": num(me.get("media_count"))}
    media, after = [], None
    while len(media) < MAX_POSTS:
        params = {"fields": IG_FIELDS, "limit": 50, "access_token": token}
        if after:
            params["after"] = after
        got = fetch(IG + str(me.get("user_id") or "me") + "/media", params)
        media += got.get("data") or []
        paging = got.get("paging") or {}
        after = (paging.get("cursors") or {}).get("after") if paging.get("next") else None
        if not after:
            break
    posts, refused = [], set()
    for m in media:
        if m.get("media_product_type") != "REELS":
            continue   # photos and stories aren't tracked
        posted = when(m["timestamp"])
        row = {"post_id": m["id"], "posted_at": posted, "title": first_line(m.get("caption")), "url": m.get("permalink")}
        if want(m["id"], posted):
            row.update(reel_insights(token, m["id"], refused))
        # the reel's own counts are live; the insights' can be late
        if m.get("like_count") is not None:
            row["likes"] = num(m["like_count"])
        if m.get("comments_count") is not None:
            row["comments"] = num(m["comments_count"])
        posts.append(row)
    if refused:
        print("Instagram: left out %d insight(s) it wouldn't give: %s." % (len(refused), ", ".join(sorted(refused))))
    return account, posts


def keep_token(store, user_id, token, seed_hash, now, expires):
    store.upsert("social_tokens", [{"user_id": user_id, "platform": "instagram", "token": token, "seed_hash": seed_hash,
                                    "refreshed_at": iso(now), "expires_at": iso(expires) if expires else None}],
                 "user_id,platform")


def instagram_token(store, user_id, seed, now):
    """The token to use: the renewed one kept in social_tokens, or the INSTAGRAM_TOKEN secret when that's a new one.
    Renews it once a day, which keeps it working for 60 days from then."""
    seed_hash = hashlib.sha256(seed.encode()).hexdigest()
    rows = store.get("social_tokens", {"select": "token,seed_hash,refreshed_at", "user_id": "eq." + user_id,
                                       "platform": "eq.instagram"})
    if rows and rows[0]["seed_hash"] == seed_hash:
        token, refreshed = rows[0]["token"], when(rows[0]["refreshed_at"])
    else:
        token, refreshed = seed, now   # a new secret: it's renewed from tomorrow, once it's surely a day old
        keep_token(store, user_id, token, seed_hash, now, None)
    if now - refreshed >= RENEW_EVERY:
        try:
            got = fetch(IG + "refresh_access_token", {"grant_type": "ig_refresh_token", "access_token": token})
        except ApiError as e:
            if e.code == 190:
                raise
            print("Instagram: couldn't renew the login (%s). It'll try again next hour." % e)
        else:
            if got.get("access_token"):
                token = got["access_token"]
                expires = now + timedelta(seconds=int(got["expires_in"])) if got.get("expires_in") else None
                keep_token(store, user_id, token, seed_hash, now, expires)
                print("Instagram: login renewed.")
    return token


# ------------------------------------------------------------------ saving

def held(store, user_id, platform):
    rows = store.get("social_posts", {"select": "post_id,history_at," + ",".join(COLUMNS), "user_id": "eq." + user_id,
                                      "platform": "eq." + platform, "limit": 1000})
    return {r["post_id"]: r for r in rows}


def save(store, user_id, platform, account, posts, have, now):
    """Writes each video's latest numbers, adds them to its history when due, and adds the account's numbers.
    A number the platform didn't give this time keeps its last value. Returns (videos, added to history)."""
    stamp = iso(now)
    rows, checks = [], []
    for p in posts:
        old = have.get(p["post_id"]) or {}
        row = {"user_id": user_id, "platform": platform, "post_id": p["post_id"]}
        for c in COLUMNS:
            row[c] = p.get(c) if p.get(c) is not None else old.get(c)
        row["posted_at"] = iso(p["posted_at"])
        row["read_at"] = stamp
        history = when(old["history_at"]) if old.get("history_at") else None
        if due(p["posted_at"], history, now):
            row["history_at"] = stamp
            checks.append({"user_id": user_id, "platform": platform, "post_id": p["post_id"], "checked_at": stamp,
                           "age_h": round(max(0, (now - p["posted_at"]).total_seconds()) / 3600, 2),
                           **{c: row[c] for c in CHECKED}})
        else:
            row["history_at"] = old["history_at"]
        rows.append(row)
    store.upsert("social_posts", rows, "user_id,platform,post_id")   # first: the history rows point at these
    store.upsert("social_post_checks", checks, "user_id,platform,post_id,checked_at")
    store.upsert("social_account_checks", [{"user_id": user_id, "platform": platform, "checked_at": stamp, **account}],
                 "user_id,platform,checked_at")
    return len(rows), len(checks)


def report(store, user_id, platform, now, problem=None):
    row = {"user_id": user_id, "platform": platform, "ran_at": iso(now), "problem": problem}
    if problem is None:
        row["ok_at"] = iso(now)
    store.upsert("social_sync", [row], "user_id,platform")


# ------------------------------------------------------------------ main

def run_youtube(store, user_id, now):
    key = (os.environ.get("YOUTUBE_API_KEY") or "").strip()
    if not key:
        raise NotSetUp("Not set up yet: add the YOUTUBE_API_KEY secret on GitHub (%s)." % README)
    handle = os.environ.get("YOUTUBE_HANDLE") or "@footysketched"
    try:
        account, posts = youtube(key, handle)
    except ApiError as e:
        if e.reason in ("quotaExceeded", "dailyLimitExceeded"):
            raise Problem("YouTube's daily allowance is used up. It carries on tomorrow.") from None
        if e.status in (400, 403):
            raise Problem("YouTube won't take the API key (%s). Check the YOUTUBE_API_KEY secret, and that YouTube Data "
                          "API v3 is turned on for it (%s)." % (e, README)) from None
        raise
    return save(store, user_id, "youtube", account, posts, held(store, user_id, "youtube"), now)


def run_instagram(store, user_id, now):
    seed = (os.environ.get("INSTAGRAM_TOKEN") or "").strip()
    if not seed:
        raise NotSetUp("Not set up yet: add the INSTAGRAM_TOKEN secret on GitHub (%s)." % README)
    have = held(store, user_id, "instagram")

    def want(media_id, posted_at):
        old = have.get(media_id)
        if not old or now - posted_at <= DAILY_FOR:
            return True
        return due(posted_at, when(old["history_at"]) if old.get("history_at") else None, now)

    try:
        token = instagram_token(store, user_id, seed, now)
        account, posts = instagram(token, want)
    except ApiError as e:
        if e.code == 190 or e.status == 401:
            raise Problem("Instagram's login has stopped working. Make a new token and put it in the INSTAGRAM_TOKEN "
                          "secret on GitHub (%s)." % README) from None
        raise
    return save(store, user_id, "instagram", account, posts, have, now)


def main():
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SECRET_KEY")
    if not url or not key:
        sys.exit("SUPABASE_URL or SUPABASE_SECRET_KEY isn't set.")
    store = Store(url, key)
    user_id = store.user_id(os.environ.get("APP_USER", "George"))
    now = datetime.now(timezone.utc).replace(microsecond=0)
    failed = []
    for platform, run in (("youtube", run_youtube), ("instagram", run_instagram)):
        name = NAMES[platform]
        try:
            videos, added = run(store, user_id, now)
        except NotSetUp as e:
            report(store, user_id, platform, now, str(e))
            print("%s: not set up yet." % name)
        except Problem as e:
            report(store, user_id, platform, now, str(e))
            print("%s: %s" % (name, e))
            failed.append(name)
        except (ApiError, Failed) as e:
            report(store, user_id, platform, now, "The last update didn't work. It'll try again next hour.")
            print("%s: failed (%s)" % (name, e))
            failed.append(name)
        except Exception as e:
            report(store, user_id, platform, now, "The last update didn't work. It'll try again next hour.")
            print("%s: failed (%s)" % (name, type(e).__name__))
            failed.append(name)
        else:
            report(store, user_id, platform, now)
            print("%s: %d videos, %d added to their history." % (name, videos, added))
    if failed:
        sys.exit("These had a problem: %s." % ", ".join(failed))


if __name__ == "__main__":
    main()
