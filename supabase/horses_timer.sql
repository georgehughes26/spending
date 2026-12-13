-- Horses price log: the one-off check, then the timer. Run in the SQL Editor after migration_horses.sql and
-- deploying the function:
--   npx supabase functions deploy horses --project-ref zvundupkryxvjwjghirn --no-verify-jwt --use-api
-- It uses the greyhound function's secrets (Betfair, MoviOdds, GH_CRON_SECRET) and Vault's
-- greyhounds_cron_secret, so there is nothing new to add.

-- ---- Step 1: the check. One look at bet365's horse board (2 MoviOdds requests), nothing saved but Betfair's race
-- list. Run this statement, wait 20 seconds, then run step 2.
select net.http_post(
  url := 'https://zvundupkryxvjwjghirn.supabase.co/functions/v1/horses',
  body := '{"check": true}'::jsonb,
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-region', 'eu-west-2',
    'x-cron-secret', regexp_replace(decrypted_secret, '\s', '', 'g')
  ),
  timeout_milliseconds := 60000
) as request_id
from vault.decrypted_secrets where name = 'greyhounds_cron_secret';

-- ---- Step 2: the check's answer (counts only). Put step 1's request_id in place of 0: the greyhound timers'
-- answers land in the same table, so the latest one may not be this. No row yet: wait a few seconds, run again.
select id, status_code, jsonb_pretty(content::jsonb) as answer
from net._http_response where id = 0;

-- ---- Step 3: the timer. Every minute, 6am to 9:59pm UTC (7am to 10:59pm in summer time), from Supabase's
-- London region. Most runs ask nobody anything: MoviOdds only when a snapshot is due (about 30 to 50 a day),
-- Betfair's race list every 30 minutes and its results every 5. Safe to run again: it replaces the timer.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('horses', '* 6-21 * * *', $job$
  select net.http_post(
    url := 'https://zvundupkryxvjwjghirn.supabase.co/functions/v1/horses',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-region', 'eu-west-2',
      'x-cron-secret', regexp_replace(decrypted_secret, '\s', '', 'g')
    ),
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets where name = 'greyhounds_cron_secret'
$job$);

-- To stop it: select cron.unschedule('horses');
-- To see what it's logged: select * from horse_snapshots order by id desc limit 20;
