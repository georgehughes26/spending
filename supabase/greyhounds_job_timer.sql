-- Starts the Greyhounds job (.github/workflows/greyhounds.yml) every 15 minutes,
-- 6am to 10:45pm UTC, by asking GitHub to run it. Each run makes any new
-- picks, settles finished races and updates the Greyhounds page.
--
-- Needs:
--   * the github_sync_token Vault secret the Garmin sync already uses
--     (it can start any workflow in this repo), and
--   * greyhounds.yml pushed to GitHub, and greyhounds.db uploaded to Storage.
-- Then run this in the SQL Editor. Safe to run again: it replaces the timer.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- On the quarter hour (0, 15, 30 and 45 past), like the bet365 price checks. The Betfair timer runs every 5 minutes (1, 6, 11 ... past), so each run has results from a few minutes before.
select cron.schedule('greyhounds-job', '0,15,30,45 6-22 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/greyhounds.yml/dispatches',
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
do $$ begin execute (select command from cron.job where jobname = 'greyhounds-job'); end $$;

select case
  when exists (select 1 from vault.decrypted_secrets where name = 'github_sync_token')
    then 'Timer is on. A "Greyhounds" run should show in GitHub, Actions within a minute.'
  else 'No token found. The Garmin sync''s github_sync_token should be in Vault: add it, then run this again.'
end as "Result";
