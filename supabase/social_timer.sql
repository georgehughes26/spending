-- Starts the Social sync every hour (at 23 minutes past), by asking GitHub to
-- run it. It uses the same github_sync_token from Supabase, Integrations, Vault
-- as the Garmin timer (supabase/garmin_timer.sql).
-- Run this in the SQL Editor after migration_social.sql. Safe to run again: it replaces the timer.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- With no token saved there are no rows, so nothing is sent.
select cron.schedule('social-sync', '23 * * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/social-sync.yml/dispatches',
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

-- Runs it once now, so you can see it work.
do $$ begin execute (select command from cron.job where jobname = 'social-sync'); end $$;

select case
  when exists (select 1 from vault.decrypted_secrets where name = 'github_sync_token') then 'Timer is on. A run should show in GitHub, Actions within a minute.'
  else 'No token found. Add github_sync_token in Vault, then run this again.'
end as "Result";
