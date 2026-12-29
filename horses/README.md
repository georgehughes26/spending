# Horses: bet365 price log (Phase 1) and the model's picks (Phase 2)

From `~/horses/HORSES_SPEC.md`. Phase 1 logs bet365 and Betfair prices for every runner in every GB jumps race
(chases, hurdles, bumpers). Phase 2 picks each-way bets at 09:30 with the research model and settles them at
bet365 with Best Odds Guaranteed (11:00 ran too on 14 Dec only). The replay (`~/horses/REPLAY_SPEC.md`) scores every
other snapshot of each finished day the same way, for the "Best pick time" table on the Prices tab. Paper only:
nothing is bet.

## What runs

| Part | Where | When |
|---|---|---|
| `supabase/functions/horses` | Supabase Edge Function (London), started by `supabase/horses_timer.sql` | every minute, 06:00–21:59 UTC |
| `horses/results.py`, then `history.py`, `settle.py` and `telegram.py` | GitHub Actions, `.github/workflows/horses.yml` | 07:10 and 09:40 UTC |
| `horses/results.py --today`, then `settle.py` and `telegram.py` | the same workflow, with "today" ticked | every 30 minutes, 12:10 to 21:40 UTC |
| `horses/picks.py`, then `telegram.py` | GitHub Actions, `.github/workflows/horses-picks.yml` | 09:33 UK time |
| `horses/replay.py`, then the replay's settling | GitHub Actions, `.github/workflows/horses-replay.yml` | 10:20 and 22:20 UTC |
| `horses/train_models.py` | GitHub Actions, `.github/workflows/horses-train.yml` | 03:20 UTC on the 1st of each month, or by hand |

The GitHub jobs are started by pg_cron (`supabase/horses_jobs_timer.sql`), as the greyhound and Garmin jobs are.
GitHub's own timer skips most runs in this repo.

**The Edge Function**, each minute:
- **Race list, every 30 minutes:** saves Betfair's list of today's GB jumps races and runners (`horse_races`, `horse_runners`). From 19:00 UK it saves tomorrow's too. A race counts as jumps if Betfair's race type says chase, hurdle or NH flat, or else if the market name does (`Chs`, `Hrd`, `NHF`, `Hunt`). Betfair marks some bumpers `Flat`, so the name has to be checked as well. The log counts the win markets left out, by race type.
- **Snapshots:** when one is due, it asks MoviOdds once for bet365's whole horse board and Betfair for each race's win and place prices. It saves one row per runner in `horse_prices`. At the pick times (09:30, 11:00) it also asks for bet365.com's board, for the UK each-way terms. The snapshots are:
  - every half hour from 08:01 to the last off (`0801`, `0830` … `0930` … `1100` …);
  - one 10 minutes before each off (`T-10`);
  - one at 20:00 for tomorrow's races (`eve`).

  Snapshots that fall in the same minute share one request. After the day's last off nothing more is taken except
  the 20:00 one, and that only runs if tomorrow has races in the list.
- **Results, every 5 minutes:** Betfair's same-day results for finished races (winner, placed, non-runners) go to `horse_results`. It only asks Betfair while a race that has gone off has no result yet. It asks for BSPs too, but the delayed app key has never given one (none in 546 runners, 13 to 17 Dec 2026), so the daily files are the only Betfair SP.
- **Betfair's daily files, every 15 minutes from 06:00:** the win and place files (BSPs, `morningwap`) for any of the last 6 days whose races haven't had them read, saved to Storage (`horses/betfair/`) once they're out and hold the day's rows. The morning job reads them from there: Betfair refuses GitHub's US servers, so the job can't download them itself.

**The morning job** has three steps:
1. `results.py` adds Sporting Life's positions (or PU, F, UR, NR), SPs and comments, plus Betfair's daily files (BSP for win and place, `morningwap`) as the Edge Function saved them to Storage (run on a Mac, it downloads a missing one itself). It keeps the raw files in Storage (bucket `horses`), including the results of GB jumps races Betfair didn't list. It retries any day still missing something, up to 5 days back. A file only counts when it holds rows for the day, and a race is only marked done (`file_done_at`) once the win file matched one of its runners; until 18 Dec 2026 no file was ever read, because the job asked Betfair from GitHub. Run the workflow with a day to read that day's files again, history included.
2. `history.py` adds yesterday to the model's history in Storage (`model/history`): the same parsing as the research code, from those raw files. A day is redone each morning until all its races and Betfair's file are in.
3. `settle.py` settles every pick whose result is in, in `horse_bets` and the replay's `horse_replay`. Betfair SP is the Edge Function's same-day one, or when that's missing (always, so far), the daily file's (`bf_file_bsp`). A pick settled without one is settled again once there is one.

