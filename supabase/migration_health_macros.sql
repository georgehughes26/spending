-- Run this in the Supabase SQL Editor, after the lockdown and before using the
-- new Send MFP shortcut. Saves MyFitnessPal's carbs and fat for each day, for
-- Claude's check-ins. The app doesn't show them. Safe to run again.
begin;

alter table public.health_days
  add column if not exists carbs_g numeric,
  add column if not exists fat_g numeric;

-- The same as in migration_lockdown.sql, plus carbs and fat.
create or replace function public.health_ingest(token text, lines text)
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
    if metric is null or metric not in ('kcal', 'protein', 'carbs', 'fat', 'weight') then continue; end if;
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
    insert into public.health_days (user_id, date, kcal, protein_g, carbs_g, fat_g, weight_kg)
    values (uid, d,
      case when metric = 'kcal' then round(v) end,
      case when metric = 'protein' then round(v) end,
      case when metric = 'carbs' then round(v) end,
      case when metric = 'fat' then round(v) end,
      case when metric = 'weight' then round(v, 1) end)
    on conflict (user_id, date) do update set
      kcal = coalesce(excluded.kcal, public.health_days.kcal),
      protein_g = coalesce(excluded.protein_g, public.health_days.protein_g),
      carbs_g = coalesce(excluded.carbs_g, public.health_days.carbs_g),
      fat_g = coalesce(excluded.fat_g, public.health_days.fat_g),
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

commit;

notify pgrst, 'reload schema';
