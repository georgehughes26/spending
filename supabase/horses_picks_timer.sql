-- Horses picks: the timer that starts .github/workflows/horses-picks.yml a few minutes after the 09:30 and 11:00
-- price snapshots. Run in the SQL Editor after migration_horses_picks.sql, once the seed is uploaded and the
-- "Horses train" workflow has run (horses/README.md). Uses Vault's github_sync_token, as the greyhound job does.
--
-- pg_cron runs in UTC, so it fires at :03 and :33 past each hour from 08:00 to 11:59 UTC and only sends when it's
-- 09:33 or 11:03 in London (a few minutes late is fine): right in winter and in summer time. The workflow waits for
-- the snapshot if it isn't in yet, and a pick time is only ever made once.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('horses-picks', '3,33 8-11 * * *', $job$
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
    and (to_char(now() at time zone 'Europe/London', 'HH24:MI') between '09:33' and '09:40'
      or to_char(now() at time zone 'Europe/London', 'HH24:MI') between '11:03' and '11:10');
$job$);

-- To stop it: select cron.unschedule('horses-picks');
-- To see what it's made: select * from horse_pick_runs order by made_at desc limit 10;
