# Greyhounds

Paper picks only. Results show on the app's **Greyhounds** page (`/greyhounds`), which has two views:

- **Picks**: £1 on each pick at SP, scored against the favourite and Racing Post's pick in the same races, and at Betfair SP with 5% commission taken off winnings.
- **Bets**: the betting rule, in units.

## The bet rule

The model (v4.1) picks one dog a race, once a day. That pick is a bet when its win chance is **40% or more (1 unit)**, or **50% or more (2 units)**. Win chances are rounded down to a whole percent (`db.chance_pct`), so 49.96% shows as 49 on a 1-unit bet. Races where fewer than half the dogs have form (coverage under 0.5) get no bet. Each bet is scored two ways:

| Price | Where it comes from | How it pays |
|---|---|---|
| **bet365** | The first price seen at bet365, from MoviOdds (`MOVIODDS_API_KEY`). Looked for every 15 minutes from 09:00 UK time until the race, then never changed. | Best Odds Guaranteed: the better of that price and the bookmaker SP. |
| **Bookmaker SP** | Our dog's SP, won or lost. On the day, bet365's from its result (MoviOdds): the SP if the dog was placed, else its final price. GBGB's official SP (`runs.sp`) replaces it the morning after. | As is. |

A loser costs its stake at every price, so only a winner's SP changes the units. The Bets view shows a loser's SP too, or *lost* until it's known. In a dead heat every winner counts, paid its share (1 / the number of winners). A price that's missing leaves that bet out of that price's total.

There's no Betfair SP for the live bets: Betfair's delayed app key never returns a projected SP (none in 43,562 checks on 10 Dec 2026), so the Edge Function stopped asking. The 2026 test below still shows Betfair SP, because those figures come from Betfair's historic files.

The rule is in `bets.py` (`BET_MIN`, `BET_TWO`, `MIN_COVERAGE`). The page's wording uses `BET_RULE` in `src/lib/greyhounds.js`, so change both together. Only live picks from **10 Dec 2026** (`LIVE_START` in `db.py`) are bets.

The page also shows how the rule did on 2026 before going live: `model_v4_test.json`, a walk-forward test where each month was picked by a version of v4.1 trained only on races before that month. That file is copied from the research copy and doesn't change.

## The live system and research

- **This folder is the live system.** It's what the cloud job runs.
- **`~/greyhounds` on the Mac is for research only** (model experiments, `bfhist.py`). Changes are copied in here once they're tested.
- When the cloud job is live, stop `daily.py` on the Mac and run `bash schedule_prices.sh --remove` there.

## What runs where

| Part | Where | When |
|---|---|---|
| Betfair races, runners and same-day results, and bet365 first prices and same-day results | Supabase Edge Function `greyhounds-betfair` (London), started by `supabase/greyhounds_timer.sql` | Every 5 min, 07:01–23:56 UTC. bet365 only at :01, :16, :31 and :46 from 09:00 UK time |
| Everything else: results, replays, form, picks, bets, the page's data | GitHub Actions workflow `Greyhounds` (`.github/workflows/greyhounds.yml`, runs `job.py`), started by `supabase/greyhounds_job_timer.sql` | Every 15 min on the quarter hour, 07:00–22:45 UTC |

