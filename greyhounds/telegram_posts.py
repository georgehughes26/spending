"""Posts the bets to a Telegram channel, in units, at bet365 with Best Odds Guaranteed:

  - the day's bets, once they're picked (by 08:00), and any bet picked later in the day on its own
  - each bet's result, once it's known (the first result on the day, from bet365 or Betfair): won at its odds,
    lost, or void (our dog didn't run: the stake back), and the units, without the winner
  - the day's results once they're all in, with the month's and the running total
  - a correction if GBGB's official result the next morning differs from the one posted: a win that was a loss
    or the other way round, or a dog that didn't run (its trap left empty is only seen then)

Units: a bet's stake is 1 or 2 units (the bet rule in bets.py). A winner is paid at the bigger of the first
bet365 price and the bookmaker SP, as on the Bets page (pl_b365). A bet that never had a bet365 price is
paid at the bookmaker SP. Every bet is posted and counted, as on the Bets page; one whose race had already
run when it was posted (the job was late) is marked "already run". A void bet isn't staked, so it's left out of
the totals. Totals count from the first day posted.

Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (GitHub secrets; several chats can be given, comma separated).
Without them it does nothing. What has been posted is kept in Supabase (gh_telegram) before it's sent, so a
run never posts anything twice. The run logs are public, so they show counts only.
"""
import html
import json
import os
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta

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


def send(text):
    """Posts one message to each chat. Never puts the token in an error."""
    token = os.environ["TELEGRAM_BOT_TOKEN"].strip()
    chats = [c.strip() for c in os.environ["TELEGRAM_CHAT_ID"].split(",") if c.strip()]
    for i, chat in enumerate(chats):
        body = json.dumps({"chat_id": chat, "text": text, "parse_mode": "HTML",
                           "link_preview_options": {"is_disabled": True}}).encode()
        req = urllib.request.Request("https://api.telegram.org/bot%s/sendMessage" % token, data=body,
                                     headers={"Content-Type": "application/json"})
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
        if not answer.get("ok"):
            why = "Telegram said %s: %s" % (answer.get("error_code", "no"), str(answer.get("description") or "")[:100])
            # Once one chat has it, a retry would post it there twice, so it counts as maybe sent.
            raise (Unknown if i else Refused)(why)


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
    return "\n\n".join(["<b>%s</b>" % title] + [bet_block(b, now) for b in rows] + [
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
    blocks = ["<b>Results for %s</b>" % short_day(day)]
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
        self.posts = {p["key"]: p for p in store.get_all(TABLE, {"select": "key,day,race_ids,status,units,sent"}, "key")}
        self.counts = {}
        self.sent_any = False

    def post(self, key, day, text, what, race_ids=(), status=None, units_=None):
        """Records the post, then sends it, so a failed run can't send it twice."""
        row = {"key": key, "day": day, "race_ids": list(race_ids), "status": status, "units": units_, "sent": False,
               "posted_at": datetime.now().astimezone().isoformat()}
        self.store.upsert(TABLE, [row], "key")
        if self.sent_any:
            time.sleep(GAP_S)
        try:
            send(text)
        except Refused:
            self.store.delete(TABLE, key="eq." + key)  # nothing went out: try again next run
            raise
        self.sent_any = True
        row["sent"] = True
        self.store.upsert(TABLE, [row], "key")
        self.posts[key] = row
        self.counts[what] = self.counts.get(what, 0) + 1

    def posted_bets(self):
        return {r for k, p in self.posts.items() if k.startswith(("bets:", "bet:")) for r in (p["race_ids"] or [])}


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
        for day in (yesterday, today):
            todays = sorted([b for b in rows if b["date"] == day], key=start)
            if day == today:
                # The day's bets, once they're picked.
                if "bets:" + day not in p.posts and picked(con, day):
                    if todays:
                        p.post("bets:" + day, day, bets_text("Bets for %s" % short_day(day), todays, now), "list",
                               [b["race_id"] for b in todays])
                    else:
                        p.post("bets:" + day, day, "<b>No bets for %s</b>: no pick reached %d%%." % (
                            short_day(day), round(100 * bets.BET_MIN)), "list")
                # A bet that wasn't in the list: picked later (a race that came on later), or left out by an
                # older version of this that only listed bets still to run.
                if "bets:" + day in p.posts:
                    for b in todays:
                        if b["race_id"] not in p.posted_bets():
                            p.post("bet:" + b["race_id"], day, "<b>Added bet</b>\n\n" + bet_block(b, now), "added", [b["race_id"]])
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
        names = {"list": "bets list", "added": "added bet", "result": "result", "day": "day's results", "correction": "correction"}
        done = ", ".join("%d %s%s" % (n, names[k], "" if n == 1 else "s") for k, n in p.counts.items())
        print("Telegram: %s." % (done or "nothing new to post"))
