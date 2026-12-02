-- Run this once in the Supabase SQL Editor, after migration_health.sql.
-- Lets the iPhone Shortcut send each MyFitnessPal entry as it is, and adds
-- them up here instead of on the phone. One entry per line:
--   metric|date|value|unit|source
--   kcal|2026-12-02|412.5|kcal|MyFitnessPal

alter table health_sync add column if not exists mfp_error text;
alter table health_sync add column if not exists mfp_last text; -- last thing sent, to help fix problems

create or replace function health_ingest(person text, lines text)
returns int language plpgsql set search_path = public as $$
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
  select id into uid from users where lower(name) = lower(trim(person));
  if uid is null then raise exception 'No account called %', person; end if;

  foreach ln in array regexp_split_to_array(coalesce(lines, ''), E'[\r\n]+') loop
    p := string_to_array(ln, '|');
    metric := lower(trim(p[1]));
    if metric is null or metric not in ('kcal', 'protein', 'weight') then continue; end if;
    begin
      d := substring(p[2] from '\d{4}-\d{2}-\d{2}')::date;
      v := substring(replace(p[3], ',', '') from '\d+\.?\d*')::numeric;
    exception when others then continue;
    end;
    if d is null or v is null or v <= 0 or d > today + 1 then continue; end if;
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

  if trim(coalesce(lines, '')) <> '' then
    insert into health_sync (user_id, mfp_ok_at, mfp_error, mfp_last)
    values (uid, case when saved > 0 then now() end,
      case when saved = 0 then 'The iPhone Shortcut ran, but the app couldn''t use what it sent.' end, left(lines, 600))
    on conflict (user_id) do update set
      mfp_ok_at = coalesce(excluded.mfp_ok_at, health_sync.mfp_ok_at),
      mfp_error = excluded.mfp_error,
      mfp_last = excluded.mfp_last;
  end if;
  return saved;
end $$;

notify pgrst, 'reload schema';
