# Greyhounds go-live: handover for Claude Code (10 Dec 2026)

**Goal:** by tonight the website runs the whole greyhound system on its own (GitHub Actions + Supabase), so George can switch off the Mac job (`bash ~/greyhounds/schedule_prices.sh --remove`).

**This replaces `GREYHOUNDS_V4_HANDOVER.md`.** That file was never built (the page still has `BET_RULE = 35%, 1 unit`), and several of its parts have since been dropped. Work from this file. Read the V4 file only for detail this one points to.

The working reference is `~/greyhounds` on the Mac (read its `README.md` first). It has run live all day today. Copy its logic; don't reinvent it.

**Merge, don't overwrite:** the repo's `greyhounds/` has cloud-only changes (`job.py`, `seed.py`, `supa.py`, `gbgb.due`, settle throttling, `STATS_DAYS`). Bring the Mac changes into them. Don't commit or push until George says so.

---

## 1. What the live system does now (on the Mac)

1. **Picks, once a day, from about 09:00.** Model v4.1 picks every UK race. A race is skipped if under half the dogs have a timed run at that track and distance (coverage < 0.5).
2. **Bets.** The top pick with a win chance of **40 or more is 1 unit**, **50 or more is 2 units**. No price is used to choose.
3. **bet365 price:** from MoviOdds, first price seen, kept once.
4. **Betfair SP:** projected (the SP near price from the last snapshot before the off). Your delayed key never gives the actual SP. **George has decided projected is enough.** No monthly historic-file job is needed.
5. **Bookmaker SP and official result:** from GBGB the next morning. Same-day results come from Betfair.
6. **P/L in units, three ways:**
   - bet365 with Best Odds Guaranteed: a winner pays the bigger of the bet365 price and the bookmaker SP, with no commission;
   - Betfair SP after 5% commission;
   - bookmaker SP.

   A loser costs its stake at any price. Dead heats are split, as in `export_bets.py`.

