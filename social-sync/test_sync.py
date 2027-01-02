"""Checks for sync.py, with fake YouTube, Instagram and Supabase. Run: python3 social-sync/test_sync.py"""
import contextlib
import io
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync  # noqa: E402

KEY, TOKEN, NEW_TOKEN, RENEWED = "yt-key-SECRET", "ig-token-SECRET", "ig-token-NEW-SECRET", "ig-token-RENEWED-SECRET"
NOW = datetime(2027, 1, 2, 18, 23, tzinfo=timezone.utc)
USER = "u1"
results = []


def check(name, ok):
    results.append((name, bool(ok)))
    print("%s  %s" % ("ok  " if ok else "FAIL", name))


class FakeStore:
    """Keeps rows per table, keyed by the on_conflict columns; get() understands eq. filters."""

    def __init__(self):
        self.tables = {}

    def get(self, table, params):
        rows = list(self.tables.get(table, {}).values())
        for k, v in params.items():
            if isinstance(v, str) and v.startswith("eq."):
                rows = [r for r in rows if str(r.get(k)) == v[3:]]
        return [dict(r) for r in rows]

    def upsert(self, table, rows, on_conflict):
        keys = on_conflict.split(",")
        t = self.tables.setdefault(table, {})
        for r in rows:
            k = tuple(r[c] for c in keys)
            t[k] = {**t.get(k, {}), **r}

    def rows(self, table):
        return list(self.tables.get(table, {}).values())


class Api:
    """Answers sync.fetch like YouTube and Instagram would."""

    def __init__(self):
        self.calls = []
        self.refuse_metric = None       # Instagram won't give this metric
        self.no_insights = set()        # reels with no insights yet
        self.token_dead = False
        self.quota = False
        self.yt_videos = [
            ("v1", "2027-01-01T21:30:00Z", "Man United's grey kit", "PT1M11S", 815, 7, 0),
            ("v2", "2027-01-02T18:00:00Z", "The prank call", "PT1M6S", 40, 1, 0),
        ]
        self.reels = [
            {"id": "m1", "caption": "Man United's grey kit 😂\nMore below #football #footy", "media_type": "VIDEO",
             "media_product_type": "REELS", "permalink": "https://instagram.com/reel/m1", "timestamp": "2027-01-01T21:20:00+0000",
             "like_count": 90, "comments_count": 4},
            {"id": "p1", "caption": "A photo", "media_type": "IMAGE", "media_product_type": "FEED",
             "permalink": "https://instagram.com/p/p1", "timestamp": "2027-01-01T10:00:00+0000"},
        ]

    def __call__(self, url, params):
        self.calls.append((url, dict(params)))
        if url.startswith(sync.YT):
            if self.quota:
                raise sync.ApiError(403, 403, "quotaExceeded")
            assert params["key"] == KEY
            what = url[len(sync.YT):]
            if what == "channels":
                return {"items": [{"contentDetails": {"relatedPlaylists": {"uploads": "UU1"}},
                                   "statistics": {"subscriberCount": "12", "viewCount": "855", "videoCount": "2",
                                                  "hiddenSubscriberCount": False}}]}
            if what == "playlistItems":
                return {"items": [{"contentDetails": {"videoId": v[0]}} for v in self.yt_videos]}
            if what == "videos":
                ids = params["id"].split(",")
                return {"items": [{"id": v[0], "snippet": {"publishedAt": v[1], "title": v[2]},
                                   "contentDetails": {"duration": v[3]},
                                   "statistics": {"viewCount": str(v[4]), "likeCount": str(v[5]), "commentCount": str(v[6])}}
                                  for v in self.yt_videos if v[0] in ids]}
        if url.startswith(sync.IG):
            if self.token_dead:
                raise sync.ApiError(400, 190)
            what = url[len(sync.IG):]
            if what == "refresh_access_token":
                assert params["grant_type"] == "ig_refresh_token"
                return {"access_token": RENEWED, "token_type": "bearer", "expires_in": 5183944}
            if what == "me":
                return {"user_id": "178", "followers_count": 30, "media_count": 2}
            if what == "178/media":
                return {"data": self.reels, "paging": {"cursors": {"after": "x"}}}
            if what.endswith("/insights"):
                media = what.split("/")[0]
                metrics = params["metric"].split(",")
                if media in self.no_insights or (self.refuse_metric and self.refuse_metric in metrics):
                    raise sync.ApiError(400, 100)
                values = {"views": 1639, "reach": 1200, "likes": 88, "comments": 3, "shares": 12, "saved": 9,
                          "ig_reels_avg_watch_time": 16470, "reels_skip_rate": 41.5}
                return {"data": [{"name": m, "period": "lifetime", "values": [{"value": values[m]}]} for m in metrics]}
        raise AssertionError("unexpected call " + url)