The Edge Function writes to `gh_bf_markets`, `gh_bf_results`, `gh_bet365` (first prices) and `gh_bet365_results` (bet365's same-day results, kept 3 days). It only asks MoviOdds while a bet in `gh_bets` that hasn't run has no price, or one of today's races on the page (`gh_races`, about 120 a day, not just the bets) has run with no final bet365 result and no official one, and it stops looking for results an hour after the day's last race. That's one request to the MoviOdds board a quarter hour at most, so about 60 a day and 1,800 a month even on a long day, inside the free plan's 5,000. The page reads `gh_bet365` directly for bets the job hasn't copied a price to yet, so a price shows within the next page refresh (5 minutes), not after the job's :10 or :40 run. When a race one of the bets is in shows on MoviOdds with no runners, it asks for that race's own card (at most 3 a check), once bet365 has priced another race at that meeting. A result is matched to one of our races by start time (within 3 minutes) and one of our dogs in its trap (the model's pick, Racing Post's, the bet's dog, or any of Betfair's runners for the race), or failing that, a UK or Irish race at the same course. A race two board races could be is left for the next check. The placings bet365 gives (usually 1st and 2nd, with SPs), the favourite (from the runners, so placed or not) and, for a bet's dog that wasn't placed, its final price from the runners (a row with no position) replace the race's rows when they change: about 300 rows a day, removed after 3 days. Without the `MOVIODDS_API_KEY` secret it skips bet365 and does the rest.

The timer runs to 23:56 UTC so that in winter, results can still be looked for an hour after a late last race. The job's last run is 22:40 UTC, so a result saved after that reaches the page at 07:10.

The job keeps its SQLite database in the private Supabase Storage bucket `greyhounds`, gzipped as `greyhounds.db.gz`. Between runs it's kept in the Actions cache, so it's only downloaded when it has changed. A run uploads it again only if something changed, the database passes its integrity check, and it's no bigger than 45 MB.

Each run of `job.py`:

1. **Betfair data**: copies the markets, runners and results the Edge Function saved into the database.
2. **Prices**: copies the bet365 first prices (`bet365_prices`, the first one stays) and bet365's same-day results (`bet365_results`, a race's rows replaced when they change). Once GBGB's official result is in, a race's bet365 result isn't copied again and is removed, except for the bets' races, so the database doesn't grow by a result for every race.
3. **Official results**: GBGB results for past days. Yesterday and today are asked about at most every 2 hours, older days once a day, and a day is given up on after 10 days.
4. **Betfair results**: settles finished races straight away with Betfair's result and BSP (shown as `BSP 3.45`), until the official result replaces it. bet365's same-day result comes first, for the bets (`bets.py`) and the page's races (`export_dashboard.py`: the model's, Racing Post's and the favourite's picks): a race with no official result is settled by `bet365_results` when there are rows for it (a dog won if its trap is placed 1st, a dead heat if more than one is, at its bet365 SP), else by Betfair's. Both are marked provisional. The favourite is the dog MoviOdds marks `"favourite": true` in the race's runners, which covers an unplaced one (saved with no position, so it lost), or failing that, the placing it marks. None marked leaves the favourite unscored.
5. **Replays**: makes sure every 2026 replay is loaded (see Replays below). Usually there's nothing to do.
6. **Form book**: keeps 7 days of GBGB form.
7. **Picks**: picks every race today that hasn't started, with model v4.1 (`model_v4.py`, `model_v4.json`). If v4 fails it falls back to v3, then v2. It waits for yesterday's official results unless it's past 09:30 UK time or a race is less than 45 minutes away. Races where fewer than half the dogs have form are skipped.
8. **Page**: sends only changed races to `gh_races`.
9. **Bets**: works out every bet and its units at each price (`bets.py`) and sends only changed ones to `gh_bets`.
10. **Telegram**: posts the bets and results to the Telegram channel (see Telegram below). Skipped without its secrets.
11. **Model details**: updates `gh_model` (the model, the bet rule and its 2026 test, and the job's status).

A step that fails doesn't stop the others. The run then ends with an error naming the step, so it shows red in GitHub. Logs show counts only: no dog names, prices or keys.

## Telegram

`telegram_posts.py` posts to a Telegram channel, in units at bet365 with Best Odds Guaranteed (the Bets page's `pl_b365`; a bet that never had a bet365 price counts at the bookmaker SP). Stakes are the bet rule's 1 or 2 units.

- **The day's bets**, once they're picked (usually by 09:30): for each, time and track, then trap and dog, then win chance and stake, each on a line, and at the end the number of bets and units staked. On a day with picks but no bets, "No bets". A bet picked later in the day (a race that came on later) is posted on its own as an added bet.
- **Each bet's result**, at the first job run after it's known (the first result on the day, from bet365 or Betfair), so usually 5 to 35 minutes after the race. A winner opens with "OI OIII!" and has a "Won at" line with the odds it was paid at (the bigger of the first bet365 price and the SP); a loser just shows that it lost. Neither names bet365 or Best Odds Guaranteed.
- **The day's results**, once every bet has one and the day's last race has started: each bet, the day, the month and the total since the first post, each as won from bets, units staked and units won or lost. If a bet never gets a result (a void race), they go out by noon the next day with it marked "no result".
- **A correction** if GBGB's official result the next morning turns a win into a loss or the other way round. Smaller changes (an official SP beating bet365's under Best Odds Guaranteed) just show in the next totals.

Every bet is posted and counted, as on the Bets page. One whose race had already run when it was posted (the job was late) is marked "already run", and its result follows straight after. What has been posted is kept in Supabase (`gh_telegram`, written before each message is sent), so nothing goes out twice. If Telegram says no (a wrong chat, say), nothing is recorded and it's tried again next run, and the step shows as failed. If Telegram can't be reached, the message may have gone, so it isn't sent again.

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

**Size limit:** the job won't use or save a database over 45 MB. The run fails and says so, and the page shows it too. The seed is about 35 MB (12 MB gzipped). Most of that is the year of replays, which is kept. New form adds about 3 MB a month, so it'll reach the limit in about three months. When it does:

1. Download `greyhounds.db.gz` from the bucket and unzip it.
2. Run `seed.py` on it. That copy has no `bf_hist`, but the replays keep the Betfair SPs they already have. It trims the form back to 150 days.
3. Upload the result.

Do this between 23:00 and 07:00 UTC, when the job isn't running.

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
