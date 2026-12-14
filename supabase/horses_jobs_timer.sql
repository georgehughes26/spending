-- Horses: the timers that start the horse jobs on GitHub, as the greyhound and Garmin jobs are started. GitHub's
-- own timer skips most runs in this repo, so none of these rely on it. Uses Vault's github_sync_token.
--
-- Push the workflows first (the "today" run needs the new input), then run this whole file in the SQL Editor. Safe
-- to run again: each cron.schedule replaces the timer of that name. pg_cron runs in UTC.
--
--   horses-picks          .github/workflows/horses-picks.yml  09:33 UK (fires at :33 past, 08:00 to 09:59 UTC, and
--                         only sends at 09:33 UK: right in winter and in summer time). 09:30 only from 15 Dec.
--   horses-results        .github/workflows/horses.yml        07:10 and 09:40 UTC: the days before, the model's
--                         history, then settle
--   horses-results-today  .github/workflows/horses.yml        every 30 minutes, 12:10 to 21:40 UTC, while a race of
--                         today's is over and waiting for its result: fetch those, then settle, so each pick settles
--                         within about half an hour of its race. Nothing once every result is in.
--   horses-train          .github/workflows/horses-train.yml  03:20 UTC on the 1st of each month
--   horses-replay         .github/workflows/horses-replay.yml 10:20 and 22:20 UTC: each finished day not yet replayed
--                         (every snapshot scored as the 09:30 picks, ~/horses/REPLAY_SPEC.md), then settle
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('horses-picks', '33 8-9 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/horses-picks.yml/dispatches',
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || regexp_replace(decrypted_secret, '\s', '', 'g')
    ),
    timeout_milliseconds := 10000
  )
  from vault.decrypted_secrets
  where name = 'github_sync_token'
    and to_char(now() at time zone 'Europe/London', 'HH24:MI') between '09:33' and '09:40';
$job$);

select cron.schedule('horses-results', '10,40 7-9 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/horses.yml/dispatches',
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || regexp_replace(decrypted_secret, '\s', '', 'g')
    ),
    timeout_milliseconds := 10000
  )
  from vault.decrypted_secrets
  where name = 'github_sync_token'
    and to_char(now() at time zone 'UTC', 'HH24:MI') in ('07:10', '09:40');
$job$);

-- Only while a race of today's is over (10 minutes after its off, as results.py --today looks) and has no
-- Sporting Life result yet: once every result is in, or on a day with no racing, it starts nothing.
select cron.schedule('horses-results-today', '10,40 12-21 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/horses.yml/dispatches',
    body := '{"ref": "main", "inputs": {"today": "true"}}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || regexp_replace(decrypted_secret, '\s', '', 'g')
    ),
    timeout_milliseconds := 10000
  )
  from vault.decrypted_secrets
  where name = 'github_sync_token'
    and exists (
      select 1 from public.horse_races r
      where r.day = (now() at time zone 'Europe/London')::date
        and r.sl_done_at is null
        and r.off_at <= now() - interval '10 minutes'
    );
$job$);

select cron.schedule('horses-train', '20 3 1 * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/horses-train.yml/dispatches',
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || regexp_replace(decrypted_secret, '\s', '', 'g')
    ),
    timeout_milliseconds := 10000
  )
  from vault.decrypted_secrets where name = 'github_sync_token';
$job$);

select cron.schedule('horses-replay', '20 10,22 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/horses-replay.yml/dispatches',
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || regexp_replace(decrypted_secret, '\s', '', 'g')
    ),
    timeout_milliseconds := 10000
  )
  from vault.decrypted_secrets where name = 'github_sync_token';
$job$);

-- Runs the "today" results once now, so today's finished races settle straight away: a "Horses results" run shows in
-- GitHub, Actions within a minute if a race is waiting for its result, and nothing starts if none is.
do $$ begin execute (select command from cron.job where jobname = 'horses-results-today'); end $$;

-- The horse timers. "runs before" counts each timer's runs up to now: 0 for horses-picks means it had never been set
-- up, which is why the picks didn't start themselves.
select j.jobname, j.schedule, j.active,
  (select count(*) from cron.job_run_details d where d.jobid = j.jobid) as "runs before",
  (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid) as "last run (UTC)"
from cron.job j
where j.jobname like 'horses%'
order by j.jobname;

-- To stop one: select cron.unschedule('horses-results-today');   (or horses-picks, horses-results, horses-train,
-- horses-replay)
-- GitHub's answers to the last few requests (204 is right; kept for 6 hours):
--   select id, created, status_code, left(content, 200) from net._http_response order by id desc limit 10;