**Dropped since the V4 handover (don't build these):**
- George's own typed price: no `gh_my_prices` table and no input box.
- The first real Betfair price and the average Betfair price.
- Claude's daily hand-picked card (`add_pick.py`, the claude_card files).
- The monthly Betfair historic-file job for the actual SP.

---

## 2. Model v4.1 (the live model)

**Copy from `~/greyhounds` into `greyhounds/`:**
- `model_v4.json` (14.7 MB, the two-year model);
- `model_v4.py` (plain-Python tree scorer, nothing to install);
- `model.py`: `score_race_v4`, and `pick()` tries v4 first, then v3, then v2;
- `replay_v4.csv` and `replay.py`.

**The model:**
- Five averaged LightGBM copies, trained on GBGB results 1 Jan 2025 – 9 Dec 2026.
- Features are the v3 form columns plus: trap, runners, track, distance, grade class, age in months, sex, days since a bitch's last season, and sire (top 200).

**Replays:**
- `replay_v4.csv` holds 41,676 walk-forward picks for 1 Jan – 9 Dec 2026. Each month was scored by a copy trained only on earlier races.
- `replay.py` loads them with label `v4.1-wf`, deletes replay picks outside that range, and replays later days with the live model.

**Test result for the page** (Betfair SP after 5% commission, and bookmaker SP), Jan – 9 Dec 2026:
- 3,392 bets, 1,673 won, 4,050 units staked;
- **+1,001.7 units at Betfair SP**, **+310.5 units at bookmaker SP**;
- every month up.

Monthly units at Betfair SP:

| Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec (to 3rd) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| +98.2 | +65.2 | +146.9 | +84.4 | +53.0 | +72.0 | +58.1 | +130.6 | +54.6 | +182.9 | +45.0 | +10.8 |

**Repo tidy:** delete the `model_v2_wf_*`, `model_v2_holdout` and `model_v3_wf_*` files, `train.py` and `audit.py`. Keep `model_v2.json` and `model_v3.json` as fallbacks.

**Retraining:** Claude retrains monthly, around the 1st, in its own workspace from a copy of the database. It hands over a new `model_v4.json` and `replay_v4.csv`. Nothing in the cloud trains.

---

## 3. Dog details (v4 needs them)

As in V4 handover section 2:
- **db.py:** table `dog_info(dog_id PK, born, sex, season, sire, dam)`. `dog_details(con)` returns `{norm(name): (born, sex, season, sire)}`, and `stats_before()` adds `"dogs"`.
- **gbgb.py:** `save_meeting()` upserts `dog_info` for every runner.
- **gbgb.settle_live:** also copy today's fix. A trial race with no time (`race_dt` like `'2026-12-09 '`) is skipped in a try/except instead of crashing on `strptime`.
- **seed.py:** keep `dog_info` whole (about 13k rows).

---

## 4. Prices in the cloud

**Betfair** (Edge Function `greyhounds-betfair`, London, because Betfair blocks GitHub's US servers):
- Keep what it does now: markets and runners, and same-day results with winners.
- **Add the projected SP.** Run the function every 5 minutes during racing (pg_cron `*/5 7-22 * * *`, UK hours). Each run, for markets starting in the next 10 minutes or already past the off but not settled, call `listMarketBook` with `priceProjection.priceData = ["SP_AVAILABLE"]`, in batches of 20.
- **Upsert one row per runner:** `gh_bf_sp(market_id, selection_id, near, at)`. Keep only the latest row, not a history; the Mac's 5-minute `price_snaps` history is no longer needed.
  - The last `near` before the off is the projected Betfair SP.
  - If the results call ever returns an actual BSP, that wins, with kind `actual`.
- **Drop `gh_bf_prices`** (opening prices), and the `bf_open`, `bf_avg`, `bf_last`, `bf_prices_seen`, `pl_bf_open` and `pl_bf_avg` fields.

**bet365** (MoviOdds). Put this in the same Edge Function, so it runs from London and keeps all the outside API keys in one place:
- **Secret:** `MOVIODDS_API_KEY`. **George types it into Edge Functions → Secrets himself.** Never ask for it in chat or log it.
- **Request:**
  - `GET https://moviodds.com/racing?code=greyhound`, header `X-API-Key` (as in `~/greyhounds/moviodds.py`).
  - The response has races with `region` (`"101"` is UK/IRE), `course` (sometimes blank), `jump_utc`, `status`, and `runners[]` with `number`, `name`, `win_odds` (decimal), `win_frac` and `scratched`.
- **When to call:** only from 09:00 UK, only on the run at about 1 past each quarter (MoviOdds updates every 15 minutes, so use a minute check like `minute % 15 == 1`), and only while one of today's bets (not started) has no bet365 price. Stop calling once every bet has one.
  - Free plan: 5,000 requests a month, 30 a minute. This uses at most about 50 a day.
- **Matching a bet:** start time within ±3 minutes (convert `jump_utc` to UK time), the same trap number, and the normalised dog name. Copy `~/greyhounds/moviodds.py`, including `_norm()`.
- **Saving:** keep the **first** price only, in `gh_bet365(race_id PK, trap, price, frac, seen_at)`. Insert, never update.
- **Logging:** counts only, e.g. "24 of 149 UK/IRE races priced; 8 bets needed a price, 0 found".

---

## 5. The job (GitHub Actions, `greyhounds.yml` + `job.py`)

Keep the current shape: every half hour, database in Storage, picks after yesterday's official results or from 09:30. Add:
- **The bet rule** (40+ is 1 unit, 50+ is 2 units, coverage ≥ 0.5) wherever picks become bets.
- **Copying in `gh_bet365` and `gh_bf_sp`.**
- **One row per bet in `gh_races`** (or a new `gh_bets` if cleaner), with the fields `export_bets.py` writes:
  - `race_id, date, time, track, grade, distance, trap, dog, chance, stake, status, winner, result`;
  - `b365, b365_frac, b365_at`;
  - `bf_sp, bf_sp_kind`;
  - `bookie_sp, bookie_sp_text`;
  - `pl_b365, pl_bf_sp, pl_bookie`.

  Copy the P/L maths from `export_bets.py` exactly. `pl_b365` uses BOG: `max(b365, bookie_sp)` once the bookmaker SP is known, else `b365` provisionally.
- **Bets count from 10 Dec 2026** (`LIVE_START`). Only picks made before the off count (`picks.created ≤ race_dt`).
- **Import the Mac's live bets.** Bring in today's live picks and prices from the Mac database, so the website history starts on 10 Dec with no gap. Easiest: run `seed.py` on George's `~/greyhounds/greyhounds.db` tonight after racing, then upload the new `greyhounds.db.gz`. The trimmed copy must stay under 45 MB. `runs` is now two years (55 MB), and seed keeps 150 days, so it should be fine. Check.

---

## 6. The page (Bets view)

**Match the Claude dashboard George is using now. Its layout:**
- **Three tiles:** units at bet365 (Best Odds Guaranteed), at Betfair SP, and at bookmaker SP. Each shows how many settled bets it counts.
- **Bets by day** (day picker), with columns:
  - Time, Track, Bet (trap colour and dog), Chance, Units;
  - **bet365**: first price and the time it was seen. If the bookmaker SP is bigger, show the bookmaker SP with a green **BOG** tag instead, and the original price on hover;
  - **Betfair SP** (grey "projected" until actual);
  - **Bookmaker SP** ("not needed" for losers until GBGB has it);
  - Result, Units at bet365, Units at Betfair SP.
- **Running profit chart:** one line each for bet365, Betfair SP and bookmaker SP.
- **Day-by-day table:** bets, won, units staked, and P/L at the three prices.
- **The 2026 test table** from section 2.
- **Results:** in units and £, **never percentages** (no ROI, strike rate or win %). George finds percentages hard to use.
- **Wording:** "40 or more win chance" is fine for the rule.
- **Remove:** the old 35% `BET_RULE` and its "on trial" wording.

---

## 7. Switching over tonight

1. Build and test against a copy, then tell George what to do. He commits, pushes, deploys the function and adds secrets himself.
2. **George adds** `MOVIODDS_API_KEY` in Supabase Edge Function secrets, and changes the Betfair timer to `*/5`.
3. After the last race, run `seed.py` on the Mac database. Upload `greyhounds.db.gz` to Storage, bucket `greyhounds`.
4. **Check the first cloud runs** in GitHub Actions and the function logs:
   - picks made;
   - bet365 prices matched from 09:01;
   - projected SPs filling in before each off;
   - results settling.
5. When a full day has worked, George runs `bash ~/greyhounds/schedule_prices.sh --remove` to stop the Mac job. Claude's dashboard artifact can then be retired.
