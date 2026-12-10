# Greyhounds v4: handover for Claude Code (9 Dec 2026, night)

This follows `GREYHOUNDS_HANDOVER.md` and your later changes (seed.py, Betfair SP card, Bets view).
The research copy in `~/greyhounds` on the Mac has moved on to **model v4**, a new bet rule and new price
tracking. Bring the repo's `greyhounds/` up to date with it.

**Merge, don't overwrite:** the repo copies have cloud changes (gbgb.due, settle throttling, job.py, seed.py,
STATS_DAYS). Don't commit until George says so.

## 1. Model v4 (replaces v3 as the live model)

- **What it is:** a boosted-tree model, 5 averaged LightGBM copies. It uses the v3 form columns plus:
  - trap, field size, track, distance and grade class;
  - dog details: age in months, sex, days since a bitch's last season, and sire.
- **No lightgbm install anywhere.** `model_v4.py` scores the exported trees in plain Python, from `model_v4.json` (11 MB). Its results match lightgbm's to 1e-15.
- **Files to copy from ~/greyhounds:**
  - `model_v4.py` and `model_v4.json` (new);
  - `model.py`: `score_race_v4`, and `pick()` now tries v4 first and falls back to v3 if v4 fails;
  - `replay.py` (rewritten, see section 4) and `replay_v4.csv` (new).
- **The bet rule:** the model's top pick at **40%+ win chance is 1 unit, 50%+ is 2 units**. Races under 0.5 coverage are never bets. In the page this replaces BET_RULE's 35% / 1 unit; stakes now depend on the chance.
- **Its test:** each month April–8 December 2026 was scored by a version trained only on earlier months:
  - 1,780 bets, 868 won;
  - 1,986 units staked;
  - **+187.4 units at Betfair SP** after 5% commission;
  - **−79.5 units at bookmaker SP**.

## 2. Dog details (needed by v4)

- **db.py:**
  - new table `dog_info(dog_id PK, born, sex, season, sire, dam)`;
  - `connect()` backfills it once from `export/gb_dogs.csv` (pulled from the GBGB cache) when it's empty;
  - `dog_details(con)` returns `{norm(name): (born, sex, season, sire)}`;
  - `stats_before()` now also returns `"dogs": dog_details(con)`.
- **gbgb.py:** `save_meeting()` also upserts `dog_info` for every runner (from `dogBorn`, `dogSex`, `dogSeason`, `dogSire` and `dogDam`).
- **seed.py:** keep `dog_info` whole. It's small: about 13k dogs.

## 3. Prices through the day

George wants three prices tracked per bet, plus the bookmaker SP:
- the first real Betfair price, and when it appeared;
- the **average** Betfair price from then to the off;
- Betfair SP.

**On the Mac:**
- `betfair.snapshot(market_ids)`: `listMarketBook` with `EX_BEST_OFFERS` and `SP_AVAILABLE`, in batches of 20. It gives back price and size, lay price, last traded price, amount matched and the SP near price.
- `prices.py` (rewritten):
  - takes a snapshot every 5 minutes (3 per cron run) into a new table `price_snaps(market_id, selection_id, at, back, back_size, lay, ltp, matched, near, formed)`;
  - the last evening run keeps going until the last race.
- **A snapshot only counts as a real price when the market has formed:** every runner has a back price, the book (sum of 1/back) is between 0.95 and 1.30, and at least £2 is on offer. Before that, markets show filler offers (1.22 on every dog), which is why the old "opening price" was useless.
- **Betfair SP:** the delayed app key never returns the actual SP. So `bf_sp` is the last **near price** before the off ("projected"), replaced by the actual SP from `bsp` or `bf_hist` (Betfair historic files, loaded by bfhist.py) when there is one.
- `prices.py` also runs `daily.py` once a day after 09:00 (with a lock file in logs/), and settles from Betfair and re-exports at the end of every run.

**For the cloud:**
- The Edge Function needs the same snapshot logic. Run it every 5 minutes (pg_cron `*/5`) during racing, into a `gh_bf_snaps` table.
- Copy the formed-market test exactly.
- Keep `gh_bf_prices` as is, or drop it.

## 4. Replays

- `replay.py` now loads the monthly v4 walk-forward picks for **1 Apr – 8 Dec** from `replay_v4.csv`: `race_id, day, trap, name, prob, margin, coverage`. These were scored with real lightgbm in research.
- It replays days after 8 Dec with the live v4 model once GBGB results are in.
- It deletes replay picks outside 1 Apr – 9 Dec, so the replay record is a single model.
- The version labels are `v4-wf` and `v4`.

## 5. The bets export and the page

- **`export_bets.py`** (new; called at the end of `export_dashboard.main()`) writes `export/bets.json`: one row per live v4 bet from 10 Dec. The fields are:
  - `race_id, date, time, track, grade, distance, trap, dog, chance, stake, status (pending/won/lost), winner, result (provisional/official)`;
  - `bf_open, bf_open_at, bf_avg, bf_last, bf_prices_seen, bf_sp, bf_sp_kind (actual/projected)`;
  - `bookie_sp, bookie_sp_text`;
  - `pl_bf_sp, pl_bf_avg, pl_bf_open, pl_bookie` (units; exchange prices after 5% commission, dead heats split).
- **The page's Bets view should show:**
  - today's bets with those prices;
  - **four P/Ls**: George's own early price (with Best Odds Guaranteed: a winner pays max(his price, bookmaker SP)), average Betfair, Betfair SP and bookmaker SP;
  - a running chart, a day-by-day table, and the Apr–Dec test table above.
- **George's own price:** he types the earliest price he took ("15/8", "evens" or "2.88") for each bet. Store it per user in a new Supabase table, for example `gh_my_prices(user_id, race_id, price, typed, at)`, following the RLS pattern of the other personal tables, and join it in the page.
- **The Claude dashboard (claude.ai artifact) already does all of this.** Copy its layout and logic.

## 6. Small edits already made on the Mac

- `morning.py`, `settle.py` and `export_dashboard.py` accept version `v4`, as they did `v2` and `v3`.

## 7. Coming next (not yet done)

- A 2025 GBGB download is running on the Mac (`history.py --days 708`). Tomorrow Claude retrains v4 with it and checks it really improves things before replacing `model_v4.json`.
- Monthly retraining of v4.
