"""Posts the horse racing picks to the Telegram channel the greyhound bets go to (greyhounds/telegram_posts.py), in
the same style, in units at bet365 with Best Odds Guaranteed (horse_bets.pl_bog, as on the Horses page):

  - the day's picks, as soon as the 09:30 picks are made (horses-picks.yml runs this straight after picks.py), or
    a line saying there are none and why
  - each pick's result, once it's settled (horses.yml runs this after settle.py, every 30 minutes while races are
    finishing): won at the odds it was paid at, placed, lost, or void (a non-runner or an abandoned race)
  - the day's results, once every pick has one and the day's last race has gone off, with the month's and the
    running total. The greyhounds post their own day's results with their own totals: each sport's titles carry
    🐕 or 🐎, so the two read apart.
  - a correction if a pick is settled again differently (Sporting Life putting a result or an SP right)

Units: a pick's stake is 1 or 2 units each way, so 2 units on the win and 2 on the place: 4 units staked. A winner
or placer is paid at the better of the bet365 price taken and the bookmakers' SP (horses/settle.py). A void pick
isn't staked, so it's left out of the totals. Only the 09:30 picks are posted, and the totals count only picks that
were posted, from the first day posted.

What's been posted is kept in Supabase (gh_telegram, with the greyhounds' posts; the horse keys start with
"horse-"), recorded before each message is sent, so nothing goes out twice. Needs TELEGRAM_BOT_TOKEN and
TELEGRAM_CHAT_ID, as the greyhounds do; without them it does nothing. The run logs are public, so they show counts
only.

    python horses/telegram.py
"""
import html
import os
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(HERE, "..", "greyhounds"))  # after ours: it has a history.py and settle.py too
import supa  # noqa: E402
import telegram_posts as tg  # noqa: E402  (sending, recording and the units wording)

UK = ZoneInfo("Europe/London")

PICK_TIME = "0930"
SUMMARY_LATE_HOUR = 9   # a day's results still go out with the 09:40 morning job, even if a pick never settled
FIX_DAYS = 3            # how far back a pick settled again differently gets a correction
COLS = ("day,race_id,selection_id,horse,course,off_at,stake,b365_price,b365_frac,confidence,settled_at,result,pos,"
        "price_bog,pl_bog,dead_heat,settle_note")
ICON = {"won": "✅", "placed": "🟡", "lost": "❌", "void": "↩️"}
WORD = {"won": "a win", "placed": "a place", "lost": "a loss", "void": "void"}

signed, unit_word, short_day = tg.signed, tg.unit_word, tg.short_day


# ---------------------------------------------------------------- what a pick comes to

def bet_id(b):
    return "%s:%s" % (b["race_id"], b["selection_id"])


def off(b):
    return datetime.fromisoformat(str(b["off_at"]).replace("Z", "+00:00")).astimezone(UK)


def settled(b):
    """Its result is known: won, placed or lost with its units, or void."""
    return b.get("settled_at") is not None and (b.get("result") == "void" or b.get("pl_bog") is not None)


def units(b):
    return 0.0 if b["result"] == "void" else round(float(b["pl_bog"]), 2)


def staked(rows):
    return sum(2 * b["stake"] for b in rows)


def taken(b):
    return b.get("b365_frac") or ("%.2f" % float(b["b365_price"]) if b.get("b365_price") else "")


def paid(b, sp_frac=None):
    """The odds a winner or placer was paid at: bet365's price taken, or the SP when the SP was bigger."""
    price, bog = b.get("b365_price"), b.get("price_bog")
    if bog and price and float(bog) > float(price) + 1e-9:
        return sp_frac or "%.2f" % float(bog)
    return taken(b)


def ordinal(n):
    return "%d%s" % (n, "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th"))


def race_lines(b):
    """Time and course on one line, the horse on the next."""
    return ["%s %s" % (off(b).strftime("%H:%M"), html.escape(b["course"] or "")), html.escape(b["horse"] or "")]


def bet_block(b, now):
    """A pick in three lines: time and course, the horse, then bet365's price, the stake and the confidence."""
    bits = [taken(b), "%d %s each-way" % (b["stake"], unit_word(b["stake"]))]
    if b.get("confidence") is not None:
        bits.append("confidence %d/10" % b["confidence"])
    ran = " · already run" if off(b) <= now else ""
    return "\n".join(race_lines(b) + [" · ".join(x for x in bits if x) + ran])


