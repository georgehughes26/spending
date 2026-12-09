# Greyhounds

Paper picks only: £1 on each pick at SP, scored against the favourite and Racing Post's pick in the same races. Results show on the app's **Greyhounds** page (`/greyhounds`), which also shows the model's and the favourite's bets at Betfair SP, with 5% commission taken off winnings. Live races get their Betfair SP on the day. Replays get it from Betfair's historic data (`bf_hist`), which runs to 3 Dec 2026.

The page's **Bets** view follows one betting rule, on trial: a bet is any model pick with a win chance of 35% or more, 1 unit each, scored at Betfair SP and at the bookmakers' SP. The threshold and the stake are `BET_RULE` in `src/lib/greyhounds.js`; change them there and the page follows. Only the page uses them: the job and the database don't.

## The live system and research

- **This folder is the live system.** It's what the cloud job runs.
- **`~/greyhounds` on the Mac is for research only** (model experiments, `bfhist.py`). Changes are copied in here once they're tested.
- When the cloud job is live, stop `daily.py` on the Mac and run `./schedule_prices.sh --remove` there.

## What runs where

| Part | Where | When |
|---|---|---|
| Betfair: runners, opening prices, same-day results | Supabase Edge Function `greyhounds-betfair` (London), started by `supabase/greyhounds_timer.sql` | Every 15 min, 07:02–22:47 UTC |
| Everything else: results, replays, form, picks, the page's data | GitHub Actions workflow `Greyhounds` (`.github/workflows/greyhounds.yml`, runs `job.py`), started by `supabase/greyhounds_job_timer.sql` | Every 30 min, 07:10–22:40 UTC |

The job keeps its SQLite database in the private Supabase Storage bucket `greyhounds`, gzipped as `greyhounds.db.gz`. Between runs it's kept in the Actions cache, so it's only downloaded when it has changed. A run uploads it again only if something changed, the database passes its integrity check, and it's no bigger than 45 MB.

Each run of `job.py`:

1. **Betfair data**: copies what the Edge Function saved (`gh_bf_markets`, `gh_bf_prices`, `gh_bf_results`) into the database. The first price seen for each dog is its opening price, and it never changes.
2. **Official results**: GBGB results for past days. Yesterday and today are asked about at most every 2 hours, older days once a day, and a day is given up on after 10 days.
3. **Betfair results**: settles finished races straight away with Betfair's result and BSP (shown as `BSP 3.45`), until the official result replaces it.
4. **Replays**: re-runs any replay day that now has official results.
5. **Form book**: keeps 7 days of GBGB form.
6. **Picks**: picks every race today that hasn't started. It waits for yesterday's official results unless it's past 09:30 UK time or a race is less than 45 minutes away. Races where fewer than half the dogs have form are skipped.
7. **Page**: sends only changed races to `gh_races`.
8. **Model details**: updates `gh_model` (the tests and the job's status).

A step that fails doesn't stop the others. The run then ends with an error naming the step, so it shows red in GitHub. Logs show counts only: no dog names, prices or keys.

## Rules

- **Racing Post is asked once a day at most.** The request is recorded before it's made, and its answer is kept for the rest of the day. If it refuses, there are no Racing Post picks that day.
- **No workarounds for blocked sites**: no VPNs, proxies or rotating IPs.
- **Fairness**: only form from before a race is used, and a replay day is only ever scored by a model trained before that day.
- **Trap and trainer win rates** count only the runs in the 150 days before each day (`STATS_DAYS` in `db.py`), so they come out the same in the cloud as in the research copy.
- Live counting starts on **10 Dec 2026**. 9 Dec is a test day: shown, never counted. Replays (28 Oct–8 Dec) are never mixed into the live totals.

## The cloud database: seed.py

The research database on the Mac is too big for Supabase Storage, which takes files up to 50 MB on the free plan. So the cloud starts from a trimmed copy:

```
python3 greyhounds/seed.py ~/greyhounds/greyhounds.db
```

This reads the research database without changing it, and makes a copy that:

- gives every race the model picked its Betfair SP from `bf_hist`, so replays get Betfair SP figures too (see below),
- drops `bf_hist` (and any other table whose name starts with `bf_hist`),
- keeps races and runs from the last 150 days (`STATS_DAYS`), plus every pick and outcome (and their races),
- is vacuumed and gzipped.

It writes `greyhounds/seed/greyhounds.db.gz`, which git ignores. Upload that to Storage, bucket `greyhounds`, keeping its name.

**Betfair SP from `bf_hist`:** a race matches the `bf_hist` market at the same track (`venue`) that starts within 3 minutes of it. `market_time` is UTC and `race_dt` is UK time, so BST is allowed for. The market's runners and SPs go where the export reads them for live races (`races.market_id`, `bf_runners`, `bsp`), and the model's and the favourite's dogs are found there by trap. Races that already have a Betfair market are left alone. As a check, seed.py says how many matched races have Betfair's winner as the official winner. On the research copy that was all 4,554.

**The 150 days:** that's the form the trap and trainer win rates count, so the cloud's rates match the research copy's. It counts back from the first day the cloud may still pick: normally today, but if a day in the last 10 still needs its replay or its v1 picks re-picked, from that day. `--days 90` keeps less form, but then the cloud's win rates count fewer runs than the research copy's until it has 150 days of its own. seed.py says so if you use it.

**Size limit:** the job won't use or save a database over 45 MB. The run fails and says so, and the page shows it too. The seed is about 13 MB and new GBGB form adds about 3 MB a month, so that's roughly ten months away. When it happens:

1. Download `greyhounds.db.gz` from the bucket and unzip it.
2. Run `seed.py` on it. That copy has no `bf_hist`, but the replays keep the Betfair SPs they already have.
3. Upload the result.

Do this between 23:00 and 07:00 UTC, when the job isn't running.

## Secrets

| Name | Where | For |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | GitHub, Settings, Secrets (already there for the other syncs) | The job reading and writing Supabase |
| `BETFAIR_APP_KEY`, `BETFAIR_USERNAME`, `BETFAIR_PASSWORD`, `GH_CRON_SECRET` | Supabase, Edge Functions, Secrets | The Betfair function |
| `greyhounds_cron_secret` (same text as `GH_CRON_SECRET`) | Supabase Vault | The Betfair timer |
| `github_sync_token` | Supabase Vault (already there) | The job timer starting the workflow |

## Running it by hand

From GitHub: Actions, **Greyhounds**, **Run workflow**.

On a computer: download `greyhounds.db.gz` from the bucket into this folder, unzip it (`gunzip greyhounds.db.gz`), then:

```
export SUPABASE_URL=...  SUPABASE_SECRET_KEY=...   # typed in, never saved in a file
python3 job.py run
```

That saves its changes to Storage, like a cloud run.

`replay.py`, `report.py`, `audit.py` and `train.py` work as before against `greyhounds.db`.
