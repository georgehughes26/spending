# Greyhounds: handover for Claude Code

The aim is to move George's greyhound picks system into this app (George, `~/spending`), so it runs without his laptop and has its own **Greyhounds** page. This file says what already exists, what has been decided, and what to build. Read all of it before starting.

---

## 1. What the system does

Every day it picks a winner for every UK greyhound race and tracks how those picks would have done. It is **paper only, with no real bets**. Each pick is scored as a £1 level stake at the official starting price (SP).

It compares three pickers:

- **Model**: our model, v2. This is the one that matters.
- **Favourite**: the SP favourite in each race, as a benchmark.
- **Racing Post pick**: the RP tipster's selection. It only exists on days the Racing Post site can be read (see 4.3).

Two other numbers are tracked:

- **Opening price**: the first Betfair back price seen for the model's pick, recorded every 15 minutes and never updated. It shows whether the model's dogs shorten or drift before the off.
- **Results**: first the same-day Betfair result, with Betfair SP (BSP) shown as `BSP 3.45`. The official GBGB result and bookmaker SP replace it the next morning.

**Skip rule:** if fewer than half the field have form (`coverage < 0.5`), the race is skipped. It is shown as skipped and kept out of every total.

**Dates:**

- Live counting starts **10 Dec 2026**.
- **9 Dec 2026** is a test day: it runs live end to end but is shown separately and never counted in P/L.
- **Replays:** every day from **28 Oct to 8 Dec** has been re-run with a model that had not seen that day. This is a walk-forward test, retrained weekly. Replays are shown separately from live picks and never mixed into the live scoreboard.

---

## 2. Where it lives today: `~/greyhounds` (Python and SQLite, run by hand on the Mac)

Everything currently runs on George's MacBook. The code is Python 3 using the standard library, plus `certifi`. `train.py` needs numpy and scipy.

### 2.1 Daily flow

| When | Command | What it does |
|---|---|---|
| Every 15 min, 08:00–21:45 | `prices.py` (cron, via `schedule_prices.sh`) | Records Betfair opening prices for upcoming races that don't have one yet |
| Morning | `daily.py` | 1. `settle.settle_all`: Betfair same-day results, GBGB official results for past days, re-picks old v1 picks with v2. 2. `replay.run`: replays any new day that now has GBGB results. 3. `history.ensure(con, 7)`: keeps a 7-day form backlog from GBGB. 4. `morning.main()`: today's runners from Betfair, the RP pick from one Racing Post request, form from GBGB history, v2 picks, skip rule. 5. `export_dashboard.main()` |
| Any time | `settle.py` | Settles finished races from Betfair and exports |

### 2.2 Files

| File | Role |
|---|---|
| `db.py` | SQLite schema and migrations (`greyhounds.db`), `LIVE_START`, `TEST_DAYS`, `history_runs(con, dog_id, before_dt)`, `stats_before(con, day)` (trap and trainer win records before a day), `save_pick`, `sp_decimal` |
| `gbgb.py` | GBGB API client. `collect_day` stores full results including trials, sectionals, beaten distance, weight and trainer. `settle_live` matches races by track and time (±2 min) |
| `betfair.py` | Betfair Exchange API-NG client (delayed app key). Config in `betfair_config.json`, which is secret: never read or print it |
| `rp.py` | Racing Post JSON client. 4 s delay, disk cache, raises `Blocked` on 403/429 |
| `model.py` | v1 (old) and **v2** scoring. `pick(race, runners, race_dt, stats)` returns `(ranked, version)`. `MIN_COVERAGE = 0.5` |
| `model_v2.json` | The live model: weights, means and SDs, trained 14 Oct to 8 Dec |
| `model_v2_holdout.json`, `model_v2_wf_*.json` | Models used only for replays. Each was trained only on races before the days it replays |
| `train.py` | Fits v2. CLI options: `--train-start --test-start --end --lam --save` |
| `morning.py`, `settle.py`, `evening.py`, `replay.py`, `history.py`, `prices.py`, `daily.py` | The jobs above |
| `export_dashboard.py` | Writes `export/dashboard.json`, one row per race. Its fields are the best spec for `gh_races` (see 5.2) |
| `report.py`, `audit.py` | Summaries and checks (look-ahead, data health) |

### 2.3 SQLite tables in `greyhounds.db`

| Table | Contents |
|---|---|
| `races` | One row per race. `race_id` prefix: `g` = GBGB, `bf` = Betfair, digits = Racing Post. Also `market_id`, `trial`, `hcap` |
| `runs` | Runners and results, plus sectional, beaten distance, weight and trainer |
| `outcomes` | Winner, winner SP, favourite trap and SP. `source` is betfair or gbgb |
| `picks` | One row per pick. `source` is model, fav, rp or claude. `mode` is live, backtest or replay. Also `version`, `coverage`, `created` |
| `gbgb_days` | Which days have been collected from GBGB |
| `bf_markets`, `bf_runners`, `prices`, `bsp` | Betfair data |

