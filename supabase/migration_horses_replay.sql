-- Horses replay (~/horses/REPLAY_SPEC.md): every price snapshot of a day scored as the live 09:30 picks would have
-- been, from that snapshot's prices. Filled by horses/replay.py, settled by horses/settle.py. Paper only, and never
-- in horse_bets. Run once in the SQL Editor after migration_horses_picks.sql. Safe to run again.

-- One row per pick per snapshot. label: the snapshot ('eve', '0801', '0830' ... 'T-10'; T-10 is each race's own).
-- Stakes and P/L in units; stake is per part, so 1 means 1u win + 1u place. Settled as horse_bets is.
create table if not exists public.horse_replay (
  day              date not null,
  label            text not null,
  race_id          text not null references public.horse_races (race_id) on delete cascade,
  selection_id     text not null,
  horse            text not null,
  course           text,
  off_at           timestamptz,
  race_type        text,
  handicap         boolean,
  taken_at         timestamptz,             -- when the snapshot's prices were taken (for T-10, this race's)
  field_at_pick    int,
  places           int,
  ew_frac          numeric,
  bf_price         numeric,                 -- the Betfair price the model used
  b365_price       numeric,                 -- bet365's win price at the snapshot
  b365_frac        text,
  p                numeric,
  ppa              numeric,
  ev               numeric,
  confidence       int,
  stake            int not null,
  model_through    date,
  replayed_at      timestamptz not null default now(),
  settled_at       timestamptz,
  result           text,                    -- won / placed / lost / void
  pos              int,
  pos_text         text,
  field_at_off     int,
  places_at_off    int,
  frac_at_off      numeric,
  sp               numeric,
  bsp              numeric,
  price_bog        numeric,
  pl_bog           numeric,                 -- P/L at the snapshot's bet365 price with BOG
  pl_sp            numeric,                 -- at bookmakers' SP (comparison)
  pl_bsp_win       numeric,                 -- the win part at Betfair SP less 5% (comparison)
  rule4            boolean,
  dead_heat        boolean,
  settle_note      text,
  primary key (day, label, race_id, selection_id)
);
create index if not exists horse_replay_race on public.horse_replay (race_id);

-- One row per snapshot per day: what it scored and what it skipped.
create table if not exists public.horse_replay_runs (
  day              date not null,
  label            text not null,
  taken_at         timestamptz,             -- the snapshot's first price (T-10: the first race's)
  races            int,                     -- our races priced in it
  races_off        int,                     -- of those, already off by the snapshot: no picks
  races_scored     int,
  runners_scored   int,
  picks            int not null default 0,
  skipped          jsonb,                   -- {reason: races}
  replayed_at      timestamptz not null default now(),
  primary key (day, label)
);

-- One row per day: where its inputs came from, and the check that its 09:30 replay made the live 09:30 picks
-- (same horses, prices, stakes and P/L). The page counts only the days that pass.
create table if not exists public.horse_replay_days (
  day              date primary key,
  replayed_at      timestamptz not null default now(),
  inputs           text,                    -- 'saved by the live run' or 'rebuilt from the results'
  model_through    date,
  history_through  date,
  live_label       text,                    -- the snapshot the live 09:30 run used
  snapshots        int,
  picks            int,
  check_passed     boolean,
  check_counts     jsonb,                   -- the counts behind it
  note             text
);

-- Security: as the other horse tables. Server keys write; your login reads.
do $$
declare t text;
begin
  foreach t in array array['horse_replay', 'horse_replay_runs', 'horse_replay_days'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "signed in owner reads" on public.%I', t);
    execute format('create policy "signed in owner reads" on public.%I for select to authenticated using (public.my_user_id() is not null)', t);
  end loop;
end $$;
