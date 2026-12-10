-- Starts the greyhounds-betfair Edge Function every 5 minutes (1, 6, 11 ... past), 5am to 11:56pm UTC,
-- from Supabase's London region (Betfair only allows UK and some European locations).
-- Every 5 minutes so Betfair's same-day results come in soon after each race. The run at 1, 16, 31 and
-- 46 past is the one that asks MoviOdds for bet365 prices and same-day results, a minute after MoviOdds
-- updates. It runs to 11:56pm so results can still be looked for an hour after a late last race in winter;
-- in summer that hour is after midnight UK time, when the day's bets are done and MoviOdds isn't asked.
-- It starts at 5am so Betfair's list of the day's races is fresh for the job's first run at 6am, which can pick.
--
-- First, in Supabase:
--   1. Edge Functions > Secrets: add BETFAIR_APP_KEY, BETFAIR_USERNAME, BETFAIR_PASSWORD,
--      GH_CRON_SECRET (any long random text) and MOVIODDS_API_KEY.
--   2. Integrations > Vault: add a secret called greyhounds_cron_secret with the SAME text as GH_CRON_SECRET.
-- Then run this in the SQL Editor. Safe to run again: it replaces the timer.
-- (pg_cron runs on UTC: in British Summer Time the window shifts an hour, which is fine.)
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('greyhounds-betfair', '1-59/5 5-23 * * *', $job$
  select net.http_post(
    url := 'https://zvundupkryxvjwjghirn.supabase.co/functions/v1/greyhounds-betfair',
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

-- Runs it once now, so you can see it work.
do $$ begin execute (select command from cron.job where jobname = 'greyhounds-betfair'); end $$;

select case
  when exists (select 1 from vault.decrypted_secrets where name = 'greyhounds_cron_secret')
    then 'Timer is on. Within a minute, Table Editor > gh_bf_markets should fill with today''s races.'
  else 'No secret found. Add greyhounds_cron_secret in Vault, then run this again.'
end as "Result";
