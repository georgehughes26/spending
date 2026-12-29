"""Posts the bets to a Telegram channel, in units, at bet365 with Best Odds Guaranteed:

  - the day's bets, once they're picked (by 08:00), and any bet picked later in the day on its own
  - each bet's result, once it's known (the first result on the day, from bet365 or Betfair): won at its odds,
    lost, or void (our dog didn't run: the stake back), and the units, without the winner
  - the day's results once they're all in, with the month's and the running total. The horse racing picks go to
    the same channel (horses/telegram.py) with their own results and totals, so each sport's titles carry 🐕 or 🐎.
  - a correction if GBGB's official result the next morning differs from the one posted: a win that was a loss
    or the other way round, or a dog that didn't run (its trap left empty is only seen then)

Units: a bet's stake is 1 or 2 units (the bet rule in bets.py). A winner is paid at the bigger of the first
bet365 price and the bookmaker SP, as on the Bets page (pl_b365). A bet that never had a bet365 price is
paid at the bookmaker SP. Every bet is posted and counted, as on the Bets page; one whose race had already
run when it was posted (the job was late) is marked "already run". A void bet isn't staked, so it's left out of
the totals. Totals count from the first day posted.

Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (GitHub secrets; several chats can be given, comma separated).
Without them it does nothing. What has been posted is kept in Supabase (gh_telegram) before it's sent, so a
run never posts anything twice, with each message's id in each chat (messages, from 15 Dec 2026) so it can be
edited. The run logs are public, so they show counts only.

Handicap races (HC/HP) were left out of the bets on 15 Dec 2026, and the posts already sent about them are edited
once (fix_handicap_posts): a handicap bet's own posts say it's removed, and the bets lists and day results it was
in are written again without it. Posts sent before message ids were kept are found by matching_ids.
"""
import html
import json
import os
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import bets

TABLE = "gh_telegram"
SUMMARY_LATE_HOUR = 12  # a day's results are posted by noon the next day, even if a bet never got one (a void race)
GAP_S = 1.1             # between messages: Telegram allows about 20 a minute in a channel


class Refused(Exception):
    """Telegram answered no, so nothing was posted: it's tried again on the next run."""


class Unknown(Exception):
    """Telegram couldn't be reached, so the post may or may not have gone out: it isn't tried again."""


def configured():
    return bool(os.environ.get("TELEGRAM_BOT_TOKEN") and os.environ.get("TELEGRAM_CHAT_ID"))


def chats():
    return [c.strip() for c in os.environ["TELEGRAM_CHAT_ID"].split(",") if c.strip()]


