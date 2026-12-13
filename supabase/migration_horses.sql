-- Horses: the bet365 price log for UK jumps racing (Phase 1 of ~/horses/HORSES_SPEC.md). Paper only.
-- Filled by the horses Edge Function (supabase/functions/horses) and the morning results job (horses/results.py).
-- Run this once in the SQL Editor. Safe to run again.

-- GB jumps races (chases, hurdles, bumpers) from Betfair's list, one row per race. bet365's details are added
-- from the MoviOdds board at each snapshot.
create table if not exists public.horse_races (
  race_id          text primary key,       -- Betfair's win market id
  day              date not null,           -- UK date
  off_at           timestamptz not null,    -- advertised off
  course           text not null,
  race_name        text,                    -- Betfair's market name, e.g. '2m4f Hcap Chs'
  race_type        text,                    -- chase / hurdle / nh flat
  bf_race_type     text,                    -- Betfair's own word for it
  handicap         boolean,
  distance         text,                    -- from the market name, e.g. '2m4f'
  declared         int,                     -- runners on Betfair's card when last saved
  bf_event_id      text,
  place_market_id  text,                    -- Betfair's "To Be Placed" market
  mv_race_id       text,                    -- bet365's race id (MoviOdds), once seen on the board
  going            text,                    -- bet365
  class            text,                    -- bet365
  b365_distance    text,                    -- bet365
  ew_places        int,                     -- bet365's each-way terms, as last seen
  ew_frac          text,                    -- e.g. '1/5'
  ew_raw           text,                    -- e.g. 'E/W 1/5 1-2-3'
  bf_result_at     timestamptz,             -- when Betfair's result came in
  field_at_off     int,                     -- runners that ran (Betfair)
  bf_places        int,                     -- places paid in Betfair's place market
  result_note      text,
  sl_race_id       text,                    -- Sporting Life's race id (morning job)
  sl_name          text,                    -- the race's full name (Sporting Life)
  sl_class         text,
  sl_going         text,
  sl_done_at       timestamptz,             -- Sporting Life's result saved (morning job)
  file_done_at     timestamptz,             -- Betfair's daily files read (morning job)
  updated_at       timestamptz not null default now()
);
-- Columns added after the first version: safe to run again.
alter table public.horse_races add column if not exists sl_done_at timestamptz;
alter table public.horse_races add column if not exists file_done_at timestamptz;
create index if not exists horse_races_day on public.horse_races (day, off_at);

-- Each race's runners, from Betfair (same selection id in the win and place markets).
create table if not exists public.horse_runners (
  race_id          text not null references public.horse_races (race_id) on delete cascade,
  selection_id     text not null,
  horse            text not null,
  cloth            int,
  draw             int,
  jockey           text,
  trainer          text,
  weight_lbs       int,
  official_rating  int,
  age              int,
  form             text,
  updated_at       timestamptz not null default now(),
  primary key (race_id, selection_id)
);

-- One row per runner per snapshot. label: the half hour ('0801', '0830', '0930', '1100' ...), 'T-10' (10 minutes
-- before the off) or 'eve' (20:00 the night before). Two labels from one look at the board share its prices.
create table if not exists public.horse_prices (
  race_id          text not null references public.horse_races (race_id) on delete cascade,
  selection_id     text not null,
  label            text not null,
  day              date not null,           -- the race's UK date
  taken_at         timestamptz not null,
  horse            text not null,
  site             text,                    -- the bet365 site the price is from: 'com' (UK), or 'com.au' if .com was off
  b365_win         numeric,                 -- bet365 fixed win price (decimal)
  b365_frac        text,
  b365_places      int,                     -- bet365 each-way terms at the time
  b365_ew_frac     text,
  b365_ew_raw      text,
  b365_scratched   boolean,
  b365_suspended   boolean,
  b365_price_ts    text,                    -- when MoviOdds last saw bet365's price change
  b365_source      text,                    -- MoviOdds' price_source: pm (full feed), ws (3-runner preview), card
  bf_back          numeric,                 -- Betfair win market: best back, best lay, last traded
  bf_lay           numeric,
  bf_ltp           numeric,
  bf_status        text,                    -- ACTIVE / REMOVED ...
  bf_place_back    numeric,                 -- Betfair place market
  bf_place_lay     numeric,
  bf_place_ltp     numeric,
  nonrunner        boolean not null default false,
  primary key (race_id, selection_id, label)
);
create index if not exists horse_prices_day on public.horse_prices (day, label);

