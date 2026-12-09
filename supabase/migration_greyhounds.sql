-- Greyhound picks: tables for the Greyhounds page and the automatic jobs.
-- Run in the Supabase SQL Editor. Safe to run again: it keeps existing data.
--
-- Who writes what:
--   gh_bf_markets, gh_bf_prices, gh_bf_results  <- the greyhounds-betfair Edge Function (Betfair, from a UK server)
--   gh_races, gh_model                          <- the GitHub Actions job (model picks + official GBGB results)
--   gh_days                                     <- a view: each day's totals, worked out from gh_races
-- Your login can only READ gh_races, gh_days, gh_model and gh_bf_markets. Only the server keys can write.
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

-- Opening price: the first Betfair back price seen for each runner. Never overwritten.
create table if not exists public.gh_bf_prices (
  market_id    text not null,
  selection_id text not null,
  price        numeric not null,
  size         numeric,
  seen_at      timestamptz not null default now(),
  primary key (market_id, selection_id)
);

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
  status       text not null,           -- pending / settled / skipped / not counted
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
  add column if not exists rp_pl numeric;
create index if not exists gh_races_day_idx on public.gh_races(day);
create index if not exists gh_races_kind_day_idx on public.gh_races(kind, day);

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
  coalesce(sum(fav_pl) filter (where fav_pl_bsp is not null and model_won is not null and result_source = 'official'), 0) as fav_bsp_sp_pl
from public.gh_races
group by kind, test, day;

-- The live model's description and its test on unseen races (one row).
create table if not exists public.gh_model (
  id         int primary key default 1 check (id = 1),
  info       jsonb not null,
  updated_at timestamptz not null default now()
);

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
  foreach t in array array['gh_bf_markets', 'gh_bf_prices', 'gh_bf_results', 'gh_races', 'gh_model', 'gh_bf_session'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['gh_races', 'gh_model', 'gh_bf_markets'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "signed in owner reads" on public.%I', t);
    execute format('create policy "signed in owner reads" on public.%I for select to authenticated using (public.my_user_id() is not null)', t);
  end loop;
end $$;
-- The view runs as whoever reads it (security_invoker), so gh_races' rule above still applies.
revoke all on public.gh_days from public, anon, authenticated;
grant select on public.gh_days to authenticated;
grant select on public.gh_days to service_role;

-- Private file storage for the model's working database (greyhounds.db.gz, made by greyhounds/seed.py). Only the server key can use it.
insert into storage.buckets (id, name, public)
values ('greyhounds', 'greyhounds', false)
on conflict (id) do nothing;

commit;

notify pgrst, 'reload schema';

select 'Greyhound tables ready.' as "Result";
