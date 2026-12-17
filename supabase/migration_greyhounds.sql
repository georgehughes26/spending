-- Greyhound picks: tables for the Greyhounds page and the automatic jobs.
-- Run in the Supabase SQL Editor. Safe to run again: it keeps existing data.
--
-- Who writes what:
--   gh_bf_markets, gh_bf_results,                    <- the greyhounds-betfair Edge Function (Betfair and
--   gh_bet365, gh_bet365_results,                       MoviOdds, from a UK server)
--   gh_bet365_ticks (the bet365 log)
--   gh_races, gh_bets, gh_model                      <- the GitHub Actions job (model picks, bets, official GBGB results)
--   gh_telegram                                      <- the same job: what it has posted to the Telegram channel
--   gh_days                                          <- a view: each day's totals, worked out from gh_races
-- Your login can only READ gh_races, gh_bets, gh_days, gh_model, gh_bf_markets and gh_bet365. Only the server keys can write.
begin;

-- Today's Betfair races and runners (trap, dog, Betfair selection id).
create table if not exists public.gh_bf_markets (
  market_id  text primary key,
  track      text not null,
  race_dt    timestamptz not null,
  name       text,
  distance   int,
  grade      text,
  runners    jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
create index if not exists gh_bf_markets_dt_idx on public.gh_bf_markets(race_dt);

-- Opening prices are no longer kept (Dec 2026): the projected SP and bet365 replaced them.
drop table if exists public.gh_bf_prices;

-- Betfair's projected SP is no longer kept (Dec 2026): the delayed app key never returns one.
drop table if exists public.gh_bf_sp;

-- The first bet365 price seen for each of the model's picks, and so each bet (from MoviOdds). Inserted once,
-- never changed. (At first only the bets' were saved: the job fills the other picks in from the bet365 log.)
create table if not exists public.gh_bet365 (
  race_id  text not null,
  trap     int not null,
  price    numeric not null,          -- decimal odds
  frac     text,                      -- as bet365 shows it, e.g. '6/4'
  seen_at  timestamptz not null default now(),
  primary key (race_id, trap)
);
create index if not exists gh_bet365_seen_idx on public.gh_bet365(seen_at);

-- Same-day result from bet365 (MoviOdds) for each of today's races on the page: the placings it gives (usually
-- 1st and 2nd) with their SPs, the favourite (an unplaced one with no position), and a bet's dog that wasn't
-- placed (no position, its final price as its SP). Replaced when it changes
-- (interim, then final); GBGB's result replaces it next morning.
create table if not exists public.gh_bet365_results (
  race_id      text not null,             -- our race (gh_races.race_id)
  trap         int not null,
  pos          int,                       -- finishing position; two dogs on 1 is a dead heat; empty: unplaced (the favourite or a bet's dog)
  name         text,
  sp_frac      text,                      -- bet365's SP as it shows it, e.g. '7/4'
  sp           numeric,                   -- the same as decimal odds
  fav          int not null default 0,    -- 1 = favourite (bet365's mark in the race's runners, else in its placings)
  status       text,                      -- result_interim / result_final
  resulted_at  text,                      -- as MoviOdds gives it
  saved_at     timestamptz not null default now(),
  primary key (race_id, trap)
);
create index if not exists gh_bet365_results_saved_idx on public.gh_bet365_results(saved_at);

-- The bet365 log (supabase/functions/greyhounds-betfair/bet365_log.ts): every UK and Irish runner's bet365
-- price from each quarter-hour MoviOdds board, a row only when something about the runner changed, and once a
-- race has resulted, a result row per runner. Holds today (and yesterday until the job's first run): the job
-- writes each finished day to Storage as greyhounds/bet365/YYYY-MM-DD.csv.gz and then removes its rows.
create table if not exists public.gh_bet365_ticks (
  day          date not null,             -- UK date of the board
  check_at     timestamptz not null,      -- when the check ran (every row of one check has the same)
  kind         text not null,             -- price / result
  mv_race_id   text not null,             -- MoviOdds' race id
  trap         int not null,
  dog          text not null default '',
  race_id      text,                      -- ours (gh_races) when matched: start within 3 minutes and a dog's name
  course       text,
  jump_at      timestamptz,               -- advertised start
  race_no      int,
  race_status  text,                      -- open / off / suspended / result_interim / result_final ...
  win_frac     text,                      -- price rows: the price now; result rows: its last price on the board
  win_odds     numeric,
  price_ts     text,                      -- when MoviOdds last saw the price change, as it gives it
  scratched    boolean not null default false,
  suspended    boolean not null default false,
  fav          boolean not null default false, -- bet365's favourite
  pos          int,                       -- result rows: finishing position; empty: unplaced
  sp_frac      text,                      -- result rows: bet365's SP from its placing only; empty when there's none
  sp_odds      numeric,
  primary key (day, mv_race_id, kind, trap, dog, check_at)
);
create index if not exists gh_bet365_ticks_jump_idx on public.gh_bet365_ticks(day, jump_at);

-- The last row saved for each runner, which the next check compares with.
drop view if exists public.gh_bet365_ticks_last;
create view public.gh_bet365_ticks_last with (security_invoker = true) as
  select distinct on (day, mv_race_id, kind, trap, dog) *
  from public.gh_bet365_ticks
  order by day, mv_race_id, kind, trap, dog, check_at desc;

-- Same-day result from Betfair: winner(s) and every runner's Betfair Starting Price.
create table if not exists public.gh_bf_results (
  market_id  text primary key,
  winners    jsonb not null,            -- ["selection id", ...]
  bsp        jsonb not null default '{}', -- {"selection id": 3.45, ...}
  settled_at timestamptz not null default now()
);

-- One row per race for the Greyhounds page, written by the GitHub job.
-- Won and P/L columns are empty until a race is settled, and for skipped races.
create table if not exists public.gh_races (
  race_id      text primary key,
  kind         text not null default 'live', -- live / replay (a past day re-run with a model that hadn't seen it)
  test         boolean not null default false, -- a live test day: shown, never counted
  race_dt      timestamptz not null,
  day          date not null,           -- UK date
  track        text not null,
  grade        text,
  distance     int,
  status       text not null,           -- pending / settled / skipped / not counted / void (the pick didn't run)
  version      text,                    -- model that picked it: v2, v2-wf, v2-holdout
  model_trap   int,
  model_pick   text,
  win_chance   int,                     -- model v2 estimate, %
  margin       numeric,
  coverage     numeric,
  rp_trap      int,                     -- Racing Post's pick, on days Racing Post could be read
  rp_pick      text,
  agree        boolean,                 -- Racing Post picked the same dog
  open_price   numeric,                 -- Betfair opening price of the model pick
  model_bsp    numeric,                 -- Betfair SP of the model pick
  fav_bsp      numeric,                 -- Betfair SP of the favourite
  price_move   text,                    -- shortened / drifted / steady (opening price -> Betfair SP)
  winner_trap  int,
  winner       text,
  winner_sp    text,                    -- 'BSP 3.45' until the official bookmaker SP replaces it
  result_source text,                   -- provisional (Betfair) / official (GBGB)
  fav_trap     int,
  model_won    int,
  model_pl     numeric,                 -- £1 at SP
  model_pl_open numeric,                -- £1 at opening price
  model_pl_bsp numeric,                 -- £1 at Betfair SP, 5% commission off winnings
  fav_pl_bsp   numeric,
  fav_won      int,
  fav_pl       numeric,
  rp_won       int,
  rp_pl        numeric,
  model_b365   numeric,                 -- the model pick's first bet365 price, decimal (as for the bets)
  model_b365_frac text,
  model_units  numeric,                 -- 1 unit on the pick, as the bets are paid: first bet365 price with Best
                                        -- Odds Guaranteed, or bookmaker SP without one. Empty until it's known
  updated_at   timestamptz not null default now()
);
-- For a gh_races table made by an earlier copy of this file.
alter table public.gh_races
  add column if not exists kind text not null default 'live',
  add column if not exists test boolean not null default false,
  add column if not exists version text,
  add column if not exists rp_trap int,
  add column if not exists rp_pick text,
  add column if not exists agree boolean,
  add column if not exists model_bsp numeric,
  add column if not exists fav_bsp numeric,
  add column if not exists model_pl_bsp numeric,
  add column if not exists fav_pl_bsp numeric,
  add column if not exists rp_won int,
  add column if not exists rp_pl numeric,
  add column if not exists model_b365 numeric,
  add column if not exists model_b365_frac text,
  add column if not exists model_units numeric;
create index if not exists gh_races_day_idx on public.gh_races(day);
create index if not exists gh_races_kind_day_idx on public.gh_races(kind, day);

-- One row per live bet (model v4 from 10 Dec 2026: 40%+ win chance is 1 unit, 50%+ is 2 units),
-- written by the GitHub job (greyhounds/bets.py). P/L is in units and empty until it's known.
create table if not exists public.gh_bets (
  race_id        text primary key,
  day            date not null,         -- UK date
  race_dt        timestamptz not null,
  track          text not null,
  grade          text,
  distance       int,
  trap           int not null,
  dog            text,
  chance         int not null,          -- the model's win chance, %, rounded down (49.96 is 49)
  stake          int not null,          -- units
  status         text not null,         -- pending / won / lost / void (the dog didn't run: 0 units, the stake back)
  winner         text,                  -- 'T3 Dog Name'
  result         text,                  -- provisional (Betfair) / official (GBGB)
  b365           numeric,               -- first bet365 price seen, decimal
  b365_frac      text,
  b365_at        text,                  -- UK time it was seen, 'HH:MM'
  bookie_sp      numeric,               -- our dog's bookmaker SP, decimal, won or lost (bet365's on the day, then GBGB's)
  bookie_sp_text text,                  -- as GBGB shows it, e.g. '5/2F'
  pl_b365        numeric,               -- units at bet365, Best Odds Guaranteed (bigger of bet365 and bookmaker SP)
  pl_bookie      numeric,               -- units at bookmaker SP
  updated_at     timestamptz not null default now()
);
create index if not exists gh_bets_day_idx on public.gh_bets(day);
-- No Betfair SP for the live bets (Dec 2026): the delayed app key never returns one.
alter table public.gh_bets
  drop column if exists bf_sp,
  drop column if exists bf_sp_kind,
  drop column if exists pl_bf_sp;

-- Each day's totals, for the page's scoreboard and charts: the page adds days up
-- rather than loading every race. Favourite and Racing Post are scored on the
-- same races as the model (settled, counted, not skipped).
drop view if exists public.gh_days;
create view public.gh_days with (security_invoker = true) as
select kind, test, day,
  count(*)::int                                              as races,
  count(*) filter (where status = 'skipped')::int            as skipped,
  count(*) filter (where status = 'not counted')::int        as not_counted,
  count(*) filter (where status = 'pending')::int            as pending,
  count(model_won)::int                                      as model_n,
  coalesce(sum(model_won), 0)::int                           as model_wins,
  coalesce(sum(model_pl), 0)                                 as model_pl,
  -- winners still waiting for their SP (a same-day Betfair result): counted £0 in model_pl until it comes
  count(*) filter (where model_won = 1 and coalesce(winner_sp, '') = '')::int as model_sp_due,
  count(fav_won) filter (where model_won is not null)::int   as fav_n,
  coalesce(sum(fav_won) filter (where model_won is not null), 0)::int as fav_wins,
  coalesce(sum(fav_pl) filter (where model_won is not null), 0)       as fav_pl,
  count(rp_won) filter (where model_won is not null)::int    as rp_n,
  coalesce(sum(rp_won) filter (where model_won is not null), 0)::int  as rp_wins,
  coalesce(sum(rp_pl) filter (where model_won is not null), 0)        as rp_pl,
  -- the model by its win chance: under 25%, 25 to 34%, 35% or more
  count(model_won) filter (where win_chance < 25)::int                as low_n,
  coalesce(sum(model_won) filter (where win_chance < 25), 0)::int     as low_wins,
  coalesce(sum(model_pl) filter (where win_chance < 25), 0)           as low_pl,
  count(model_won) filter (where win_chance >= 25 and win_chance < 35)::int as mid_n,
  coalesce(sum(model_won) filter (where win_chance >= 25 and win_chance < 35), 0)::int as mid_wins,
  coalesce(sum(model_pl) filter (where win_chance >= 25 and win_chance < 35), 0) as mid_pl,
  count(model_won) filter (where win_chance >= 35)::int               as high_n,
  coalesce(sum(model_won) filter (where win_chance >= 35), 0)::int    as high_wins,
  coalesce(sum(model_pl) filter (where win_chance >= 35), 0)          as high_pl,
  count(fav_won) filter (where model_won is not null and win_chance >= 35)::int as high_fav_n,
  coalesce(sum(fav_won) filter (where model_won is not null and win_chance >= 35), 0)::int as high_fav_wins,
  coalesce(sum(fav_pl) filter (where model_won is not null and win_chance >= 35), 0) as high_fav_pl,
  -- opening price against SP, on the races where the model's dog had an opening price
  count(model_pl_open)::int                                  as open_n,
  coalesce(sum(model_won) filter (where model_pl_open is not null), 0)::int as open_wins,
  coalesce(sum(model_pl_open), 0)                            as open_pl,
  coalesce(sum(model_pl) filter (where model_pl_open is not null), 0) as open_sp_pl,
  count(*) filter (where price_move = 'shortened')::int      as shortened,
  count(*) filter (where price_move = 'drifted')::int        as drifted,
  count(*) filter (where price_move = 'steady')::int         as steady,
  -- bookmaker SP against Betfair SP (5% commission off winnings), like for like: races with an
  -- official result (so a real bookmaker SP) and a Betfair SP for the dog
  count(model_pl_bsp) filter (where result_source = 'official')::int as model_bsp_n,
  coalesce(sum(model_won) filter (where model_pl_bsp is not null and result_source = 'official'), 0)::int as model_bsp_wins,
  coalesce(sum(model_pl_bsp) filter (where result_source = 'official'), 0) as model_bsp_pl,
  coalesce(sum(model_pl) filter (where model_pl_bsp is not null and result_source = 'official'), 0) as model_bsp_sp_pl,
  count(fav_pl_bsp) filter (where model_won is not null and result_source = 'official')::int as fav_bsp_n,
  coalesce(sum(fav_won) filter (where fav_pl_bsp is not null and model_won is not null and result_source = 'official'), 0)::int as fav_bsp_wins,
  coalesce(sum(fav_pl_bsp) filter (where model_won is not null and result_source = 'official'), 0) as fav_bsp_pl,
  coalesce(sum(fav_pl) filter (where fav_pl_bsp is not null and model_won is not null and result_source = 'official'), 0) as fav_bsp_sp_pl,
  -- every pick at 1 unit, as the bets are paid (model_units): the All races view's totals
  count(model_units)::int                                    as units_n,
  coalesce(sum(model_won) filter (where model_units is not null), 0)::int as units_wins,
  coalesce(sum(model_units), 0)                              as units_pl,
  count(model_units) filter (where model_b365 is not null)::int as units_b365_n,
  -- the picks that didn't run (void, the stake back), and the settled ones left out for having no bet365 price
  count(*) filter (where status = 'void')::int               as units_void,
  count(*) filter (where status = 'settled' and model_won is not null and model_b365 is null)::int as units_no_b365
from public.gh_races
group by kind, test, day;

-- The live model's description and its test on unseen races (one row).
create table if not exists public.gh_model (
  id         int primary key default 1 check (id = 1),
  info       jsonb not null,
  updated_at timestamptz not null default now()
);

-- What the job has posted to the Telegram channel (greyhounds/telegram_posts.py), so nothing goes out twice.
-- A row is written before its message is sent; sent is true once Telegram has it.
create table if not exists public.gh_telegram (
  key        text primary key,          -- bets:<day> / bet:<race_id> (picked later) / result:<race_id> / day:<day> / fix:<race_id>:<status> / edit:<key>
  day        date not null,
  race_ids   jsonb not null default '[]', -- the bets it put out (bets: and bet:), so the channel's totals count only those
  status     text,                       -- result posts: won / lost / void as posted (an official result that differs gets a correction)
  units      numeric,                    -- result posts: units won or lost as posted
  sent       boolean not null default false,
  posted_at  timestamptz not null default now(),
  messages   jsonb                      -- {"<chat>": message id}, so a post can be edited (edit:<key> records an edit)
);
alter table public.gh_telegram add column if not exists messages jsonb;

-- Betfair login reuse for the Edge Function. No login can read it.
create table if not exists public.gh_bf_session (
  id         int primary key default 1 check (id = 1),
  token      text not null,
  created_at timestamptz not null default now()
);

-- Security: same model as the rest of the app. Server keys write; your login reads the page tables only.
do $$
declare t text;
begin
  foreach t in array array['gh_bf_markets', 'gh_bf_results', 'gh_bet365', 'gh_bet365_results', 'gh_bet365_ticks', 'gh_races', 'gh_bets', 'gh_model', 'gh_bf_session', 'gh_telegram'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  -- gh_bet365 too, so the Bets view shows a bet365 price as soon as it's seen, not after the job copies it
  foreach t in array array['gh_races', 'gh_bets', 'gh_model', 'gh_bf_markets', 'gh_bet365'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "signed in owner reads" on public.%I', t);
    execute format('create policy "signed in owner reads" on public.%I for select to authenticated using (public.my_user_id() is not null)', t);
  end loop;
end $$;
-- The view runs as whoever reads it (security_invoker), so gh_races' rule above still applies.
-- The log's view: server keys only.
revoke all on public.gh_bet365_ticks_last from public, anon, authenticated;
grant select on public.gh_bet365_ticks_last to service_role;
revoke all on public.gh_days from public, anon, authenticated;
grant select on public.gh_days to authenticated;
grant select on public.gh_days to service_role;

-- Private file storage for the model's working database (greyhounds.db.gz, made by greyhounds/seed.py) and the
-- bet365 log's daily files (bet365/YYYY-MM-DD.csv.gz). Only the server key can use it.
insert into storage.buckets (id, name, public)
values ('greyhounds', 'greyhounds', false)
on conflict (id) do nothing;

commit;

notify pgrst, 'reload schema';

select 'Greyhound tables ready.' as "Result";