The form history runs from 30 Sep 2026 and grows daily. It is about 70 days so far.

---

## 3. The model (v2)

v2 is a conditional-logit (softmax) model across the runners in a race. It uses standardised features, and its weights were fitted with L-BFGS plus L2 regularisation (`lam = 3e-3`). Its output is a **win chance %** for each dog, and the pick is the highest.

**Features (`V2_COLS`):**

- **Time:** best, average and last time against the race's average, each with a "missing" flag (`t_best_gap`, `t_best_na`, `t_avg_gap`, `t_avg_na`, `t_last_gap`, `t_last_na`)
- **Sectionals:** best and average, each with a "missing" flag (`sec_best_gap`, `sec_best_na`, `sec_avg_gap`, `sec_avg_na`)
- **Early pace:** `ep`, `ep_rel`
- **Recent form:**
  - finishing position (`pos_avg`)
  - beaten distance (`btn_avg`)
  - win rate (`winrate`)
  - days since last run, and a long-rest flag (`log_days`, `long_rest`)
  - runs at this track and distance (`n_same`)
- **Trap and trainer:** win rate from this trap (`trap_wr`), trainer win rate (`trainer_wr`)
- **Grade and running style:** grade movement (`gmove`), rails runner drawn inside (`rails_in`), wide runner drawn outside (`wide_out`), last run was a trial (`trial_last`)

**Fairness rules (must be kept):**

- Only form from **before** the race is used.
- A replay day is always scored by a model whose training ended **before** that day.

**Results so far, from the replay of 28 Oct – 8 Dec (5,006 races, £1 at SP):**

| | Strike | ROI |
|---|---|---|
| Model, all picks | 27.0% | −20.5% |
| Favourite | 36.4% | −16.4% |
| Model, win chance 35% or more (360 races) | 41.7% | −3.1% |
| Favourite, in those same 360 races | | −16.9% |

The 35% cut-off was chosen after looking at the data, so it needs proving on live races before anyone trusts it.

---

## 4. Data sources and their limits (important)

### 4.1 GBGB (official results)

- `https://api.gbgb.org.uk/api/results?page=1&itemsPerPage=200&date=YYYY-MM-DD` lists the day's meetings.
- `.../api/results/meeting/{meetingId}` gives full runners: SP, finishing position, times, sectionals, comments, weight, trainer.
- Results are published the **next day**. Trials are the races with no SP.
- It returns 503 "back-end at capacity" if requests come too fast. Keep about 2 s between requests and back off.
- **Not yet tested from GitHub's US runners.** Test this first in stage 2.

### 4.2 Betfair Exchange API-NG (runners, opening prices, same-day results)

- **Blocks US IP addresses**, which rules out GitHub Actions. That is why it runs as a **Supabase Edge Function in London** (`x-region: eu-west-2`).
- George uses the free **delayed** app key. Login is interactive (`identitysso.betfair.com/api/login`).
- `listMarketCatalogue`: eventTypeId 4339, GB, WIN markets. Runner names look like `1. Dog Name`.
- `listMarketBook`: use `EX_BEST_OFFERS` in batches of 40 and `SP_TRADED` in batches of 25.
- **Known issue:** BSP often comes back missing for settled markets on the delayed key. GBGB fixes it the next day.

### 4.3 Racing Post (the RP pick only)

- Blocks quickly. George's home IP was blocked after about 100 requests. It is now limited to **one request a day**.
- **Do not** add VPNs, proxies or IP rotation to get around blocks. This was decided.
- From a cloud runner it will probably be blocked too. If so, the Racing Post pick just doesn't appear for that day, and everything else carries on.

---

## 5. Move to this app: plan and status

### Decisions already made by George

- Betfair runs in a **Supabase Edge Function**, because GitHub runners are in the US.
- Daily settling, picks and the model run in **GitHub Actions**, like `garmin-sync.yml`.
- A new **Greyhounds page in this app** replaces the separate Claude dashboard.
- Claude's own hand picks (`source = 'claude'`) are **dropped**. Don't show them.

### Stage 1: Betfair in Supabase (code written, not set up yet)

These files are untracked in this repo:

- **`supabase/migration_greyhounds.sql`** creates:
  - `gh_bf_markets`, `gh_bf_prices` (opening price, never overwritten) and `gh_bf_results`, written by the Edge Function;
  - `gh_races` (one row per race for the page) and `gh_model`, written by the GitHub job;
  - `gh_bf_session` (Betfair token reuse);
  - RLS: only `service_role` can write; signed-in users with `my_user_id()` can read `gh_races`, `gh_model` and `gh_bf_markets`;
  - a private storage bucket, `greyhounds`.
- **`supabase/functions/greyhounds-betfair/index.ts`** (Deno):
  - requires the `x-cron-secret` header;
  - saves today's markets, opening prices and results.
  - Secrets it needs: `BETFAIR_APP_KEY`, `BETFAIR_USERNAME`, `BETFAIR_PASSWORD`, `GH_CRON_SECRET`.