def bets_text(title, rows, now):
    n = staked(rows)
    return "\n\n".join(["🐎 <b>%s</b>" % title] + [bet_block(b, now) for b in rows] + [
        "%d bet%s - %d %s staked" % (len(rows), "" if len(rows) == 1 else "s", n, unit_word(n))])


def no_bets_text(day, run):
    why = {"no races": "no GB jumps races today",
           "no snapshot of prices": "the 09:30 prices didn't come in"}.get(run.get("note") or "", "nothing had value at bet365's 09:30 prices")
    return "🐎 <b>No horse racing bets for %s</b>: %s." % (short_day(day), why)


def result_text(b, sp_frac=None, was=None):
    """Each on its own line. A winner: "OI OIII!", time and course, the horse, the odds it was paid at, units. A
    placer: "Placed", then where it finished and the odds. A loser: "Lost". Void: "Void" and why, stake back.
    was: (status, units) as posted before, for a correction."""
    status = b["result"]
    head = "%s <b>%s</b>" % (ICON[status], {"won": "OI OIII!", "placed": "Placed", "lost": "Lost", "void": "Void"}[status])
    if was:
        if was[0] != status:
            change = "the result is now %s, not %s" % (WORD[status], WORD.get(was[0], was[0]))
        else:
            change = "it comes to %s units, not %s" % (signed(units(b)), signed(float(was[1] or 0)))
        head = "<b>Correction for %s</b>: %s.\n%s" % (short_day(b["day"]), change, head)
    lines = [head] + race_lines(b)
    if status == "void":
        why = "Abandoned" if "abandon" in (b.get("settle_note") or "") else "Non-runner"
        return "\n".join(lines + ["%s: stake back" % why])
    dead = " (dead heat)" if b.get("dead_heat") else ""
    price = paid(b, sp_frac)
    if status == "won":
        lines.append("Won%s%s" % (" at " + price if price else "", dead))
    elif status == "placed":
        lines.append("Placed%s%s%s" % (" " + ordinal(b["pos"]) if b.get("pos") else "", " at " + price if price else "", dead))
    if "win only" in (b.get("settle_note") or ""):
        lines.append("Too few ran for places: settled win only")
    u = units(b)
    return "\n".join(lines + ["<b>%s %s</b>" % (signed(u), unit_word(u))])


def tally(rows):
    """"8 units staked - 10.40 units returned - +2.40 units", for the settled picks that weren't void."""
    s = [b for b in rows if settled(b) and b["result"] != "void"]
    total = round(sum(units(b) for b in s), 2)
    back = round(staked(s) + total, 2)
    return "%d %s staked - %.2f %s returned - <b>%s %s</b>" % (
        staked(s), unit_word(staked(s)), back, unit_word(back), signed(total), unit_word(total))


def summary_text(day, rows, posted, now):
    mine = sorted([b for b in rows if bet_id(b) in posted and b["day"] == day], key=off)
    blocks = ["🐎 <b>Horse racing results for %s</b>" % short_day(day)]
    for b in mine:
        time_course, horse = race_lines(b)
        if not settled(b):
            blocks.append("➖ %s\n%s\nno result" % (time_course, horse))
        elif b["result"] == "void":
            blocks.append("↩️ %s\n%s\nvoid (%s)" % (time_course, horse, "abandoned" if "abandon" in (b.get("settle_note") or "") else "non-runner"))
        else:
            u = units(b)
            blocks.append("%s %s\n%s\n%s %s" % (ICON[b["result"]], time_course, horse, signed(u), unit_word(u)))
    upto = [b for b in rows if bet_id(b) in posted and b["day"] <= day]
    month = [b for b in upto if b["day"][:7] == day[:7]]
    blocks.append("\n".join(["%s: %s" % ("Today" if day == now.date().isoformat() else short_day(day), tally(mine)),
                              "%s: %s" % (date.fromisoformat(day).strftime("%B"), tally(month)),
                              "Total: " + tally(upto)]))
    return "\n\n".join(blocks)


# ---------------------------------------------------------------- Supabase

def pick_run(store, day):
    got = store.get("horse_pick_runs", {"day": "eq." + day, "pick_time": "eq." + PICK_TIME, "select": "picks,note"})
    return got[0] if got else None


