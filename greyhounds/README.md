# Greyhounds

Paper picks only. Results show on the app's **Greyhounds** page (`/greyhounds`), which has two views:

- **Picks**: £1 on each pick at SP, scored against the favourite and Racing Post's pick in the same races, and at Betfair SP with 5% commission taken off winnings.
- **Bets**: the betting rule, in units.

## The bet rule

The model (v4.1) picks one dog a race, once a day. That pick is a bet when its win chance is **40% or more (1 unit)**, or **50% or more (2 units)**. Win chances are rounded down to a whole percent (`db.chance_pct`), so 49.96% shows as 49 on a 1-unit bet. Races where fewer than half the dogs have form (coverage under 0.5) get no bet. Each bet is scored two ways:

| Price | Where it comes from | How it pays |
|---|---|---|
| **bet365** | The first price seen at bet365, from MoviOdds (`MOVIODDS_API_KEY`). Looked for every 15 minutes from 08:00 UK time (09:00 until 18 Dec 2026) until the race, then never changed. | Best Odds Guaranteed: the better of that price and the bookmaker SP. A winner's SP is always a real one, bet365's from its 1st place or GBGB's; until there is one, it's paid at the bet365 price. |
| **Bookmaker SP** | Our dog's SP, won or lost. On the day, bet365's from its result (MoviOdds): the SP if the dog was placed with one (bet365 only gives them for 1st and 2nd), else its final price on the board, which is close but not always the same (it differed for 94 of 267 placed dogs on 10 Dec 2026). GBGB's official SP (`runs.sp`) replaces it the morning after. GBGB's results are saved as races of their own (`g` + GBGB's id), so `db.gbgb_race` finds the one at the same track starting within 2 minutes, as the settling does. | As is. A winner with no SP yet is counted at its bet365 price until the SP is in, and the page says how many are. |

A loser costs its stake at every price, so only a winner's SP changes the units. The Bets view shows a loser's SP too, or *lost* until it's known. In a dead heat every winner counts, paid its share (1 / the number of winners). A price that's missing leaves that bet out of that price's total. A dead heat is found in our race's own result, or failing that in GBGB's copy of it.

**Non-runners are void.** A bet on a dog that didn't run gets its stake back (0 units) and is left out of the totals, even when a reserve ran from its trap, win or lose: that's how bookmakers settle a bet taken at an early price on a named dog. Results come by trap, so `db.didnt_run` checks the dog by name (`db.dog_key`: letters and digits, without Betfair's `(res)`):

- **On the day**: another dog finished from our dog's trap (a reserve), in bet365's result or as Betfair's winner. A dog taken out with its trap left empty can't be seen on the day, so it shows as lost until the morning.
- **The morning after**: GBGB's official result, once it says who ran (`outcomes.ran`, saved by `gbgb.who_ran`: each dog with a position, SP or run time). Our dog isn't one of them, so GBGB lists it with no position and no SP: void. For example, Footfield Angel (Star Pelaw 19:51, 12 Dec 2026, trap 4) was one of three non-runners in a six-dog race and had been settled as lost. Until 15 Dec this was only read when at most one listed dog had no result, in case GBGB was still typing the result in. Now the job asks GBGB again through the day after the race (below), so a dog whose result was only still to come gets it, and the bet is settled again.

The same goes for every pick on the All races tab (status `void`, no units). Telegram posts a void bet as "Void" ("Non-runner: stake back"), or a correction if a result already posted turns out to be one. In the research copy's data, a reserve won from our pick's trap once (9 Dec 2026, a test day), and the dog's name matched every other result's.

There's no Betfair SP for the live bets: Betfair's delayed app key never returns a projected SP (none in 43,562 checks on 10 Dec 2026), so the Edge Function stopped asking. The 2026 test below still shows Betfair SP, because those figures come from Betfair's historic files.

The rule is in `bets.py` (`BET_MIN`, `BET_TWO`, `MIN_COVERAGE`). The page's wording uses `BET_RULE` in `src/lib/greyhounds.js`, so change both together. Only live picks from **10 Dec 2026** (`LIVE_START` in `db.py`) are bets.

The page also shows how the rule did on 2026 before going live: `model_v4_test.json`, a walk-forward test where each month was picked by a version of v4.1 trained only on races before that month. That file is copied from the research copy and doesn't change.

**Handicap races are left out entirely** (from 15 Dec 2026). A handicap is graded HC or HP, or flagged by GBGB (`raceHandicap`, saved as `races.hcap` on GBGB's own copies); Racing Post's cards and Betfair's market names don't carry the flag, so the grade decides for our races (`db.is_handicap`, `db.handicap_sql`). On 566 of our races matched to GBGB's copies (Oct to 13 Dec 2026) the grade and the flag agreed every time. Handicaps are never read into the morning picks, scored, bet, replayed or listed on the All races tab, so they're in none of the totals, and the live record from 10 Dec is without them. The six bets the old rule made in them (11 to 13 Dec) and their All races rows were taken off the page; the rows as they were are in `backup/handicaps_from_2026-12-10.json`, and the job's own database still has the picks. A dog's past handicap runs still count in its form, as they did when v4.1 was trained and tested. The 2026 walk-forward set (`replay_v4.csv`, and so the test on the How it works tab) has no handicap races: none of its 41,676 races is flagged or graded HC/HP. There's no training in this repo: v4.1 was trained on the Mac.

## The live system and research

- **This folder is the live system.** It's what the cloud job runs.
- **`~/greyhounds` on the Mac is for research only** (model experiments, `bfhist.py`). Changes are copied in here once they're tested.
- When the cloud job is live, stop `daily.py` on the Mac and run `bash schedule_prices.sh --remove` there.

## What runs where

| Part | Where | When |
|---|---|---|
| Betfair races, runners and same-day results; bet365 first prices, same-day results and the bet365 log | Supabase Edge Function `greyhounds-betfair` (London), started by `supabase/greyhounds_timer.sql` | Every 5 min, 05:01–23:56 UTC. bet365 only at :01, :16, :31 and :46 from 08:00 UK time |
| Everything else: results, replays, form, picks, bets, the page's data | GitHub Actions workflow `Greyhounds` (`.github/workflows/greyhounds.yml`, runs `job.py`), started by `supabase/greyhounds_job_timer.sql` | Every 15 min on the quarter hour, 06:00–22:45 UTC |

The Edge Function writes to `gh_bf_markets`, `gh_bf_results`, `gh_bet365` (the first bet365 price of every one of the model's picks, so every bet too), `gh_bet365_results` (bet365's same-day results, kept 3 days) and `gh_bet365_ticks` (the bet365 log, below). It asks MoviOdds for the board on every quarter-hour check from 08:00 UK time until an hour after the day's last race (the latest of Betfair's UK races, ours, and the board's own from earlier checks, so Irish ones count), for the log. After that it still asks while a pick (`gh_races`) or bet (`gh_bets`) that hasn't run has no price. That's one request to the MoviOdds board a quarter hour, so about 60 a day and under 1,900 a month, inside the free plan's 5,000. The page reads `gh_bet365` directly for bets the job hasn't copied a price to yet, so a price shows within the next page refresh (5 minutes), not after the job's next run. When a race one of the bets is in shows on MoviOdds with no runners, it asks for that race's own card (at most 3 a check), once bet365 has priced another race at that meeting. Only the bets get cards, so pricing every pick costs no extra requests. A result is matched to one of our races by start time (within 3 minutes) and one of our dogs in its trap (the model's pick, Racing Post's, the bet's dog, or any of Betfair's runners for the race), or failing that, a UK or Irish race at the same course. A race two board races could be is left for the next check. The placings bet365 gives (usually 1st and 2nd, with SPs), the favourite (from the runners, so placed or not) and, for a bet's dog that wasn't placed (a row with no position) or was placed below 1st with no SP (bet365 adds a 3rd without one), its final price from the runners replace the race's rows when they change: about 300 rows a day, removed after 3 days. Without the `MOVIODDS_API_KEY` secret it skips bet365 and does the rest.

The timer runs to 23:56 UTC so that in winter, results and the log can still be looked for an hour after a late last race. The job's last run is 22:45 UTC, so a result saved after that reaches the page at 06:00. The Edge Function starts at 05:01 so Betfair's list of the day's races is fresh for the job's first run.

The job keeps its SQLite database in the private Supabase Storage bucket `greyhounds`, gzipped as `greyhounds.db.gz`. Between runs it's kept in the Actions cache, so it's only downloaded when it has changed. A run uploads it again only if something changed, the database passes its integrity check, and the gzipped file is no bigger than 45 MB.

Each run of `job.py`:

1. **Betfair data**: copies the markets, runners and results the Edge Function saved into the database.
2. **Prices**: copies the bet365 first prices (`bet365_prices`, the first one stays) and bet365's same-day results (`bet365_results`, a race's rows replaced when they change). Once GBGB's official result is in, a race's bet365 result isn't copied again and is removed, except for the bets' races, so the database doesn't grow by a result for every race.
3. **Official results**: GBGB results for past days, with who ran in each race (for non-runners, above). A day is asked about again until every pick's official result is complete (`settle.gbgb_wanted`): the race matched, who ran saved, and the winner's and every other runner's SP in. GBGB can post a result before all its SPs are typed in, and until 15 Dec a day stopped being asked about as soon as each pick had a result. Its losers then never got their SPs. On the day after the race, a pick GBGB shows as a non-runner is checked again too. Yesterday is asked about every 30 minutes from 06:00 to 22:45 UTC (the job's hours), older days once a day, and a day is given up on after 10 days. The first time a day is asked about, every meeting is fetched (one request for the day's list, about 20 meetings). After that only the meetings at the tracks still missing something are fetched, and an official result already held is updated when GBGB's has changed.
4. **Betfair results**: settles finished races straight away with Betfair's result and BSP (shown as `BSP 3.45`), until the official result replaces it. bet365's same-day result comes first, for the bets (`bets.py`) and the page's races (`export_dashboard.py`: the model's, Racing Post's and the favourite's picks): a race with no official result is settled by `bet365_results` when there are rows for it (a dog won if its trap is placed 1st, a dead heat if more than one is, at its bet365 SP), else by Betfair's. Both are marked provisional. The favourite is the dog MoviOdds marks `"favourite": true` in the race's runners, which covers an unplaced one (saved with no position, so it lost), or failing that, the placing it marks. None marked leaves the favourite unscored.
5. **Replays**: makes sure every 2026 replay is loaded (see Replays below). Usually there's nothing to do.
6. **Form book**: keeps 7 days of GBGB form.
7. **Picks**: picks every race today that hasn't started, with model v4.1 (`model_v4.py`, `model_v4.json`). If v4 fails it falls back to v3, then v2. It waits for yesterday's official results unless it's past 08:00 UK time or a race is less than 45 minutes away, so it picks at the first run after they're in (from 06:00), or at 08:00. Races where fewer than half the dogs have form are skipped.
8. **Pick prices**: gives any pick of a finished day that has no first bet365 price the one from that day's bet365 log file (`pick_prices.py`), once the file is written: the picks from before the Edge Function priced them all (the first days of live tracking), and any a failed check missed. It takes the price the Edge Function would have: the dog's price at the first check after the pick was made, or its first one after that, before the off. Bets are never changed here. Each day is done once.
9. **Page**: sends only changed races to `gh_races`, with each pick's first bet365 price and its units (below).
10. **Bets**: works out every bet and its units at each price (`bets.py`) and sends only changed ones to `gh_bets`.
11. **Telegram**: posts the bets and results to the Telegram channel (see Telegram below). Skipped without its secrets.
12. **bet365 log**: writes each finished day of `gh_bet365_ticks` to Storage and removes it from the table (`bet365_log.py`, below). The first run after midnight does yesterday.
13. **Model details**: updates `gh_model` (the model, the bet rule and its 2026 test, and the job's status). Its `today` holds the day's last race of ours (`last_race`) and when the bet365 log last saw a price (`last_prices`, UK time): once the last race is over, the page's status line says "Racing finished · last prices 21:46".

A step that fails doesn't stop the others. The run then ends with an error naming the step, so it shows red in GitHub. Logs show counts only: no dog names, prices or keys.

## The bet365 log

Every bet365 price for every UK and Irish greyhound race, not just the bets, for testing price-based betting rules later. At each quarter-hour check the Edge Function (`supabase/functions/greyhounds-betfair/bet365_log.ts`) takes the MoviOdds board (region `101`, today's date) and saves a row for each runner only when something about it changed since the last row saved for it. Once a race has resulted (interim, then final), each runner also gets a result row. Rows go to `gh_bet365_ticks` during the day. The job's first run after midnight (`bet365_log.py`) writes the day to the `greyhounds` Storage bucket as **`bet365/YYYY-MM-DD.csv.gz`** and then removes its rows from the table. None of it goes in `greyhounds.db`, so it doesn't count towards the 45 MB limit. If a day's file is already there, its rows and the table's are put together, and the file is only replaced when that gives more rows, so a file never shrinks.

The log line gives counts only: races on the board, runners priced, price changes saved, results saved. A full check is about 1,000 runners; a day's file should be roughly 0.5 to 1.5 MB.

**The file.** Gzipped CSV with a header row, UTF-8, in check order. One row per runner per change: a runner that didn't change at a check has no row for it, so its price at any check is its latest row at or before that check.

| Column | What it is |
|---|---|
| `check_at` | When the check ran, UK time (`YYYY-MM-DD HH:MM:SS`). Every row of one check has the same. |
| `kind` | `price`: the runner as the board showed it at that check. `result`: the race's result for that runner. |
| `mv_race_id` | MoviOdds' race id. |
| `race_id` | Ours (`gh_races`, the database's `races`), for joining to our picks and GBGB's results. Matched as the results are: a start within 3 minutes and a dog's name in its trap. Empty when there was no match (every Irish race); a race matched at any check gets it on all its rows. |
| `course` | As MoviOdds gives it, e.g. `Valley`. |
| `jump` | The advertised start, UK time (`YYYY-MM-DD HH:MM`). A change (a late start) gives a new row. |
| `race_no` | The race number at the meeting. |
| `race_status` | `open`, `suspended`, `off`, `result_interim`, `result_final`, as MoviOdds gives it. A change gives each runner a new row, so the row from when the race went off holds its price at the off. |
| `trap`, `dog` | Trap number and name (without MoviOdds' `Trap 3 (...)`). A reserve is its own runner. |
| `win_frac`, `win_odds` | `price` rows: bet365's win price, as shown (`7/4`) and as decimal odds (`2.75`). `result` rows: its last price on the board. Empty when there's no price. The last price isn't the SP: on 10 Dec 2026 they differed for 94 of 267 placed dogs. |
| `price_ts` | When MoviOdds last saw that price change, as it gives it (UTC, no zone). A new `price_ts` alone gives a new row. |
| `scratched`, `suspended` | `1` or `0`. |
| `fav` | `1` when bet365 marks the dog favourite (on a `result` row, in the runners or the placings). |
| `pos` | `result` rows: finishing position. Two dogs on `1` is a dead heat. Empty: not placed (bet365 usually only places 1st and 2nd). |
| `sp_frac`, `sp_odds` | `result` rows: bet365's SP, only ever from the dog's placing (usually just 1st and 2nd). Empty when there's none: a dog that wasn't placed, a 3rd bet365 adds without one, a scratched dog. Never a stand-in. Every runner's official SP is in GBGB's results, through `race_id`. |

A race that came on the board with no runners has no `price` rows, but gets `result` rows from its placings. To test a rule at a price taken at a time T before the off: for each race, take each runner's latest `price` row with `check_at` at or before T, and settle with the `result` rows (or GBGB's official result and SPs through `race_id`).

## All picks

The All races tab scores every one of the model's picks at 1 unit, not just the bets, at bet365 with Best Odds Guaranteed: a winner at the bigger of its first bet365 price and its bookmaker SP, a loser −1 unit. From 18 Dec 2026 there's no SP fallback: a pick bet365 never priced (in the Edge Function's checks or, after the day, the bet365 log, `pick_prices.py`) has no units, won or lost, and is left out; the tab says how many (`gh_days.units_no_b365`). Before that such a pick counted at its SP. A winner whose SP isn't in yet is paid at its bet365 price until it is. A pick that didn't run is void: no units, and counted separately (`gh_days.units_void`, "75 settled · 2 void"). A pick made after its race started (not counted) or skipped for lack of form has no units. Each race in `gh_races` has `model_b365`, `model_b365_frac` and `model_units`; `gh_days` adds them up a day at a time (`units_n`, `units_wins`, `units_pl`, `units_b365_n`, `units_void`, `units_no_b365`; the last two from `supabase/migration_greyhounds_results.sql`), and the tab shows today, the month and the total since 10 Dec from it. On 10 Dec only the bets had bet365 prices (the log began that evening), so most of that day's picks are left out.

## Telegram

`telegram_posts.py` posts to a Telegram channel, in units at bet365 with Best Odds Guaranteed (the Bets page's `pl_b365`; a bet that never had a bet365 price counts at the bookmaker SP). Stakes are the bet rule's 1 or 2 units. The horse racing picks go to the same channel (`horses/telegram.py`, see horses/README.md) with their own results and totals, so every greyhound title starts 🐕 ("Greyhound bets for…", "Greyhound results for…") and every horse one 🐎.

- **The day's bets**, once they're picked (by 08:00): for each, time and track, then trap and dog, then win chance and stake, each on a line, and at the end the number of bets and units staked. On a day with picks but no bets, "No bets". A bet picked later in the day (a race that came on later) is posted on its own as an added bet.
- **Each bet's result**, at the first job run after it's known (the first result on the day, from bet365 or Betfair), so usually 5 to 35 minutes after the race. A winner opens with "OI OIII!" and has a "Won at" line with the odds it was paid at (the bigger of the first bet365 price and the SP); a loser just shows that it lost. Neither names bet365 or Best Odds Guaranteed.
- **The day's results**, once every bet has one and the day's last race has started: each bet, then today, the month and the total since the first post, each as units staked - units returned - units won or lost (`Today: 10 units staked - 12.50 units returned - +2.50 units`). If a bet never gets a result (a void race), they go out by noon the next day with it marked "no result".
- **A void bet** (our dog didn't run): "Void", time and track, trap and dog, "Non-runner: stake back". It's marked void in the day's results and left out of the units staked and returned.
- **A correction** if GBGB's official result the next morning differs from the one posted: a win that was a loss or the other way round, or a dog that didn't run (one taken out with its trap left empty is only known then). Smaller changes (an official SP beating bet365's under Best Odds Guaranteed) just show in the next totals.

Every bet is posted and counted, as on the Bets page. One whose race had already run when it was posted (the job was late) is marked "already run", and its result follows straight after. What has been posted is kept in Supabase (`gh_telegram`, written before each message is sent), so nothing goes out twice. If Telegram says no (a wrong chat, say), nothing is recorded and it's tried again next run, and the step shows as failed. If Telegram can't be reached, the message may have gone, so it isn't sent again.

**Editing posts already sent:** each post's message id in each chat is kept (`gh_telegram.messages`, from `supabase/migration_greyhounds_telegram_ids.sql`), so a post can be edited. Posts sent before that are matched to their messages once: Telegram numbers a chat's messages in order, so the bot's own messages are found one id at a time (asking Telegram to take buttons off each, which the bot's posts don't have, so nothing changes; someone else's post or Telegram's own "channel created" can't be edited and is passed over) and matched to `gh_telegram` in the order the posts were sent. Only when the numbers agree exactly: otherwise nothing is edited and the log says so. If the bot is allowed to edit other admins' posts, those would count as its own and the numbers wouldn't agree. The handicap change of 15 Dec 2026 is put right this way, once (`fix_handicap_posts`, each edit recorded as `edit:<key>`): a handicap bet's own posts (result, added bet, correction) now say "Removed: a handicap race", and the bets lists they were in and every day's results from 11 Dec (whose month's and running totals counted them) are written again without them, as they'd have read when sent.

Setting it up: make the bot an admin of the channel with permission to post, then add two GitHub secrets: `TELEGRAM_BOT_TOKEN` (from BotFather) and `TELEGRAM_CHAT_ID` (`@channelname` for a public channel, or its `-100…` number for a private one; several, comma separated, post to each). Re-run `supabase/migration_greyhounds.sql` for `gh_telegram`. The first post is the next morning's bets, or today's if they haven't all run.

## Rules

- **Racing Post is asked once a day at most.** The request is recorded before it's made, and its answer is kept for the rest of the day. If it refuses, there are no Racing Post picks that day.
- **No workarounds for blocked sites**: no VPNs, proxies or rotating IPs.
- **Fairness**: only form from before a race is used, and a replay day is only ever scored by a model trained before that day.
- **Trap and trainer win rates** count only the runs in the 150 days before each day (`STATS_DAYS` in `db.py`), so they come out the same in the cloud as in the research copy.
- Live counting starts on **10 Dec 2026**. 9 Dec is a test day: shown, never counted. Replays (1 Jan–9 Dec 2026, `REPLAY_START` and `REPLAY_END` in `replay.py`) are never mixed into the live totals.

## Replays

Every day from 1 Jan to 9 Dec 2026 is replayed. The picks were worked out on the Mac with the full LightGBM library, each month by a version of v4.1 trained only on races before it, and they're loaded from `replay_v4.csv`. `WF_LABEL` in `replay.py` names that set: change it when a new file replaces the old one, and the days are loaded again. From 10 Dec there are live picks, so nothing later is replayed.

## The cloud database: seed.py

The research database on the Mac is too big for Supabase Storage, which takes files up to 50 MB on the free plan. So the cloud starts from a trimmed copy:

```
python3 greyhounds/seed.py ~/greyhounds/greyhounds.db
```

This reads the research database without changing it, and makes a copy that:

- loads the replays from `replay_v4.csv`, so it doesn't matter whether the Mac has replayed them,
- gives every race the model picked its Betfair SP from `bf_hist` (see below),
- drops the Mac's 5-minute Betfair snapshots (`price_snaps`), which the cloud doesn't use,
- drops `bf_hist` (and any other table whose name starts with `bf_hist`),
- keeps races and runs from the last 150 days (`STATS_DAYS`), plus every race with a pick, its outcome, every winner of a dead heat (`dead_heats`: `outcomes` keeps only one, and the others are found by their finishing position), and every dog's details (`dog_info`),
- is vacuumed and gzipped.

It writes `greyhounds/seed/greyhounds.db.gz`, which git ignores. Upload that to Storage, bucket `greyhounds`, keeping its name. Make it after the day's last race, so the day's results, BSPs and bet365 prices and results are in it.

**Betfair SP from `bf_hist`:** a race matches the `bf_hist` market at the same track (`venue`) that starts within 3 minutes of it. `market_time` is UTC and `race_dt` is UK time, so BST is allowed for. Each trap's BSP goes into `replay_bsp`, which the page export reads for races with no live Betfair market. As a check, seed.py says how many matched races have Betfair's winner as the official winner. On the research copy they all do. `bf_hist` covers 1 Jan to 3 Dec 2026, so replays after 3 Dec have no Betfair SP.

**The 150 days:** that's the form the trap and trainer win rates count, so the cloud's rates match the research copy's. It counts back from the first day the cloud may still pick: normally today, but if a day in the last 10 still needs its replay or its v1 picks re-picked, from that day. `--days 90` keeps less form, but then the cloud's win rates count fewer runs than the research copy's until it has 150 days of its own. seed.py says so if you use it.

**Size limit:** the job won't save a database whose gzipped file is over 45 MB. Storage's 50 MB limit is on the file uploaded, and the gzipped file is about a third of the database. The run fails and says so, and the page shows it too. The seed was about 35 MB (12 MB gzipped). Most of that is the year of replays, which is kept. Until 2 Jan 2027 the limit was on the database itself, not the gzipped file, and it was passed then, about three weeks after the seed: new form and prices add more than the 3 MB a month first expected. On the gzipped file it has roughly three times the room. When it's reached:

1. Download `greyhounds.db.gz` from the bucket and unzip it.
2. Run `seed.py` on it. That copy has no `bf_hist`, but the replays keep the Betfair SPs they already have. It trims the form back to 150 days.
3. Upload the result.

Do this between 23:00 and 06:00 UTC, when the job isn't running.

## Secrets

| Name | Where | For |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | GitHub, Settings, Secrets (already there for the other syncs) | The job reading and writing Supabase |
| `BETFAIR_APP_KEY`, `BETFAIR_USERNAME`, `BETFAIR_PASSWORD`, `GH_CRON_SECRET` | Supabase, Edge Functions, Secrets | The Betfair function |
| `MOVIODDS_API_KEY` | Supabase, Edge Functions, Secrets | bet365's first prices and same-day results |
| `greyhounds_cron_secret` (same text as `GH_CRON_SECRET`) | Supabase Vault | The Betfair timer |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | GitHub, Settings, Secrets | Posting to the Telegram channel (optional) |
| `github_sync_token` | Supabase Vault (already there) | The job timer starting the workflow |

## Running it by hand

From GitHub: Actions, **Greyhounds**, **Run workflow**.

On a computer: download `greyhounds.db.gz` from the bucket into this folder, unzip it (`gunzip greyhounds.db.gz`), then:

```
export SUPABASE_URL=...  SUPABASE_SECRET_KEY=...   # typed in, never saved in a file
python3 job.py run
```

That saves its changes to Storage, like a cloud run.

`replay.py`, `report.py` and `bets.py` work as before against `greyhounds.db`. `python3 bets.py` writes the bets to `export/bets.json`.

The bet365 log's tests use a fake board and a fake Supabase, so they need no keys (Node 23.6 or later for the first):

```
node supabase/functions/greyhounds-betfair/bet365_log.test.ts
python3 -B greyhounds/test_bet365_log.py
```

The pick prices and units tests use a throwaway database (never `greyhounds.db`) and a fake Supabase:

```
python3 -B greyhounds/test_pick_prices.py
```

The non-runner tests use a throwaway database too, and fake GBGB answers:

```
python3 -B greyhounds/test_non_runners.py
```

The handicap tests fail if a handicap race reaches scoring (the morning picks, the replays, the v1 re-picks, with a stand-in model that stops on one), the bets or the All races tab, and check the Telegram edits against a fake channel:

```
python3 -B greyhounds/test_handicaps.py
```