def env(**values):
    for k in ("YOUTUBE_API_KEY", "INSTAGRAM_TOKEN", "YOUTUBE_HANDLE"):
        os.environ.pop(k, None)
    os.environ.update(values)


# ---- helpers
check("duration PT1M11S", sync.seconds("PT1M11S") == 71)
check("duration PT59S / PT1H2M3S / P0D", (sync.seconds("PT59S"), sync.seconds("PT1H2M3S"), sync.seconds("P0D")) == (59, 3723, 0))
check("duration nonsense", sync.seconds("") is None and sync.seconds("P") is None)
check("caption first line without hashtags", sync.first_line("Grey kit 😂 #football\nmore") == "Grey kit 😂")
check("caption of only hashtags", sync.first_line("#a #b\nSecond line") == "Second line")
check("Instagram time", sync.when("2027-01-01T21:20:00+0000") == datetime(2027, 1, 1, 21, 20, tzinfo=timezone.utc))
posted = NOW - timedelta(hours=5)
check("due: never checked", sync.due(posted, None, NOW))
check("due: hourly in the first 2 days", sync.due(posted, NOW - timedelta(minutes=55), NOW)
      and not sync.due(posted, NOW - timedelta(minutes=30), NOW))
old = NOW - timedelta(days=10)
check("due: daily to 28 days", sync.due(old, NOW - timedelta(hours=24), NOW) and not sync.due(old, NOW - timedelta(hours=5), NOW))
older = NOW - timedelta(days=40)
check("due: weekly after", sync.due(older, NOW - timedelta(days=7), NOW) and not sync.due(older, NOW - timedelta(days=3), NOW))

# ---- a full run
api = Api()
sync.fetch = api
store = FakeStore()
env(YOUTUBE_API_KEY=KEY, INSTAGRAM_TOKEN=TOKEN)
out = io.StringIO()
with contextlib.redirect_stdout(out):
    yt = sync.run_youtube(store, USER, NOW)
    ig = sync.run_instagram(store, USER, NOW)
posts = {(r["platform"], r["post_id"]): r for r in store.rows("social_posts")}
check("YouTube: both videos saved, both added to history", yt == (2, 2))
check("YouTube: numbers and length", posts[("youtube", "v1")]["views"] == 815 and posts[("youtube", "v1")]["duration_s"] == 71
      and posts[("youtube", "v1")]["url"] == "https://www.youtube.com/shorts/v1")
check("Instagram: only the reel, not the photo", ig == (1, 1) and ("instagram", "p1") not in posts)
m1 = posts[("instagram", "m1")]
check("Instagram: insights", (m1["views"], m1["reach"], m1["shares"], m1["saves"]) == (1639, 1200, 12, 9))
check("Instagram: the reel's own likes and comments win", (m1["likes"], m1["comments"]) == (90, 4))
check("Instagram: watch time in seconds, skip rate", m1["avg_watch_s"] == 16.47 and m1["skip_rate"] == 41.5)
check("Instagram: title from the caption", m1["title"] == "Man United's grey kit 😂")
accounts = {r["platform"]: r for r in store.rows("social_account_checks")}
check("accounts saved", accounts["youtube"]["followers"] == 12 and accounts["youtube"]["views"] == 855
      and accounts["instagram"]["followers"] == 30)
check("every post row has the same columns", len({tuple(sorted(r)) for r in store.rows("social_posts")}) == 1)
check("history rows match the posts", len(store.rows("social_post_checks")) == 3)
ages = {r["post_id"]: r["age_h"] for r in store.rows("social_post_checks")}
check("history rows carry the video's age in hours", ages["v1"] == 20.88 and ages["v2"] == 0.38)
tok = store.rows("social_tokens")[0]
check("new token kept, not renewed on its first day", tok["token"] == TOKEN and not any(
    c[0].endswith("refresh_access_token") for c in api.calls))

# ---- an hour later: history added again (first 2 days); a missing number keeps its last value
later = NOW + timedelta(minutes=58)
api.no_insights = {"m1"}
with contextlib.redirect_stdout(out):
    sync.run_instagram(store, USER, later)
m1 = {(r["platform"], r["post_id"]): r for r in store.rows("social_posts")}[("instagram", "m1")]
check("no insights this time: last numbers kept", m1["views"] == 1639 and m1["shares"] == 12)
api.no_insights = set()
api.calls.clear()
with contextlib.redirect_stdout(out):
    sync.run_instagram(store, USER, later + timedelta(minutes=5))
asked = [c[1]["metric"] for c in api.calls if c[0].endswith("/insights")]
check("a reel with no insights yet doesn't get metrics left out", asked == [",".join(sync.IG_METRICS)])

