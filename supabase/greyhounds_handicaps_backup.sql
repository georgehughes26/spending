-- Greyhounds, a backup (reads only): every row the page holds for handicap races (graded HC or HP), before the
-- change that leaves them out goes live and the job removes them. Run it in the SQL Editor before pushing that
-- change. It returns one JSON value: save it as greyhounds/backup/handicaps_from_2026-12-10.json.
--   gh_bets      the bets in handicap races (6 from 11 to 13 Dec, plus any since)
--   gh_races     their rows on the All races tab (every pick in a handicap race)
--   gh_telegram  the channel's records of posts about them (bet: / result: / fix:, and bets lists they were in)
-- GBGB's flag isn't on the page's rows, but on our races the grade and the flag agreed every time (566 races
-- checked, Oct to 13 Dec 2026), so the grade finds the same races the job leaves out.
with hb as (
  select * from public.gh_bets where upper(trim(coalesce(grade, ''))) in ('HC', 'HP')
), hr as (
  select * from public.gh_races where upper(trim(coalesce(grade, ''))) in ('HC', 'HP')
), ids as (
  select race_id from hb union select race_id from hr
), ht as (
  select t.* from public.gh_telegram t
  where exists (select 1 from ids
                where t.key in ('bet:' || ids.race_id, 'result:' || ids.race_id)
                   or t.key like 'fix:' || ids.race_id || ':%'
                   or t.race_ids ? ids.race_id)
)
select jsonb_build_object(
  'about', 'Handicap races (HC/HP) taken out of the Greyhounds page on 15 Dec 2026: the rows as they were.',
  'made_at', now(),
  'counts', jsonb_build_object('gh_bets', (select count(*) from hb), 'gh_races', (select count(*) from hr),
                               'gh_telegram', (select count(*) from ht)),
  'gh_bets', coalesce((select jsonb_agg(to_jsonb(hb) order by hb.race_dt) from hb), '[]'::jsonb),
  'gh_races', coalesce((select jsonb_agg(to_jsonb(hr) order by hr.race_dt) from hr), '[]'::jsonb),
  'gh_telegram', coalesce((select jsonb_agg(to_jsonb(ht) order by ht.posted_at) from ht), '[]'::jsonb)
) as backup;