def api(method, payload):
    """One call to Telegram's Bot API, as its answer ({"ok": ...}). When Telegram asks for a wait (429), waits and
    asks again. Never puts the token in an error."""
    token = os.environ["TELEGRAM_BOT_TOKEN"].strip()
    for _ in range(5):
        req = urllib.request.Request("https://api.telegram.org/bot%s/%s" % (token, method),
                                     data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                answer = json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                answer = json.loads(e.read() or b"{}")
            except ValueError:
                answer = {}
            answer.setdefault("error_code", e.code)
        except (urllib.error.URLError, OSError) as e:
            raise Unknown("Couldn't reach Telegram (%s)" % type(getattr(e, "reason", e)).__name__) from None
        if answer.get("error_code") != 429:
            return answer
        time.sleep(min(60, int((answer.get("parameters") or {}).get("retry_after") or 5)) + 1)
    return answer


def why(answer):
    return "Telegram said %s: %s" % (answer.get("error_code", "no"), str(answer.get("description") or "")[:100])


def send(text):
    """Posts one message to each chat. Returns {chat: message id}."""
    sent = {}
    for i, chat in enumerate(chats()):
        answer = api("sendMessage", {"chat_id": chat, "text": text, "parse_mode": "HTML",
                                     "link_preview_options": {"is_disabled": True}})
        if not answer.get("ok"):
            # Once one chat has it, a retry would post it there twice, so it counts as maybe sent.
            raise (Unknown if i else Refused)(why(answer))
        sent[chat] = (answer.get("result") or {}).get("message_id")
    return sent


def edit(messages, text):
    """Rewrites a message already sent, in each chat ({chat: message id}). Unchanged text is fine."""
    for chat in chats():
        answer = api("editMessageText", {"chat_id": chat, "message_id": messages[chat], "text": text,
                                         "parse_mode": "HTML", "link_preview_options": {"is_disabled": True}})
        if not answer.get("ok") and "not modified" not in str(answer.get("description") or "").lower():
            raise Refused(why(answer))


def whose(chat, message_id):
    """Whether a message in a chat is one this bot sent ("mine"), someone else's or a service message ("other"), or
    isn't there ("none"). Asks Telegram to take buttons off it: the bot's posts have none, so nothing changes."""
    answer = api("editMessageReplyMarkup", {"chat_id": chat, "message_id": message_id})
    d = str(answer.get("description") or "").lower()
    if answer.get("ok") or "not modified" in d:
        return "mine"
    if "not found" in d:
        return "none"
    if "can't be edited" in d or "cant be edited" in d:
        return "other"
    raise Refused(why(answer))


# ---------------------------------------------------------------- what a bet comes to

def units(b):
    """Units won or lost at bet365 with Best Odds Guaranteed, or at the bookmaker SP without a bet365 price.
    None until it's known."""
    return b["pl_b365"] if b["b365"] is not None else b["pl_bookie"]


def settled(b):
    """Its result is known: won or lost with its units, or void."""
    return b["status"] == "void" or (b["status"] in ("won", "lost") and units(b) is not None)


RESULT_WORD = {"won": "a win", "lost": "a loss", "void": "void (a non-runner)"}  # for a correction


def start(b):
    return datetime.strptime("%s %s" % (b["date"], b["time"]), "%Y-%m-%d %H:%M")


def odds(price, frac):
    return frac or ("%.2f" % price)


def signed(v):
    return ("+%.2f" if v > 0 else "−%.2f" if v < 0 else "%.2f") % abs(v)


def unit_word(v):
    return "unit" if abs(v) == 1 else "units"


def race_lines(b):
    """Time and track on one line, trap and dog on the next."""
    return ["%s %s" % (b["time"], html.escape(b["track"])), "T%s %s" % (b["trap"], html.escape(b["dog"] or ""))]


def short_day(d):
    return date.fromisoformat(d).strftime("%a %-d %b")


def bet_block(b, now):
    """A bet in three lines: time and track, trap and dog, then win chance and stake."""
    ran = " · already run" if start(b) <= now else ""
    return "\n".join(race_lines(b) + ["%d%% · %d %s%s" % (b["chance"], b["stake"], unit_word(b["stake"]), ran)])


def bets_text(title, rows, now):
    return "\n\n".join(["🐕 <b>%s</b>" % title] + [bet_block(b, now) for b in rows] + [
        "%d bet%s - %d %s staked" % (len(rows), "" if len(rows) == 1 else "s", staked(rows), unit_word(staked(rows)))])


def paid(b):
    """The odds a winner was paid at: the bigger of its first bet365 price and the bookmaker SP, or the SP if
    there was no bet365 price."""
    sp = b["bookie_sp_text"] or (odds(b["bookie_sp"], "") if b["bookie_sp"] else "")
    if b["b365"] is None or (b["bookie_sp"] and b["bookie_sp"] > b["b365"]):
        return sp
    return odds(b["b365"], b["b365_frac"])


def result_text(b, was=None):
    """Each on its own line. A winner: "OI OIII!", time and track, trap and dog, the odds it was paid at, units.
    A loser: "Lost", time and track, trap and dog, units. Void: "Void", time and track, trap and dog, "Non-runner:
    stake back". was: the status posted before, for a correction."""
    won = b["status"] == "won"
    if b["status"] == "void":
        head = "↩️ <b>Void</b>"
    else:
        head = "✅ <b>OI OIII!</b>" if won else "❌ <b>Lost</b>"
    if was:
        head = "<b>Correction for %s</b>: the official result is %s, not %s.\n%s" % (
            short_day(b["date"]), RESULT_WORD[b["status"]], RESULT_WORD.get(was, was), head)
    lines = [head] + race_lines(b)
    if b["status"] == "void":
        return "\n".join(lines + ["Non-runner: stake back"])
    u = units(b)
    if won:
        price = paid(b)
        lines.append("Won%s%s" % (" at " + price if price else "", " (dead heat, stake split)" if " / " in (b["winner"] or "") else ""))
    return "\n".join(lines + ["<b>%s %s</b>" % (signed(u), unit_word(u))])


def staked(rows):
    return sum(b["stake"] for b in rows)


def tally(rows):
    """The settled bets' units staked, returned (staked plus profit) and won or lost:
    "10 units staked - 12.50 units returned - +2.50 units"."""
    s = [b for b in rows if settled(b) and b["status"] != "void"]
    total = round(sum(units(b) for b in s), 2)
    back = round(staked(s) + total, 2)
    return "%d %s staked - %.2f %s returned - <b>%s %s</b>" % (
        staked(s), unit_word(staked(s)), back, unit_word(back), signed(total), unit_word(total))


def summary_text(day, rows, posted, now):
    mine = sorted([b for b in rows if b["race_id"] in posted and b["date"] == day], key=start)
    blocks = ["🐕 <b>Greyhound results for %s</b>" % short_day(day)]
    for b in mine:
        time_track, trap_dog = race_lines(b)
        if b["status"] == "void":
            blocks.append("↩️ %s\n%s\nvoid (non-runner)" % (time_track, trap_dog))
        elif settled(b):
            u = units(b)
            blocks.append("%s %s\n%s\n%s %s" % ("✅" if b["status"] == "won" else "❌", time_track, trap_dog, signed(u), unit_word(u)))
        else:
            blocks.append("➖ %s\n%s\nno result" % (time_track, trap_dog))
    upto = [b for b in rows if b["race_id"] in posted and b["date"] <= day]
    month = [b for b in upto if b["date"][:7] == day[:7]]
    blocks.append("\n".join(["%s: %s" % ("Today" if day == now.date().isoformat() else short_day(day), tally(mine)),
                              "%s: %s" % (date.fromisoformat(day).strftime("%B"), tally(month)),
                              "Total: " + tally(upto)]))
    return "\n\n".join(blocks)


# ---------------------------------------------------------------- posting, once each

class Poster:
    def __init__(self, store, now):
        self.store, self.now = store, now
        cols = "key,day,race_ids,status,units,sent,posted_at"
        try:
            got = store.get_all(TABLE, {"select": cols + ",messages"}, "key")
            self.ids = True     # gh_telegram.messages: supabase/migration_greyhounds_telegram_ids.sql
        except Exception as e:
            if "messages" not in str(e):
                raise
            got, self.ids = store.get_all(TABLE, {"select": cols}, "key"), False
        self.posts = {p["key"]: p for p in got}
        self.counts = {}
        self.sent_any = False

    def post(self, key, day, text, what, race_ids=(), status=None, units_=None):
        """Records the post, then sends it, so a failed run can't send it twice."""
        row = {"key": key, "day": day, "race_ids": list(race_ids), "status": status, "units": units_, "sent": False,
               "posted_at": datetime.now().astimezone().isoformat()}
        self.store.upsert(TABLE, [row], "key")
        self.pause()
        try:
            sent = send(text)
        except Refused:
            self.store.delete(TABLE, key="eq." + key)  # nothing went out: try again next run
            raise
        row["sent"] = True
        if self.ids:
            row["messages"] = sent
        self.store.upsert(TABLE, [row], "key")
        self.posts[key] = row
        self.counts[what] = self.counts.get(what, 0) + 1

    def posted_bets(self):
        return {r for k, p in self.posts.items() if k.startswith(("bets:", "bet:")) for r in (p["race_ids"] or [])}

    def messages_sent(self):
        """Every post that went out as a message (not the edit: records), oldest first."""
        return sorted([p for k, p in self.posts.items() if p.get("sent") and not k.startswith("edit:")],
                      key=lambda p: str(p.get("posted_at") or ""))

    def pause(self):
        if self.sent_any:
            time.sleep(GAP_S)
        self.sent_any = True


# ---------------------------------------------------------------- editing posts already sent

UK = ZoneInfo("Europe/London")
MATCH_MISSES = 10   # message ids in a row that aren't there: past the chat's last message


def matching_ids(p):
    """Gives each post sent before message ids were kept (gh_telegram.messages) its id in each chat. Telegram
    numbers a chat's messages in order, so the bot's own messages, found one id at a time (whose), are matched to
    the posts in the order they were sent. Only when the numbers agree exactly, and every id already known
    is where it should be; otherwise nothing is matched, and the log says so. Returns whether all have ids."""
    posts = p.messages_sent()
    if all(set(chats()) <= set(x.get("messages") or {}) for x in posts):
        return True
    found = {}
    for n, chat in enumerate(chats(), 1):
        mine, mid, misses = [], 0, 0
        while misses < MATCH_MISSES and mid < 5 * len(posts) + 50:
            mid += 1
            p.pause()
            kind = whose(chat, mid)
            misses = misses + 1 if kind == "none" else 0
            if kind == "mine":
                mine.append(mid)
        known = [(i, (x.get("messages") or {}).get(chat)) for i, x in enumerate(posts)]
        if len(mine) != len(posts) or any(m is not None and m != mine[i] for i, m in known):
            print("Telegram: chat %d has %d of the bot's messages for %d posts recorded, so old posts can't be "
                  "matched to them and aren't edited." % (n, len(mine), len(posts)))
            return False
        found[chat] = mine
    for i, x in enumerate(posts):
        if set(chats()) <= set(x.get("messages") or {}):
            continue
        x["messages"] = dict(x.get("messages") or {}, **{chat: found[chat][i] for chat in chats()})
        p.store.upsert(TABLE, [{k: x[k] for k in ("key", "day", "race_ids", "status", "units", "sent", "posted_at",
                                                  "messages")}], "key")
    print("Telegram: matched %d earlier posts to their messages." % len(posts))
    return True


def removed_text(b):
    time_track, trap_dog = race_lines(b)
    return "\n".join(["🚫 <b>Removed</b>: a handicap race", time_track, trap_dog,
                      "Handicap races (HC/HP) aren't covered, so this bet doesn't count."])


def sent_at(post):
    """When a post went out, in UK time, as the other times here are."""
    return datetime.fromisoformat(str(post["posted_at"])).astimezone(UK).replace(tzinfo=None)


def fix_handicap_posts(con, p, rows):
    """Once: the posts sent about bets in handicap races, which are left out from 15 Dec 2026. Each bet's own posts
    (added bet, result, correction) say it's removed; the bets lists it was in, and every day's results from the
    first such bet (their month's and running totals counted it), are written again from the bets as they are now.
    Each edit is recorded as edit:<key>, so it's done once."""
    gone = {b["race_id"]: b for b in bets.rows(con, handicaps=True)}
    posted = p.posted_bets()
    if not gone or not set(gone) & posted:
        return
    first = min(b["date"] for r, b in gone.items() if r in posted)
    todo = []
    for key, post in p.posts.items():
        if not post.get("sent") or key.startswith("edit:") or "edit:" + key in p.posts:
            continue
        kind, _, rest = key.partition(":")
        rid = rest.rsplit(":", 1)[0] if kind == "fix" else rest
        if kind in ("bet", "result", "fix") and rid in gone:
            todo.append((post, removed_text(gone[rid])))
        elif kind == "bets" and set(post.get("race_ids") or []) & set(gone):
            day, at = rest, sent_at(post)
            keep = sorted([b for b in rows if b["race_id"] in (post.get("race_ids") or [])], key=start)
            todo.append((post, bets_text("Greyhound bets for %s" % short_day(day), keep, at) if keep else
                         "🐕 <b>No greyhound bets for %s</b>: the only ones were in handicap races, which aren't covered." % short_day(day)))
        elif kind == "day" and rest >= first:
            todo.append((post, summary_text(rest, rows, posted, sent_at(post))))
    if not todo:
        return
    if not p.ids:
        print("Telegram: %d posts about handicap bets to edit, once supabase/migration_greyhounds_telegram_ids.sql "
              "has been run." % len(todo))
        return
    # Matching asks Telegram about every message in the channel, so after one that fails it waits for the next day.
    tried = "edit:unmatched:" + datetime.now().date().isoformat()
    if tried in p.posts:
        return
    try:
        matched = matching_ids(p)
    except (Refused, Unknown) as e:
        print("Telegram: earlier posts couldn't be matched to their messages (%s)." % e)
        matched = False
    if not matched:
        mark = {"key": tried, "day": tried[-10:], "race_ids": [], "sent": True,
                "posted_at": datetime.now().astimezone().isoformat()}
        p.store.upsert(TABLE, [mark], "key")
        p.posts[tried] = mark
        return
    for post, text in todo:
        p.pause()
        edit(post["messages"], text)
        p.store.upsert(TABLE, [{"key": "edit:" + post["key"], "day": post["day"], "race_ids": [], "sent": True,
                                "posted_at": datetime.now().astimezone().isoformat()}], "key")
        p.posts["edit:" + post["key"]] = {"key": "edit:" + post["key"], "sent": True}
        p.counts["edit"] = p.counts.get("edit", 0) + 1


def racing_over(con, day, now):
    """True once the day's last race has started, so no more bets can be picked for it."""
    last = con.execute("SELECT MAX(race_dt) FROM races WHERE substr(race_dt,1,10) = ?", (day,)).fetchone()[0]
    return not last or datetime.strptime(last[:16], "%Y-%m-%d %H:%M") <= now


def picked(con, day):
    return con.execute("""SELECT 1 FROM picks p JOIN races r ON r.race_id = p.race_id
                          WHERE p.source = 'model' AND p.mode = 'live' AND substr(r.race_dt,1,10) = ? LIMIT 1""",
                       (day,)).fetchone() is not None


def run(con, store, now=None):
    if not configured():
        print("Telegram: not set up (no TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID secret).")
        return
    now = now or datetime.now()
    today = now.date().isoformat()
    yesterday = (now.date() - timedelta(days=1)).isoformat()
    rows = bets.rows(con)
    p = Poster(store, now)
    try:
        try:
            fix_handicap_posts(con, p, rows)
        except (Refused, Unknown) as e:   # tried again next run; today's posts go out regardless
            print("Telegram: earlier posts not edited this run (%s)." % e)
        for day in (yesterday, today):
            todays = sorted([b for b in rows if b["date"] == day], key=start)
            if day == today:
                # The day's bets, once they're picked.
                if "bets:" + day not in p.posts and picked(con, day):
                    if todays:
                        p.post("bets:" + day, day, bets_text("Greyhound bets for %s" % short_day(day), todays, now), "list",
                               [b["race_id"] for b in todays])
                    else:
                        p.post("bets:" + day, day, "🐕 <b>No greyhound bets for %s</b>: no pick reached %d%%." % (
                            short_day(day), round(100 * bets.BET_MIN)), "list")
                # A bet that wasn't in the list: picked later (a race that came on later), or left out by an
                # older version of this that only listed bets still to run.
                if "bets:" + day in p.posts:
                    for b in todays:
                        if b["race_id"] not in p.posted_bets():
                            p.post("bet:" + b["race_id"], day, "🐕 <b>Added greyhound bet</b>\n\n" + bet_block(b, now), "added", [b["race_id"]])
            posted = p.posted_bets()
            mine = [b for b in todays if b["race_id"] in posted]
            # Each result, once known.
            for b in mine:
                if settled(b) and start(b) <= now and "result:" + b["race_id"] not in p.posts:
                    p.post("result:" + b["race_id"], day, result_text(b), "result", [b["race_id"]], b["status"], units(b))
            # The day's results, once they're all in and the day's racing is over (or by noon the next day, if
            # one never comes: a void race).
            if mine and "day:" + day not in p.posts:
                late = day < today and now.hour >= SUMMARY_LATE_HOUR
                if (all(settled(b) for b in mine) and racing_over(con, day, now)) or late:
                    p.post("day:" + day, day, summary_text(day, rows, posted, now), "day")
        # Corrections: GBGB's official result the next morning disagreeing with the one posted.
        recent = (now.date() - timedelta(days=3)).isoformat()
        by_id = {b["race_id"]: b for b in rows}
        for key, post in list(p.posts.items()):
            if not key.startswith("result:") or str(post["day"])[:10] < recent:
                continue
            b = by_id.get(key[len("result:"):])
            if b and settled(b) and b["result"] == "official" and b["status"] != post["status"]:
                fix = "fix:%s:%s" % (b["race_id"], b["status"])
                if fix not in p.posts:
                    p.post(fix, b["date"], result_text(b, was=post["status"]), "correction", [b["race_id"]], b["status"], units(b))
                    store.upsert(TABLE, [dict(post, status=b["status"], units=units(b))], "key")
    finally:
        names = {"list": "bets list", "added": "added bet", "result": "result", "day": "day's results", "correction": "correction",
                 "edit": "of the earlier posts edited (handicaps)"}
        done = ", ".join("%d %s%s" % (n, names[k], "" if n == 1 or k == "edit" else "s") for k, n in p.counts.items())
        print("Telegram: %s." % (done or "nothing new to post"))
