-- Lets Claude read your Health numbers, and nothing else, through a private
-- link (api/mcp). Run in the Supabase SQL Editor. It shows the link once.
-- Running it again makes a new link and stops the old one.
-- To switch it off: delete from health_read_tokens;
begin;

-- Only a scrambled copy of the link's code is kept, and no login can read it.
create table if not exists public.health_read_tokens (
  user_id uuid primary key references public.users(id) on delete cascade,
  token_hash text not null
);
alter table public.health_read_tokens enable row level security;
revoke all on public.health_read_tokens from public, anon, authenticated;
grant all on public.health_read_tokens to service_role;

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
      from public.health_lifts l where l.user_id = uid and l.date > today - 180),
    'workouts', (select coalesce(jsonb_agg(jsonb_build_object('date', w.date, 'type', w.type, 'name', w.name, 'duration_s', w.duration_s, 'avg_hr', w.avg_hr, 'calories', w.calories) order by w.date), '[]')
      from public.health_workouts w where w.user_id = uid and w.date > today - 7)
  );
end $$;

revoke all on function public.health_read(text) from public;
grant execute on function public.health_read(text) to anon, authenticated, service_role;

commit;

notify pgrst, 'reload schema';

with new as (select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as code),
saved as (
  insert into public.health_read_tokens (user_id, token_hash)
  select u.id, encode(sha256(convert_to(new.code, 'UTF8')), 'hex') from new, public.users u where u.name = 'George'
  on conflict (user_id) do update set token_hash = excluded.token_hash
  returning user_id
)
select 'https://spending-topaz.vercel.app/api/mcp/' || new.code as "Your private link" from new, saved;
