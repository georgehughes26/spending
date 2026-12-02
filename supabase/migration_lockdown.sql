-- Locks the database to one real login. Run in the Supabase SQL Editor after
-- making your login (Authentication > Users > Add user). Safe to run again.
-- If anything goes wrong it stops and changes nothing.
--
-- Before this, anyone with the website's public key could read and change
-- everything. After it, that key alone can do one thing: send MyFitnessPal
-- numbers, and only with the secret code inside the iPhone Shortcut.
--
-- NEW TABLES: the public key and your login get no access by default now, so
-- each new table needs its own grant and "own rows" policy, like the loop below.

begin;

-- 1. Link the login to the account. auth_id is the only way in from now on.
alter table public.users add column if not exists auth_id uuid unique references auth.users(id) on delete set null;

do $$
declare
  logins int;
  accounts int;
begin
  if exists (select 1 from public.users where auth_id is not null) then return; end if;
  select count(*) into logins from auth.users;
  select count(*) into accounts from public.users;
  if logins <> 1 then
    raise exception 'Nothing was changed. There should be exactly 1 login under Authentication > Users, but there are %.', logins;
  end if;
  if accounts <> 1 then
    raise exception 'Nothing was changed. Expected 1 account in the users table, but there are %.', accounts;
  end if;
  update public.users set auth_id = (select id from auth.users);
end $$;

create or replace function public.my_user_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.users where auth_id = (select auth.uid())
$$;

-- 2. Remove every existing rule and permission, including any made by hand.
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- The Garmin sync's secret key keeps working.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- 3. Your login can reach its own rows, in the tables the app uses. Tables from
-- removed features (running, strength, habits) aren't listed, so nothing but the
-- secret key can reach them.
grant execute on function public.my_user_id() to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'fixed_costs', 'weekly_spending', 'monthly_entries', 'savings_pots', 'spending_categories',
    'resale_items', 'resale_general_costs', 'resale_mileage', 'resale_hours', 'bets',
    'health_settings', 'health_days', 'health_workouts', 'health_exercises', 'health_lifts', 'health_sync'
  ] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select public.my_user_id())) with check (user_id = (select public.my_user_id()))', t);
  end loop;
end $$;

-- Your own account row: read it, and mark setup as done. Nothing else, so the
-- old PIN can't be read and the account can't give itself more access.
grant select (id, name, onboarded, resale_access, running_access), update (onboarded) on public.users to authenticated;
create policy "own account" on public.users for select to authenticated using (id = (select public.my_user_id()));
create policy "finish setup" on public.users for update to authenticated
  using (id = (select public.my_user_id())) with check (id = (select public.my_user_id()));

grant execute on function public.health_add_water(uuid, date, numeric) to authenticated;

-- 4. The iPhone Shortcut. Only a scrambled copy of its code is kept here, and
-- nothing but this function can read it.
create table if not exists public.health_ingest_tokens (
  user_id uuid primary key references public.users(id) on delete cascade,
  token_hash text not null
);
alter table public.health_ingest_tokens enable row level security;
revoke all on public.health_ingest_tokens from public, anon, authenticated;
grant all on public.health_ingest_tokens to service_role;

drop function if exists public.health_ingest(text, text);

create function public.health_ingest(token text, lines text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  ln text;
  p text[];
  metric text;
  d date;
  v numeric;
  unit text;
  today date := (now() at time zone 'Europe/London')::date;
  totals jsonb := '{}';
  k text;
  saved int := 0;
begin
  select user_id into uid from public.health_ingest_tokens
  where token_hash = encode(sha256(convert_to(coalesce(token, ''), 'UTF8')), 'hex');
  if uid is null then raise exception 'Not allowed'; end if;
  if length(coalesce(lines, '')) > 200000 then raise exception 'Too much at once'; end if;

  foreach ln in array regexp_split_to_array(coalesce(lines, ''), E'[\r\n]+') loop
    p := string_to_array(ln, '|');
    metric := lower(trim(p[1]));
    if metric is null or metric not in ('kcal', 'protein', 'weight') then continue; end if;
    begin
      d := substring(p[2] from '\d{4}-\d{2}-\d{2}')::date;
      v := substring(replace(p[3], ',', '') from '\d+\.?\d*')::numeric;
    exception when others then continue;
    end;
    if d is null or v is null or v <= 0 or v > 100000 or d > today + 1 then continue; end if;
    -- Other apps can put food in Apple Health too. Only count MyFitnessPal's.
    if metric <> 'weight' and coalesce(trim(p[5]), '') <> '' and p[5] not ilike '%myfitnesspal%' then continue; end if;
    -- The phone's "last 3 days" starts partway through the oldest day, so that
    -- day's total would be cut short.
    if metric <> 'weight' and d < today - 2 then continue; end if;

    unit := lower(coalesce(trim(p[4]), ''));
    if metric = 'kcal' and unit = 'kj' then v := v / 4.184; end if;
    if metric = 'weight' then
      if unit in ('lb', 'lbs') then v := v * 0.45359237; end if;
      if unit in ('st', 'stone') then v := v * 6.35029318; end if;
      if unit = 'g' then v := v / 1000; end if;
      if v < 30 or v > 300 then continue; end if;
    end if;

    k := metric || '|' || d;
    if metric = 'weight' then totals := totals || jsonb_build_object(k, v);
    else totals := totals || jsonb_build_object(k, coalesce((totals ->> k)::numeric, 0) + v);
    end if;
  end loop;

  for k, v in select key, value::numeric from jsonb_each_text(totals) loop
    metric := split_part(k, '|', 1);
    d := split_part(k, '|', 2)::date;
    insert into public.health_days (user_id, date, kcal, protein_g, weight_kg)
    values (uid, d,
      case when metric = 'kcal' then round(v) end,
      case when metric = 'protein' then round(v) end,
      case when metric = 'weight' then round(v, 1) end)
    on conflict (user_id, date) do update set
      kcal = coalesce(excluded.kcal, public.health_days.kcal),
      protein_g = coalesce(excluded.protein_g, public.health_days.protein_g),
      weight_kg = coalesce(excluded.weight_kg, public.health_days.weight_kg);
    saved := saved + 1;
  end loop;

  if trim(coalesce(lines, '')) <> '' then
    insert into public.health_sync (user_id, mfp_ok_at, mfp_error, mfp_last)
    values (uid, case when saved > 0 then now() end,
      case when saved = 0 then 'The iPhone Shortcut ran, but the app couldn''t use what it sent.' end, left(lines, 600))
    on conflict (user_id) do update set
      mfp_ok_at = coalesce(excluded.mfp_ok_at, public.health_sync.mfp_ok_at),
      mfp_error = excluded.mfp_error,
      mfp_last = excluded.mfp_last;
  end if;
  return saved;
end $$;

revoke all on function public.health_ingest(text, text) from public;
grant execute on function public.health_ingest(text, text) to anon, authenticated, service_role;

-- TOKEN LINE: mfp-shortcut/build.py adds it to the private copy of this file.

commit;

notify pgrst, 'reload schema';