**During the day**, every 30 minutes, the same workflow with "today" fetches Sporting Life's results for today's
races that went off at least 10 minutes ago, then settles. pg_cron only starts it while one of those races still has
no Sporting Life result, so it stops once the day's results are all in. So a pick settles within about half an hour of its race,
with Sporting Life's result and SP. Its Betfair SP (from the daily files) and the model's history wait for the next
morning.

**The picks**, at 09:33 UK:
1. Wait for the 09:30 snapshot. If it failed twice, use the half hour before. If there are no GB jumps races today,
   save the run with the note `no races` and stop.
2. Read Sporting Life's card for each race, and the going from its racecards page. Race pages leave the going empty until the result.
   A GB jumps race on Sporting Life that isn't in Betfair's list is logged in the run's `skipped` as "not in Betfair's
   race list", so a missing race shows up. Each runner's silk file name goes to `horse_runners.silk`.
3. Add today's runners to the history, build the features, and score with the saved models. Nothing is trained here.
4. Save the picks to `horse_bets`, every scored runner to `horse_scores`, and the run itself to `horse_pick_runs`.
5. Save what it read besides the prices to Storage (`inputs/<day>_0930.json.gz`): Sporting Life's cards and going as
   they were, the history's races after the seed, and the models' last day. The replay scores from these.

**The replay** (`horses/replay.py`, at 10:20 and 22:20 UTC): for each finished day from 14 Dec not yet replayed, it
scores every snapshot logged for that day (`eve`, `0801`, `0830` … `T-10`) as the live 09:30 picks are: the same
inputs the 09:30 run read (below), that snapshot's prices, `picks.score_races` (the live scoring code itself) and the
models the run used. The same rule picks and the same `settle.settle` settles, at that snapshot's bet365 price with
BOG, plus the SP and Betfair SP comparisons. Nothing is asked of MoviOdds, Betfair or Sporting Life.
- **Off races:** a race that has gone off by a snapshot has no picks at it.
- **T-10:** each race at its own 10-minutes-before prices, all scored in one frame.
- **Early snapshots:** before 09:30, our runners the 09:30 card calls non-runners are left to that snapshot's prices
  (Betfair removed or bet365 scratched), as a card then couldn't have known.
- **When:** a day is replayed once all its races have their result (or abandoned), or two days on. Each day is
  replayed once; run the workflow with a day and "again" ticked to redo one.
- **Where:** each pick goes in `horse_replay` (never `horse_bets`), one row per pick per snapshot. Each snapshot's
  races, runners scored, picks and skipped races (with the reason) go in `horse_replay_runs`, and the day in
  `horse_replay_days`.