# ---- 20 minutes after the last YouTube run: not due, so no history, but numbers still updated
api.yt_videos[0] = api.yt_videos[0][:4] + (900,) + api.yt_videos[0][5:]
with contextlib.redirect_stdout(out):
    n, added = sync.run_youtube(store, USER, NOW + timedelta(minutes=20))
v1 = {(r["platform"], r["post_id"]): r for r in store.rows("social_posts")}[("youtube", "v1")]
check("not due yet: no history added, numbers updated", added == 0 and v1["views"] == 900)

# ---- a metric Instagram refuses is left out, the rest still come
api.refuse_metric = "reels_skip_rate"
store2 = FakeStore()
with contextlib.redirect_stdout(out):
    sync.run_instagram(store2, USER, NOW)
m1 = store2.rows("social_posts")[0]
check("refused metric left out, others kept", m1["views"] == 1639 and m1["skip_rate"] is None)
check("the log names the refused metric", "reels_skip_rate" in out.getvalue())
api.refuse_metric = None

# ---- token renewal after a day, and a new secret takes over
with contextlib.redirect_stdout(out):
    sync.run_instagram(store, USER, NOW + timedelta(days=1, minutes=5))
tok = store.rows("social_tokens")[0]
check("renewed after a day", tok["token"] == RENEWED and tok["expires_at"] is not None)
used = [c[1].get("access_token") for c in api.calls if c[0] == sync.IG + "me"][-1]
check("the renewed token is used", used == RENEWED)
env(YOUTUBE_API_KEY=KEY, INSTAGRAM_TOKEN=NEW_TOKEN)
with contextlib.redirect_stdout(out):
    sync.run_instagram(store, USER, NOW + timedelta(days=2))
used = [c[1].get("access_token") for c in api.calls if c[0] == sync.IG + "me"][-1]
check("a new INSTAGRAM_TOKEN secret takes over", used == NEW_TOKEN and store.rows("social_tokens")[0]["token"] == NEW_TOKEN)

# ---- problems, in words for the tab, and the run's exit
api.token_dead = True
try:
    with contextlib.redirect_stdout(out):
        sync.run_instagram(store, USER, NOW)
    check("dead token: says so", False)
except sync.Problem as e:
    check("dead token: says to make a new one", "INSTAGRAM_TOKEN" in str(e))
api.token_dead = False
api.quota = True
try:
    with contextlib.redirect_stdout(out):
        sync.run_youtube(store, USER, NOW)
    check("quota: says so", False)
except sync.Problem as e:
    check("quota used up: says it carries on tomorrow", "tomorrow" in str(e))
api.quota = False

env()
try:
    sync.run_youtube(store, USER, NOW)
    check("no key: not set up", False)
except sync.NotSetUp as e:
    check("no key: not set up, says which secret", "YOUTUBE_API_KEY" in str(e))


class MainStore(FakeStore):
    def __init__(self, url, key):
        super().__init__()
        MainStore.last = self

    def user_id(self, name):
        return USER


sync.Store = MainStore
os.environ.update(SUPABASE_URL="https://x.supabase.co", SUPABASE_SECRET_KEY="sb_secret_x")
env()
with contextlib.redirect_stdout(out):
    try:
        sync.main()
        exited = None
    except SystemExit as e:
        exited = e.code
status = {r["platform"]: r for r in MainStore.last.rows("social_sync")}
check("nothing set up: run doesn't fail, the tab says so", exited is None and "Not set up" in status["youtube"]["problem"]
      and "Not set up" in status["instagram"]["problem"])

env(YOUTUBE_API_KEY=KEY, INSTAGRAM_TOKEN=TOKEN)
api.token_dead = True
with contextlib.redirect_stdout(out):
    try:
        sync.main()
        exited = None
    except SystemExit as e:
        exited = e.code
status = {r["platform"]: r for r in MainStore.last.rows("social_sync")}
check("Instagram broken: run fails naming it, YouTube still saved", exited is not None and "Instagram" in str(exited)
      and status["youtube"]["problem"] is None and status["youtube"]["ok_at"] and status["instagram"]["problem"])
api.token_dead = False


def boom(url, params):
    raise ValueError("http://x/?access_token=" + TOKEN)


sync.fetch = boom
with contextlib.redirect_stdout(out):
    try:
        sync.main()
    except SystemExit:
        pass

log = out.getvalue()
check("the log never shows a key or token", not any(s in log for s in (KEY, TOKEN, NEW_TOKEN, RENEWED)))
check("the log never shows numbers or titles", "1639" not in log and "grey kit" not in log.lower())

bad = [n for n, ok in results if not ok]
print("\n%s" % ("all passed" if not bad else "%d failed" % len(bad)))
sys.exit(1 if bad else 0)
