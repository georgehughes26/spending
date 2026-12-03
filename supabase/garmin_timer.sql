-- Starts the Garmin sync every 30 minutes, 5am to midnight UTC, by asking
-- GitHub to run it. GitHub's own timer skips most runs.
--
-- First add a secret called github_sync_token in Supabase, Integrations, Vault:
-- a GitHub fine-grained token for this repo only, with Actions read and write.
-- Then run this in the SQL Editor. Safe to run again: it replaces the timer.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- With no token saved there are no rows, so nothing is sent.
select cron.schedule('garmin-sync', '7,37 5-23 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/georgehughes26/spending/actions/workflows/garmin-sync.yml/dispatches',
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
do $$ begin execute (select command from cron.job where jobname = 'garmin-sync'); end $$;

select case
  when exists (select 1 from vault.decrypted_secrets where name = 'github_sync_token') then 'Timer is on. A run should show in GitHub, Actions within a minute.'
  else 'No token found. Add github_sync_token in Vault, then run this again.'
end as "Result";