-- One row per MoviOdds request (snapshots, and the one-off check), for the caps and to see what ran.
create table if not exists public.horse_snapshots (
  id               bigserial primary key,
  day              date not null,           -- UK date
  taken_at         timestamptz not null,
  slot             text,                    -- the half hour, or 'check'
  t10              text[],                  -- races whose T-10 this was
  eve              boolean,
  ok               boolean not null,
  requests         int not null default 1,  -- MoviOdds requests it made (2 when bet365.com was off)
  site             text,
  races            int,
  races_on_board   int,
  rows             int,
  b365_priced      int,
  bf_priced        int,
  note             text
);
create index if not exists horse_snapshots_day on public.horse_snapshots (day);

-- MoviOdds requests per UTC day (MoviOdds counts the month in UTC).
create or replace view public.horse_moviodds_days with (security_invoker = true) as
  select (taken_at at time zone 'utc')::date as utc_day, sum(requests)::int as requests
  from public.horse_snapshots group by 1;

-- Results per runner. Betfair's columns come the same day (the Edge Function); positions and SPs the next
-- morning from Sporting Life, and Betfair's daily price files (horses/results.py).
create table if not exists public.horse_results (
  race_id          text not null references public.horse_races (race_id) on delete cascade,
  selection_id     text not null,
  horse            text,
  nonrunner        boolean,
  bsp              numeric,                 -- Betfair SP, win
  bf_won           boolean,
  place_bsp        numeric,                 -- Betfair SP, place market
  bf_placed        boolean,
  bf_settled_at    timestamptz,
  pos              int,                     -- finishing position (Sporting Life); empty if it didn't finish
  pos_text         text,                    -- e.g. 'PU', 'F', 'UR', 'NR' when there's no position
  sp_frac          text,                    -- bookmakers' SP
  sp               numeric,
  fav              boolean,
  comment          text,
  morningwap       numeric,                 -- Betfair daily file: average price matched before 11am
  bf_file_bsp      numeric,                 -- Betfair daily file's BSP (win and place)
  bf_file_place_bsp numeric,
  sl_at            timestamptz,
  file_at          timestamptz,
  primary key (race_id, selection_id)
);

-- Small settings the function keeps (when the race list was last saved).
create table if not exists public.horse_state (
  key              text primary key,
  value            text,
  updated_at       timestamptz not null default now()
);

-- Security: as the greyhound tables. Server keys write; your login reads the tables a page will show.
do $$
declare t text;
begin
  foreach t in array array['horse_races', 'horse_runners', 'horse_prices', 'horse_snapshots', 'horse_results', 'horse_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['horse_races', 'horse_runners', 'horse_prices', 'horse_snapshots', 'horse_results'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "signed in owner reads" on public.%I', t);
    execute format('create policy "signed in owner reads" on public.%I for select to authenticated using (public.my_user_id() is not null)', t);
  end loop;
end $$;
grant usage, select on sequence public.horse_snapshots_id_seq to service_role;
revoke all on public.horse_moviodds_days from public, anon, authenticated;
grant select on public.horse_moviodds_days to service_role;

-- Private file storage for the morning job's raw files (Sporting Life race JSON, Betfair's daily price files),
-- kept for the model's daily data refresh (Phase 2). Only the server key can use it.
insert into storage.buckets (id, name, public)
values ('horses', 'horses', false)
on conflict (id) do nothing;
