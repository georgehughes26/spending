-- Run this in the Supabase SQL Editor BEFORE pushing the code that uses it.
-- Gym sessions from the watch now wait for you to check and approve them,
-- and only approved ones count. Safe to run again.
begin;

-- When you approved each session. Empty means it's waiting. Sessions already
-- in count as approved, except gym sessions from the last 3 days, so the one
-- you've just done can be checked. This only happens the first time.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'health_workouts' and column_name = 'approved_at') then
    alter table public.health_workouts add column approved_at timestamptz;
    update public.health_workouts set approved_at = now()
    where type is distinct from 'strength_training' or date < (now() at time zone 'Europe/London')::date - 2;
  end if;
end $$;

-- Saves a checked session in one go: its lifts as you left them, then marks
-- it approved, so the Garmin sync leaves it alone from now on. An empty list
-- means "don't count this session". Runs as you, so it only reaches your rows.
create or replace function public.health_save_session(p_activity bigint, p_lifts jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := public.my_user_id();
  day date;
begin
  select w.date into day from public.health_workouts w where w.activity_id = p_activity and w.user_id = uid;
  if day is null then raise exception 'That session isn''t in your workouts'; end if;
  if jsonb_typeof(p_lifts) is distinct from 'array' then raise exception 'Nothing to save'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_lifts) x
    where not exists (select 1 from public.health_exercises e where e.user_id = uid and e.id::text = x->>'exercise_id')
  ) then raise exception 'One of those exercises isn''t yours'; end if;

  delete from public.health_lifts where activity_id = p_activity and user_id = uid;
  insert into public.health_lifts (user_id, date, exercise_id, activity_id, garmin_key, sets)
  select uid, day, (x->>'exercise_id')::uuid, p_activity, nullif(x->>'garmin_key', ''), coalesce(x->'sets', '[]'::jsonb)
  from jsonb_array_elements(p_lifts) x;
  update public.health_workouts set approved_at = coalesce(approved_at, now())
  where activity_id = p_activity and user_id = uid;
end $$;

revoke all on function public.health_save_session(bigint, jsonb) from public, anon;
grant execute on function public.health_save_session(bigint, jsonb) to authenticated;

-- The same as in migration_health_connector.sql, but sessions still waiting
-- are left out of the lifts, and listed so the check-in can mention them.
create or replace function public.health_read(token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid;
  today date := (now() at time zone 'Europe/London')::date;
begin
  select user_id into uid from public.health_read_tokens
  where token_hash = encode(sha256(convert_to(coalesce(token, ''), 'UTF8')), 'hex');
  if uid is null then raise exception 'Not allowed'; end if;

  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'user_id' from public.health_settings s where s.user_id = uid),
    'sync', (select jsonb_build_object('garmin_ok_at', garmin_ok_at, 'garmin_error', garmin_error, 'mfp_ok_at', mfp_ok_at, 'mfp_error', mfp_error)
      from public.health_sync where user_id = uid),
    'days', (select coalesce(jsonb_agg(to_jsonb(d) - 'user_id' order by d.date), '[]') from public.health_days d where d.user_id = uid and d.date > today - 400),
    'exercises', (select coalesce(jsonb_agg(to_jsonb(e) - 'user_id' order by e.sort_order), '[]') from public.health_exercises e where e.user_id = uid),
    'lifts', (select coalesce(jsonb_agg(jsonb_build_object('date', l.date, 'exercise_id', l.exercise_id, 'garmin_key', l.garmin_key, 'sets', l.sets) order by l.date), '[]')
      from public.health_lifts l where l.user_id = uid and l.date > today - 180
        and not exists (select 1 from public.health_workouts w
                        where w.activity_id = l.activity_id and w.type = 'strength_training' and w.approved_at is null)),
    'workouts', (select coalesce(jsonb_agg(jsonb_build_object('date', w.date, 'type', w.type, 'name', w.name, 'duration_s', w.duration_s, 'avg_hr', w.avg_hr, 'calories', w.calories) order by w.date), '[]')
      from public.health_workouts w where w.user_id = uid and w.date > today - 7),
    'to_approve', (select coalesce(jsonb_agg(jsonb_build_object('date', w.date, 'name', w.name) order by w.date), '[]')
      from public.health_workouts w where w.user_id = uid and w.type = 'strength_training' and w.approved_at is null
        and exists (select 1 from public.health_lifts l where l.activity_id = w.activity_id))
  );
end $$;

revoke all on function public.health_read(text) from public;
grant execute on function public.health_read(text) to anon, authenticated, service_role;

commit;

notify pgrst, 'reload schema';

select count(*) as "Gym sessions waiting for you"
from public.health_workouts w
where w.approved_at is null and w.type = 'strength_training'
  and exists (select 1 from public.health_lifts l where l.activity_id = w.activity_id);