**The check** (section 4 of the spec) runs on every replayed day: the 09:30 replay must make the live 09:30 picks
exactly (horse, bet365 price, stake, P/L at BOG, SP and Betfair SP, and every runner's p and ev). `horse_replay_days`
says whether it passed, and the page counts only the days that did, naming any it left out. 14 Dec passed (Actions
run of 14 Dec, 22:29 UTC). `replay.py --check` (the workflow with "check" ticked) runs the check alone and saves
nothing; it fails if a pick differs.

**The inputs:** the picks save what they read besides the prices to Storage (`inputs/<day>_0930.json.gz`). 14 Dec ran
before they were saved, so its cards are rebuilt from the results pages in Storage (results taken out; our runners
the results call non-runners are left to the snapshot's prices), its going is the going in those results, and its
history is what `days.json` says the history had at 09:33.

**On the page** (Prices tab): "Best pick time", one row per snapshot time since 14 Dec, with bets, won, placed,
staked, P/L at bet365 BOG and at SP, the biggest drop from a high, and the difference against 09:30 over the same days.
"Pick overlap" splits that difference into the horses both picked (different prices) and the horses only one
picked. Then any day's picks, snapshot by snapshot.

Each pick time is made once. Run the workflow by hand with "again" ticked to replace one.

**The monthly retrain** trains on all the history and saves the models to Storage (`model/current`, with a copy in
`model/archive/<last day>`). It checks the new models score sensibly before replacing the old ones.

## Telegram

`telegram.py` posts the 09:30 picks to the Telegram channel the greyhound bets go to, in the same style, in units at
bet365 with Best Odds Guaranteed (`horse_bets.pl_bog`, as on the Horses page). A pick's stake is 1 or 2 units each
way, so 2 or 4 units staked. Every title starts 🐎 (the greyhounds' start 🐕), and each sport posts its own day's
results with its own totals.

- **The picks**, as soon as the 09:30 run has made them (the picks job runs it straight after): time and course,
  the horse, then bet365's price, the stake each way and the confidence, each on a line, and at the end the number of
  bets and units staked. With no picks, "No horse racing bets" and why: no GB jumps races, the 09:30 prices didn't
  come in, or nothing had value. A pick made later (the picks run again by hand) is posted on its own as an added bet.
- **Each pick's result**, at the first run after it's settled, so within about half an hour of its race: "OI OIII!"
  and "Won at" the odds it was paid at (bet365's price, or Sporting Life's SP when that was bigger); "Placed", where it
  finished and the odds; "Lost"; or "Void" with "Non-runner" or "Abandoned", stake back. A race with too few runners
  for places says it was settled win only.
- **The day's results**, once every pick has one and the day's last race has gone off: each pick, then today, the month
  and the total since the first post, as units staked - units returned - units won or lost. A void pick is left out
  of those. If a pick never settles, they go out with the 09:40 UTC morning job the next day, with it marked
  "no result".
- **A correction** if a pick is settled again differently in the next 3 days (a result or an SP put right).

What's been posted is kept in `gh_telegram` with the greyhounds' posts (the horse keys start `horse-`), written before
each message is sent, so nothing goes out twice. It uses the same `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` secrets,
and does nothing without them. A dry run of the picks posts nothing.

## The model and the rule

The research model, unchanged (`horses/model/`, copied from `~/horses/live/`; `score.py` splits `live_ew.py` into
train and score):
- **Win model:** LightGBM starting from the Betfair market (`init_score` = logit of its chance); 3 seeds; normalised per race.
- **Place model:** placed under bet365's standard terms, starting from the market's Harville place chance; 2 seeds.
- **Place chance:** `ppa` = (place model + calibrated Harville on the win model) / 2.
- **Betfair price:** the snapshot's last traded price, or the mid of best back and lay when there's none or it's more than 25% outside them (below back ÷ 1.25 or above lay × 1.25). A race with any runner unpriced is skipped.
- **Terms:** bet365's standard terms for the runners at the pick time (`lab.ew_terms`). Enhanced terms are logged, not used.
- **Value:** `ev = p(P−1) − (1−p) + ppa(P−1)·frac − (1−ppa)`, with `P` bet365's actual win price at the snapshot.
- **Pick rule:** ev above 0, Betfair price 2.0–12.0, the race has each-way terms, and bet365 has a price (not scratched or suspended). More than one pick in a race is allowed, and so is a day with none.
- **Stake:** 2u each-way if ev is over 0.2, else 1u each-way.
- **Confidence out of 10:** one point for each 0.05 of ev, so the 2u picks score 5 and up, and ev of 0.45 or more scores 10. In the research backtest the return per bet rose with ev:

  | ev | bets | return per bet |
  |---|---|---|
  | 0.15–0.2 | 208 | 0.20u |
  | 0.2–0.3 | 222 | 0.30u |
  | 0.3–0.5 | 90 | 0.65u |
  | 0.5–1 | 12 | 1.69u |

**Settlement** (`settle.py`), bet365 with Best Odds Guaranteed:
- **Price:** the better of the price taken and the bookmakers' SP.
- **Win half:** (price − 1) × stake if it won, else −stake.
- **Place half:** (price − 1) × fraction × stake if it placed, else −stake.
- **Places:** the standard terms for the field at the off.
- **Dead heats:** the share of the stake the dead heat covers is paid at full odds and the rest is lost.
- **Rule 4:** ignored, but flagged when a runner came out after the pick.
- **Void:** a pick that didn't run, or an abandoned race.
- **4 or fewer ran:** settled win only, and noted.
- **Comparisons:** the same bet at bookmakers' SP (`pl_sp`), and the win half at Betfair SP less 5% (`pl_bsp_win`).

## Storage (bucket `horses`)

| Path | What | Size |
|---|---|---|
| `raw_sl/`, `betfair/` | the morning job's raw files | about 0.3 MB a day, 100 MB a year |
| `model/history/` | `races.parquet`, `runners_bf.parquet`, `days.json` | about 31 MB, growing about 4 MB a year |
| `model/current/`, `model/archive/<day>/` | the models: 5 LightGBM `.txt` files and `meta.json` | a few MB each month |
| `inputs/<day>_0930.json.gz` | what the 09:30 picks read besides the prices, for the replay: the cards, the going, the history's race ids | small, one a day |

The jobs keep their copy of `model/history` and `model/current` in GitHub's cache (`horses/stored.py`, as the
greyhound job does with its database). Each run asks Storage whether a file has changed, which is a small request,
and downloads it only if it has. The morning job puts its new history straight into the cache, so the picks
normally download nothing. Without this, the picks alone would download about 2 GB a month, against the free
plan's 5 GB.

## MoviOdds quota

The free plan allows 5,000 requests a month (UTC), counted across all your keys, at most 30 a minute. There's
no endpoint that shows usage; your MoviOdds account page does.

| | requests |
|---|---|
| Greyhounds: the board every quarter hour, 09:00 to an hour after the last race | about 58 a day, 1,800 a month |
| Horses: recent winter cards (14–22 races), including bet365.com at 09:30 and 11:00 | 31–39 a day, about 36 on average; 1,120 a month |
| Horses: Boxing Day size card (~60 races) | about 70 that day |
| Both together | about 2,900 a month, leaving about 2,000 |

Each horse snapshot is one request for the whole board, which carries each-way terms (from MoviOdds' docs).
The horse function stops itself at 90 requests a day or 2,600 a month (`DAY_MAX`, `MONTH_MAX` in `index.ts`). It
counts its own requests in `horse_snapshots`.

## Setup for the price log (once, done 13 Dec)

1. SQL Editor: run `supabase/migration_horses.sql`.
2. Deploy: `npx supabase functions deploy horses --project-ref zvundupkryxvjwjghirn --no-verify-jwt --use-api`.
   It uses the greyhound function's secrets, so there's nothing new to add.
3. SQL Editor: run steps 1 and 2 of `supabase/horses_timer.sql`, the one-off check. It answers with counts:
   - how many of today's races and runners bet365.com has priced on the one board;
   - the each-way terms;
   - how many runners have the same price on bet365.com and .com.au;
   - the requests a full day takes.
4. If the counts look right, run step 3 to start the timer.
5. Push. The morning job runs from GitHub, using the `SUPABASE_URL` and `SUPABASE_SECRET_KEY` secrets the greyhounds already use.

Watch it: `select * from horse_snapshots order by id desc limit 20;`. Stop it: `select cron.unschedule('horses');`.

## Setup for the picks (once)

1. SQL Editor: run `supabase/migration_horses_picks.sql`.
2. Storage → bucket `horses`: make a folder `model`, inside it `history`, and upload the three seed files from
   `horses/work/seed/` on the Mac: `races.parquet`, `runners_bf.parquet`, `days.json`. They're built from the
   research data up to 12 Dec and are under Storage's 50 MB file limit. To build them again:
   ```
   cd horses/model
   HORSES_DB=../work/db python build_db.py && HORSES_DB=../work/db python build_bf.py
   HORSES_DB=../work/db python make_seed.py 2026-12-12 ../work/seed
   ```
3. Push. Then GitHub → Actions → "Horses train" → Run workflow. It takes a few minutes and saves the models.
4. Try it without saving anything: Actions → "Horses picks" → Run workflow with label `0930`, today's date and
   "Dry run" ticked. It scores today's races at the 09:30 prices and logs the counts.
5. Push, then SQL Editor: run `supabase/horses_jobs_timer.sql`. It starts the picks at 09:33, the results in the
   morning and every 30 minutes through the day, and the monthly retrain.

Watch them: `select * from horse_pick_runs order by made_at desc;` and `select * from horse_bets order by day desc, off_at;`.
Stop them: `select cron.unschedule('horses-picks');` (or `horses-results`, `horses-results-today`, `horses-train`,
`horses-replay`).

## Setup for the replay (once)

1. SQL Editor: run `supabase/migration_horses_replay.sql` (`horse_replay`, `horse_replay_runs`, `horse_replay_days`).
   Run it before pushing: the replay job stops with a pointer to it if the tables aren't there.
2. Push.
3. SQL Editor: run `supabase/horses_jobs_timer.sql` again. It adds `horses-replay` at 10:20 and 22:20 UTC, and
   reschedules the others as they were.
4. To fill in 14 Dec straight away: Actions → "Horses replay" → Run workflow, everything left empty.

Watch it: `select * from horse_replay_days order by day desc;` and
`select label, races_scored, picks, skipped from horse_replay_runs where day = '2026-12-14' order by taken_at;`.

## Setup for the silks (once)

1. SQL Editor: run `supabase/migration_horses_silks.sql` (adds `horse_runners.silk`).
2. Optional: run `supabase/horses_silks_14dec.sql` to fill in 14 Dec's Plumpton silks, which ran before the column was there.

From then on the 09:30 picks and the results job save them. Before step 1 they print a pointer to the migration and
carry on, and the page shows the cloth number instead. The images come from Sporting Life
(`https://www.sportinglife.com/images/silks/<file>`).

## Tests

```
node supabase/functions/horses/plan.test.ts     # snapshot times, matching, rows (no packages)
node supabase/functions/horses/index.test.ts    # a whole day against fake Supabase, Betfair and MoviOdds
python3 -B horses/test_results.py               # the morning job, on saved pages and files from ~/horses (read only)
python3 -B horses/test_model.py                 # picks, settling and history; with pandas installed, the data parts too
python3 -B horses/test_replay.py                # the replay's pieces, a whole day against a fake Supabase, and the check
python3 -B horses/test_telegram.py              # the Telegram posts, a day against a fake Supabase and a fake channel
```

The model needs pandas, pyarrow, numpy and lightgbm (`horses/requirements.txt`). On the Mac, LightGBM also needs
`libomp`. These checks reproduce the research picks:

```
cd horses/model
HORSES_DB=<db> python live_ew.py 2026-12-12                  # the research reference: trains, scores the day
HORSES_DB=<db> python check_live.py 2026-12-12 <models>      # the live path and the picks job on the same day
```

`check_live.py` replays a past day through the picks code. Its cards are the day's results with the results taken
out. Betfair's morning price stands in for the snapshot, and bet365's price is live_ew's estimate. It then runs
`picks.main()` against a fake Supabase and settles the bets.

## Notes

- **The check against the research (13 Dec):**
  - `live_ew.py` gives the spec's picks: 11 Dec, Turbocharged and Eastern Fire (both 2nd); 12 Dec, Cobbler's Lad (2nd).
  - `score.py`, trained, saved, reloaded and scored, gives exactly live_ew's numbers on both days.
  - So does the live path in `check_live.py`: cards without results, the snapshot price in place of morningwap, and features built with today's runners added. It also runs `picks.main()` and settles: 11 Dec −0.68u and −0.65u (as live_ew), 12 Dec +1.25u (Cobbler's Lad at 2u each-way, confidence 10).
- **One fix to the research features:** `features.py` sorted the winning times for the speed standards with an unstable sort. Same-day races came out in an arbitrary order that changed as the data grew. Adding one day to the history changed 11,169 of 253,620 past speed figures, by up to 55 lbs. With daily rebuilds they would never settle, and they'd differ between training and scoring. A stable sort fixes it (0 changes). The spec's reference picks are the same with the fix.
- **The missing race on 14 Dec:** Plumpton had 7 races, and the 09:30 picks scored 6. The 15:30, a mares' NH flat
  race, wasn't in our list: Betfair gave it the race type `Flat`, and the race list took that as final without looking
  at the name (`2m Mares NHF`). Fixed: the name decides when the race type isn't a jumps type. Its prices that day
  weren't logged and can't be got back.
- **Going:** Sporting Life's race pages show no going until the result. The racecards page (`/racing/racecards/<day>`) has it for every race, so the picks take it from there. `horse_pick_runs.going_found` counts the races that got it.

- **bet365.com or .com.au:** the check on 13 Dec compared the two boards:
  - MoviOdds' default board (bet365.com.au) priced 169 of today's 172 runners in all 19 races; the 3 it didn't were non-runners.
  - bet365.com's board had runners for only 11 of the 19 races.
  - All 104 runners priced on both had the same price.

  So prices come from the default board (`site = 'com.au'` on the rows). Its each-way terms are only `3 Places` or `2 Places`, with no fraction. bet365.com's UK terms (`E/W 1/5 1-2-3`) are taken at 09:30 and 11:00 and kept on `horse_races`. Phase 2 decides on standard terms anyway (`lab.ew_terms`).
- **Price history:** MoviOdds also keeps each race's full price history (`/history?fi=<race id>`; the free plan reads the last 24 hours). That's one request per race and isn't used yet.
- **Storage:** `horse_prices` grows by about 3,000 rows a day. It should move to Storage files, as the greyhound log does, before it gets large.
