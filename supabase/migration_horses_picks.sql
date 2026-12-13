-- Horses: the model's picks and their paper results (Phase 2 of ~/horses/HORSES_SPEC.md). Paper only.
-- Filled by horses/picks.py (09:30 and 11:00) and horses/settle.py (each morning). Run once in the SQL Editor
-- after migration_horses.sql. Safe to run again.

-- One row per pick: a horse the model backs each-way at one pick time. The same horse at 09:30 and 11:00 is two
-- paper bets. Stakes and P/L are in units; stake is per part, so 1 means 1u win + 1u place.
create table if not exists public.horse_bets (
  day              date not null,
  pick_time        text not null,          -- '0930' or '1100'
  race_id          text not null references public.horse_races (race_id) on delete cascade,
  selection_id     text not null,
  horse            text not null,
  course           text,
  off_at           timestamptz,
  race_type        text,                    -- CHASE / HURDLE / NHF / HUNT (Sporting Life's race name)
  handicap         boolean,
  field_at_pick    int,                     -- runners at the pick time
  places           int,                     -- bet365's standard each-way terms at the pick time
  ew_frac          numeric,                 -- 0.2 or 0.25
  b365_ew_raw      text,                    -- bet365's own terms as shown, if different (logged, not used)
  bf_price         numeric,                 -- the Betfair price the model used (last traded, or mid of back/lay)
  bf_back          numeric,
  bf_lay           numeric,
  bf_ltp           numeric,
  b365_price       numeric,                 -- bet365's win price taken (decimal)
  b365_frac        text,
  b365_source      text,                    -- MoviOdds' price source
  price_label      text,                    -- the snapshot used: the pick time, or the half hour before if it failed
  price_taken_at   timestamptz,
  p                numeric,                 -- model win chance
  ppa              numeric,                 -- model place chance
  ev               numeric,                 -- value of 1u win + 1u place at b365_price, in units
  stake            int not null,            -- units each way: 2 if ev > 0.2, else 1
  confidence       int,                     -- out of 10, a point per 0.05 of ev
  model_through    date,                    -- the models' last day of training
  created_at       timestamptz not null default now(),
  -- settlement (horses/settle.py): bet365 with Best Odds Guaranteed, terms for the field at the off
  settled_at       timestamptz,
  result           text,                    -- won / placed / lost / void
  pos              int,
  pos_text         text,
  field_at_off     int,
  places_at_off    int,
  frac_at_off      numeric,
  sp               numeric,                 -- bookmakers' SP (decimal)
  bsp              numeric,                 -- Betfair SP
  price_bog        numeric,                 -- the better of b365_price and SP
  pl_bog           numeric,                 -- P/L in units at bet365 + BOG
  pl_sp            numeric,                 -- the same bet at bookmakers' SP (comparison)
  pl_bsp_win       numeric,                 -- the win part alone at Betfair SP less 5% (comparison)
  rule4            boolean,                 -- a runner came out after the pick (deduction ignored)
  dead_heat        boolean,
  settle_note      text,
  primary key (day, pick_time, race_id, selection_id)
);
create index if not exists horse_bets_race on public.horse_bets (race_id);

-- Every runner the model scored at each pick time, picked or not: for checking the model and the page later.
create table if not exists public.horse_scores (
  day              date not null,
  pick_time        text not null,
  race_id          text not null references public.horse_races (race_id) on delete cascade,
  selection_id     text not null,
  horse            text,
  sl_horse_id      bigint,                  -- Sporting Life's horse id
  bf_price         numeric,
  b365_win         numeric,
  p                numeric,
  pp_model         numeric,
  pplace_c         numeric,
  ppa              numeric,
  field            int,
  places           int,
  ew_frac          numeric,
  ev               numeric,
  pick             boolean not null default false,
  primary key (day, pick_time, race_id, selection_id)
);

-- One row per pick time: what the run saw, so a day with no picks reads differently from a run that didn't happen.
create table if not exists public.horse_pick_runs (
  day              date not null,
  pick_time        text not null,
  made_at          timestamptz not null,
  price_label      text,
  price_taken_at   timestamptz,
  model_through    date,
  races            int,                     -- our races with prices at the snapshot
  races_carded     int,                     -- of those, with a Sporting Life card
  races_scored     int,                     -- every runner priced, so scored
  going_found      int,                     -- cards with the going from Sporting Life's racecards page
  picks            int not null default 0,
  skipped          jsonb,                   -- {reason: races}
  note             text,
  primary key (day, pick_time)
);

-- Security: as the other horse tables. Server keys write; your login reads.
do $$
declare t text;
begin
  foreach t in array array['horse_bets', 'horse_scores', 'horse_pick_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "signed in owner reads" on public.%I', t);
    execute format('create policy "signed in owner reads" on public.%I for select to authenticated using (public.my_user_id() is not null)', t);
  end loop;
end $$;