- **`supabase/greyhounds_timer.sql`**: pg_cron runs `2,17,32,47 7-22 * * *` and calls the function with `x-region: eu-west-2`. It needs a Vault secret named `greyhounds_cron_secret`.

**George still has to:**

1. Run the migration.
2. Deploy the function with "Enforce JWT verification" **off**.
3. Add the secrets and the Vault secret. **He types these in himself; they never go in chat.**
4. Run the timer SQL.
5. Check that `gh_bf_markets` fills up.

**Before he runs the migration,** add the columns the page needs (see 5.2).

### Stage 2: GitHub Actions daily job (to build)

A workflow under `.github/workflows/` that runs the Python from `~/greyhounds`. Copy that code into this repo, for example under `greyhounds/`.

1. Download `greyhounds.db` from the Supabase storage bucket `greyhounds`. The first time, George uploads his copy.
2. Pull the Betfair data from `gh_bf_markets`, `gh_bf_prices` and `gh_bf_results` into the SQLite tables (`bf_markets`, `bf_runners`, `prices`, `bsp`, `outcomes`). This **replaces** calling Betfair directly from Python.
3. Run the settle, replay, history and morning picks steps as `daily.py` does. Use GBGB directly, and the Racing Post only if it isn't blocked.
4. Write rows to `gh_races` (upsert) and the model summary to `gh_model`.
5. Upload `greyhounds.db` back to storage.

**When it runs:** start it from the Supabase timer, the way `garmin_timer.sql` does it (look at that pattern), early morning UK time. It also needs a few runs during the day so the same-day Betfair results reach `gh_races`. Alternatively, the page can join `gh_bf_results` itself.

**Secrets:** GitHub secrets for the Supabase URL and service key, named the way the existing workflows name them.

### Stage 3: Greyhounds page (to build)

**Routing and access:**

- Route `/greyhounds`, gated with `RequirePersonalAccess` (`running_access`), like Health and the Bet Tracker.
- Add it to the sidebar and the mobile tab bar. The mobile bar is already five items, so check it still fits or merge it with Bets.

**Style:** copy `BetsPage.jsx` and `components/bets/*`. That means `Card`, the neon theme, `betTheme`, recharts, `FadeInStagger`, the money and percent helpers, and a data hook like the others in `src/hooks`.

**Contents** (these worked well on the Claude dashboard George has been using):

1. **Live / Replay switch** (plus a date filter). The default is Live once live rows exist. Test-day rows are labelled "Test day, not counted".
2. **Scoreboard tiles:** model, favourite and Racing Post. Each shows strike %, P/L at £1 SP and ROI. Skipped races are excluded.
3. **Today's picks table:** time, track, grade and distance, model pick (trap and dog), win chance %, opening price, Racing Post pick, then result (winner, SP, won or lost, P/L) once settled. Status is pending, settled or skipped.
4. **Profit over time:** a running P/L line for model and favourite (and Racing Post), plus a daily bar chart.
5. **Best picks:** results by win-chance band (under 25, 25–35, 35%+). Highlight the 35%+ line as a rule on trial.
6. **Price comparison:** P/L at opening price against P/L at SP, and whether the model's dogs shorten or drift.
7. **How the model was tested:** from `gh_model.info`, the held-out and walk-forward results and a plain-English note.

Every mark that uses colour also needs a word or sign, as the bets components already do.

### 5.2 `gh_races` columns to add before George runs the migration

`export/dashboard.json` (from `~/greyhounds/export_dashboard.py`) is the reference for what the page needs. The migration is missing:

- `kind` (live or replay)
- `test` (boolean)
- `version` (v2, v2-wf, v2-holdout)
- `rp_trap`, `rp_pick`, `rp_won`, `rp_pl`, `agree`

The page's totals need `rp_won` and `rp_pl` as well as `fav_won` and `fav_pl`.

---

## 6. Rules to keep

- **Never read** `.env`, `supabase/private/`, `~/greyhounds/betfair_config.json` or `betfair_session.json`. Secrets are entered by George himself.
- **Don't commit or push** unless George asks.
- **No workarounds for blocked sites** (VPNs, proxies, rotating IPs).
- **Keep the fairness rules:** no look-ahead, and replays only use models trained before the day.
- Live counting starts **10 Dec 2026**. 9 Dec is a test day. Replays are never mixed into live totals.

## 7. Suggested order

1. Add the columns in 5.2 to `migration_greyhounds.sql`. George then does the stage 1 setup.
2. Build the page against `gh_races`. To have data straight away, add a one-off `push_to_supabase.py` in `~/greyhounds` that upserts `export/dashboard.json` into `gh_races` using a service key from an environment variable George sets.
3. Build the stage 2 workflow. Then George's laptop is no longer needed and the cron job on his Mac can be removed (`./schedule_prices.sh --remove`).
