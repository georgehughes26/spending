# Horses: bet365 price log (Phase 1)

Phase 1 of `~/horses/HORSES_SPEC.md`: logs bet365 and Betfair prices for every runner in every GB jumps race
(chases, hurdles, bumpers), from today, so there's real bet365 price history before the model (Phase 2) starts
picking. Paper only: nothing is bet.

## What runs

| Part | Where | When |
|---|---|---|
| `supabase/functions/horses` | Supabase Edge Function (London), started by `supabase/horses_timer.sql` | every minute, 06:00–21:59 UTC |
| `horses/results.py` | GitHub Actions, `.github/workflows/horses.yml` | about 07:10 and 09:40 UTC |

**The Edge Function**, each minute:
- **Race list, every 30 minutes:** saves Betfair's list of today's GB jumps races and runners (`horse_races`, `horse_runners`). From 19:00 UK it saves tomorrow's too.
- **Snapshots:** when one is due, it asks MoviOdds once for bet365's whole horse board and Betfair for each race's win and place prices. It saves one row per runner in `horse_prices`. At the pick times (09:30, 11:00) it also asks for bet365.com's board, for the UK each-way terms. The snapshots are:
  - every half hour from 08:01 to the last off (`0801`, `0830` … `0930` … `1100` …);
  - one 10 minutes before each off (`T-10`);
  - one at 20:00 for tomorrow's races (`eve`).

  Snapshots that fall in the same minute share one request.
- **Results, every 5 minutes:** Betfair's same-day results for finished races (winner, placed, non-runners, BSPs) go to `horse_results`.

**The morning job** adds Sporting Life's positions (or PU, F, UR, NR), SPs and comments, plus Betfair's daily
files (BSP for win and place, `morningwap`). It keeps the raw files in Storage (bucket `horses`) for Phase 2's
daily refresh. It retries any day still missing something, up to 5 days back.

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

## Setup (once)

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

## Tests

```
node supabase/functions/horses/plan.test.ts     # snapshot times, matching, rows (no packages)
node supabase/functions/horses/index.test.ts    # a whole day against fake Supabase, Betfair and MoviOdds
python3 -B horses/test_results.py               # the morning job, on saved pages and files from ~/horses (read only)
```

## Notes

- **bet365.com or .com.au:** the check on 13 Dec compared the two boards:
  - MoviOdds' default board (bet365.com.au) priced 169 of today's 172 runners in all 19 races; the 3 it didn't were non-runners.
  - bet365.com's board had runners for only 11 of the 19 races.
  - All 104 runners priced on both had the same price.

  So prices come from the default board (`site = 'com.au'` on the rows). Its each-way terms are only `3 Places` or `2 Places`, with no fraction. bet365.com's UK terms (`E/W 1/5 1-2-3`) are taken at 09:30 and 11:00 and kept on `horse_races`. Phase 2 decides on standard terms anyway (`lab.ew_terms`).
- **Price history:** MoviOdds also keeps each race's full price history (`/history?fi=<race id>`; the free plan reads the last 24 hours). That's one request per race and isn't used yet.
- **Storage:** `horse_prices` grows by about 3,000 rows a day. It should move to Storage files, as the greyhound log does, before it gets large.
