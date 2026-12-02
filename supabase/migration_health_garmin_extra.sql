-- Run this in the Supabase SQL Editor, after migration_health.sql and before
-- pushing the code that uses it. Adds more of Garmin's daily numbers. Safe to
-- run again: it only adds what's missing.

alter table health_days
  add column if not exists step_goal numeric,
  add column if not exists sleep_deep_min numeric,
  add column if not exists sleep_rem_min numeric,
  add column if not exists sleep_light_min numeric,
  add column if not exists sleep_awake_min numeric,
  add column if not exists battery_wake numeric,  -- Body Battery on waking
  add column if not exists battery_high numeric,
  add column if not exists battery_low numeric,
  add column if not exists stress numeric,        -- all-day average
  add column if not exists kcal_burned numeric,   -- total, including at rest
  add column if not exists kcal_active numeric,
  add column if not exists moderate_min numeric,
  add column if not exists vigorous_min numeric,
  add column if not exists garmin_v int;          -- which version of the sync filled this day in
