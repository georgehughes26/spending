-- Run this once in the Supabase SQL Editor.
-- Health tab: weight, food, sleep, workouts, lifts and water.
-- Filled from three places:
--   Garmin   -> garmin-sync/sync.py, run on a schedule by GitHub Actions
--   MFP      -> an iPhone Shortcut calling health_ingest() below
--   The app  -> water, nights out, waist, settings
-- Each one only writes its own columns, so they never overwrite each other.

create table if not exists health_settings (
  user_id uuid primary key references users(id) on delete cascade,
  start_date date not null default '2026-11-08',
  start_weight numeric not null default 97.5,
  goal_weight numeric not null default 90,
  pace_min numeric not null default 0.5,   -- kg a week
  pace_max numeric not null default 1,
  kcal_target numeric not null default 2300,
  protein_target numeric not null default 160,
  water_target_ml numeric not null default 3000,
  time_off_start date default '2026-12-19', -- no pace judgement between these
  time_off_end date default '2027-01-04',
  lifts_from date not null default '2026-12-02' -- ignore watch sets before this
);

create table if not exists health_days (
  user_id uuid not null references users(id) on delete cascade,
  date date not null,
  weight_kg numeric,
  weight_note text,
  kcal numeric,
  kcal_target numeric, -- only set where that day's target differed
  protein_g numeric,
  water_ml numeric not null default 0,
  waist_cm numeric,
  night_out boolean not null default false, -- on the morning after
  sleep_score numeric,
  sleep_hours numeric,
  rhr numeric,
  hrv_ms numeric,
  steps numeric,
  primary key (user_id, date)
);

create table if not exists health_workouts (
  activity_id bigint primary key,
  user_id uuid not null references users(id) on delete cascade,
  date date not null,
  start_time text,
  type text,
  name text,
  duration_s numeric,
  distance_m numeric,
  avg_hr numeric,
  max_hr numeric,
  calories numeric
);

create table if not exists health_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  session text not null default 'Other',
  sort_order int not null default 0,
  target_sets int not null default 3,
  target_reps int not null default 8,
  step_kg numeric,                          -- null = "go up a weight"
  garmin_keys text[] not null default '{}', -- the watch's names for it
  first_kg numeric,                         -- from before the watch logged sets
  first_reps int[],
  prev_kg numeric,
  prev_reps int[],
  unique (user_id, name)
);

create table if not exists health_lifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  date date not null,
  exercise_id uuid references health_exercises(id) on delete cascade,
  activity_id bigint,
  garmin_key text,
  sets jsonb not null default '[]', -- [{ "kg": 70, "reps": 8 }]
  unique (activity_id, garmin_key)
);

create table if not exists health_sync (
  user_id uuid primary key references users(id) on delete cascade,
  garmin_ok_at timestamptz,
  garmin_error text,
  mfp_ok_at timestamptz
);

-- The app's own sign-in is a light PIN check, so these follow the same open
-- rule as the rest of the app.
do $$
declare t text;
begin
  foreach t in array array['health_settings','health_days','health_workouts','health_exercises','health_lifts','health_sync'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "anon full access" on %I', t);
    execute format('create policy "anon full access" on %I for all to anon using (true) with check (true)', t);
  end loop;
end $$;

-- The saved Garmin login is different: it opens the whole Garmin account, so
-- nothing using the app's public key may read it. Only the sync script can.
create table if not exists health_garmin_tokens (
  user_id uuid primary key references users(id) on delete cascade,
  tokens text not null,
  updated_at timestamptz not null default now()
);
alter table health_garmin_tokens enable row level security;
revoke all on health_garmin_tokens from anon, authenticated;

-- Adds (or with a minus number, removes) water. Done in the database so two
-- quick taps both count.
create or replace function health_add_water(p_user uuid, p_date date, p_ml numeric)
returns numeric language sql set search_path = public as $$
  insert into health_days (user_id, date, water_ml)
  values (p_user, p_date, greatest(0, p_ml))
  on conflict (user_id, date)
  do update set water_ml = greatest(0, health_days.water_ml + p_ml)
  returning water_ml;
$$;

-- Called by the iPhone Shortcut. One reading per line: metric|date|value
--   kcal|2026-12-02|2132.4
--   protein|2026-12-02|153
--   weight|2026-12-02|96.7 kg
-- Units and commas are ignored, and a line it can't read is skipped. Returns
-- how many readings were saved, so the Shortcut can show it.
create or replace function health_ingest(person text, lines text)
returns int language plpgsql set search_path = public as $$
declare
  uid uuid;
  ln text;
  metric text;
  d date;
  v numeric;
  saved int := 0;
begin
  select id into uid from users where lower(name) = lower(trim(person));
  if uid is null then raise exception 'No account called %', person; end if;

  foreach ln in array regexp_split_to_array(coalesce(lines, ''), E'[\r\n]+') loop
    metric := lower(trim(split_part(ln, '|', 1)));
    if metric not in ('kcal', 'protein', 'weight') then continue; end if;
    begin
      d := substring(split_part(ln, '|', 2) from '\d{4}-\d{2}-\d{2}')::date;
      v := substring(replace(split_part(ln, '|', 3), ',', '') from '\d+\.?\d*')::numeric;
    exception when others then continue;
    end;
    if d is null or v is null or v <= 0 then continue; end if;
    -- The phone's "last 3 days" starts partway through the oldest day, so that
    -- day's total is cut short. Only today and the 2 days before are whole.
    if d < (now() at time zone 'Europe/London')::date - 2 then continue; end if;
    if metric = 'weight' and (v < 30 or v > 300) then continue; end if;

    insert into health_days (user_id, date, kcal, protein_g, weight_kg)
    values (uid, d,
      case when metric = 'kcal' then round(v) end,
      case when metric = 'protein' then round(v) end,
      case when metric = 'weight' then round(v, 1) end)
    on conflict (user_id, date) do update set
      kcal = coalesce(excluded.kcal, health_days.kcal),
      protein_g = coalesce(excluded.protein_g, health_days.protein_g),
      weight_kg = coalesce(excluded.weight_kg, health_days.weight_kg);
    saved := saved + 1;
  end loop;

  if saved > 0 then
    insert into health_sync (user_id, mfp_ok_at) values (uid, now())
    on conflict (user_id) do update set mfp_ok_at = now();
  end if;
  return saved;
end $$;

grant execute on function health_add_water(uuid, date, numeric) to anon;
grant execute on function health_ingest(text, text) to anon;

notify pgrst, 'reload schema';