def racing_over(store, day, now):
    """True once the day's last race has gone off."""
    last = store.get("horse_races", {"day": "eq." + day, "select": "off_at", "order": "off_at.desc", "limit": "1"})
    return not last or off(last[0]) <= now


def sp_frac(store, b):
    """Sporting Life's SP as a fraction, for a winner or placer paid at the SP."""
    if b["result"] not in ("won", "placed") or paid(b, "SP") != "SP":
        return None
    got = store.get("horse_results", {"race_id": "eq." + b["race_id"], "selection_id": "eq." + str(b["selection_id"]),
                                      "select": "sp_frac"})
    return (got[0].get("sp_frac") if got else None) or None


def run(store, now=None):
    if not tg.configured():
        print("Telegram: not set up (no TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID secret).")
        return
    now = now or datetime.now(UK)
    today = now.date().isoformat()
    yesterday = (now.date() - timedelta(days=1)).isoformat()
    rows = store.get_all("horse_bets", {"select": COLS, "pick_time": "eq." + PICK_TIME}, "day,race_id,selection_id")
    p = tg.Poster(store, now)

    def posted():
        return {r for k, x in p.posts.items() if k.startswith(("horse-bets:", "horse-bet:")) for r in (x["race_ids"] or [])}

    try:
        for day in (yesterday, today):
            todays = sorted([b for b in rows if b["day"] == day], key=off)
            if day == today:
                # The day's picks, as soon as the 09:30 run has made them.
                run_ = pick_run(store, day) if "horse-bets:" + day not in p.posts else None
                if run_ is not None:
                    if todays:
                        p.post("horse-bets:" + day, day, bets_text("Horse racing bets for %s" % short_day(day), todays, now),
                               "list", [bet_id(b) for b in todays])
                    else:
                        p.post("horse-bets:" + day, day, no_bets_text(day, run_), "list")
                # A pick that wasn't in the list: the picks made again by hand.
                if "horse-bets:" + day in p.posts:
                    for b in todays:
                        if bet_id(b) not in posted():
                            p.post("horse-bet:" + bet_id(b), day, "🐎 <b>Added horse racing bet</b>\n\n" + bet_block(b, now),
                                   "added", [bet_id(b)])
            out = posted()
            mine = [b for b in todays if bet_id(b) in out]
            # Each result, once settled.
            for b in mine:
                if settled(b) and "horse-result:" + bet_id(b) not in p.posts:
                    p.post("horse-result:" + bet_id(b), day, result_text(b, sp_frac(store, b)), "result", [bet_id(b)],
                           b["result"], units(b))
            # The day's results, once they're all in and the last race has gone off (or with the next morning's
            # job, if one never comes).
            if mine and "horse-day:" + day not in p.posts:
                late = day < today and now.hour >= SUMMARY_LATE_HOUR
                if (all(settled(b) for b in mine) and racing_over(store, day, now)) or late:
                    p.post("horse-day:" + day, day, summary_text(day, rows, out, now), "day")
        # Corrections: a pick settled again with a different result or units from the ones posted.
        recent = (now.date() - timedelta(days=FIX_DAYS)).isoformat()
        by_id = {bet_id(b): b for b in rows}
        for key, post in list(p.posts.items()):
            if not key.startswith("horse-result:") or str(post["day"])[:10] < recent:
                continue
            b = by_id.get(key[len("horse-result:"):])
            if not b or not settled(b):
                continue
            was = (post.get("status"), post.get("units"))
            if b["result"] == was[0] and abs(units(b) - float(was[1] or 0)) < 0.005:
                continue
            fix = "horse-fix:%s:%s:%.2f" % (bet_id(b), b["result"], units(b))
            if fix not in p.posts:
                p.post(fix, b["day"], result_text(b, sp_frac(store, b), was=was), "correction", [bet_id(b)], b["result"], units(b))
            post = dict(post, status=b["result"], units=units(b))
            store.upsert(tg.TABLE, [post], "key")
            p.posts[key] = post
    finally:
        names = {"list": "bets list", "added": "added bet", "result": "result", "day": "day's results", "correction": "correction"}
        done = ", ".join("%d %s%s" % (n, names[k], "" if n == 1 else "s") for k, n in p.counts.items())
        print("Telegram (horses): %s." % (done or "nothing new to post"))


if __name__ == "__main__":
    run(supa.store())
