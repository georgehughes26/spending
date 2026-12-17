-- Greyhounds, 18 Dec 2026: two more columns on gh_days for the All races tab, added at the end so the view can be
-- replaced in place (its read grants stay):
--   units_void     the picks that didn't run (void, the stake back)
--   units_no_b365  settled picks left out of the units because bet365 never priced them (no SP fallback any more)
-- Run this whole file once in the SQL Editor. Safe to run again. supabase/migration_greyhounds.sql has the same view.

create or replace view public.gh_days with (security_invoker = true) as
select kind, test, day,
  count(*)::int                                              as races,
  count(*) filter (where status = 'skipped')::int            as skipped,
  count(*) filter (where status = 'not counted')::int        as not_counted,
  count(*) filter (where status = 'pending')::int            as pending,
  count(model_won)::int                                      as model_n,
  coalesce(sum(model_won), 0)::int                           as model_wins,
  coalesce(sum(model_pl), 0)                                 as model_pl,
  -- winners still waiting for their SP (a same-day Betfair result): counted £0 in model_pl until it comes
  count(*) filter (where model_won = 1 and coalesce(winner_sp, '') = '')::int as model_sp_due,
  count(fav_won) filter (where model_won is not null)::int   as fav_n,
  coalesce(sum(fav_won) filter (where model_won is not null), 0)::int as fav_wins,
  coalesce(sum(fav_pl) filter (where model_won is not null), 0)       as fav_pl,
  count(rp_won) filter (where model_won is not null)::int    as rp_n,
  coalesce(sum(rp_won) filter (where model_won is not null), 0)::int  as rp_wins,
  coalesce(sum(rp_pl) filter (where model_won is not null), 0)        as rp_pl,
  -- the model by its win chance: under 25%, 25 to 34%, 35% or more
  count(model_won) filter (where win_chance < 25)::int                as low_n,
  coalesce(sum(model_won) filter (where win_chance < 25), 0)::int     as low_wins,
  coalesce(sum(model_pl) filter (where win_chance < 25), 0)           as low_pl,
  count(model_won) filter (where win_chance >= 25 and win_chance < 35)::int as mid_n,
  coalesce(sum(model_won) filter (where win_chance >= 25 and win_chance < 35), 0)::int as mid_wins,
  coalesce(sum(model_pl) filter (where win_chance >= 25 and win_chance < 35), 0) as mid_pl,
  count(model_won) filter (where win_chance >= 35)::int               as high_n,
  coalesce(sum(model_won) filter (where win_chance >= 35), 0)::int    as high_wins,
  coalesce(sum(model_pl) filter (where win_chance >= 35), 0)          as high_pl,
  count(fav_won) filter (where model_won is not null and win_chance >= 35)::int as high_fav_n,
  coalesce(sum(fav_won) filter (where model_won is not null and win_chance >= 35), 0)::int as high_fav_wins,
  coalesce(sum(fav_pl) filter (where model_won is not null and win_chance >= 35), 0) as high_fav_pl,
  -- opening price against SP, on the races where the model's dog had an opening price
  count(model_pl_open)::int                                  as open_n,
  coalesce(sum(model_won) filter (where model_pl_open is not null), 0)::int as open_wins,
  coalesce(sum(model_pl_open), 0)                            as open_pl,
  coalesce(sum(model_pl) filter (where model_pl_open is not null), 0) as open_sp_pl,
  count(*) filter (where price_move = 'shortened')::int      as shortened,
  count(*) filter (where price_move = 'drifted')::int        as drifted,
  count(*) filter (where price_move = 'steady')::int         as steady,
  -- bookmaker SP against Betfair SP (5% commission off winnings), like for like: races with an
  -- official result (so a real bookmaker SP) and a Betfair SP for the dog
  count(model_pl_bsp) filter (where result_source = 'official')::int as model_bsp_n,
  coalesce(sum(model_won) filter (where model_pl_bsp is not null and result_source = 'official'), 0)::int as model_bsp_wins,
  coalesce(sum(model_pl_bsp) filter (where result_source = 'official'), 0) as model_bsp_pl,
  coalesce(sum(model_pl) filter (where model_pl_bsp is not null and result_source = 'official'), 0) as model_bsp_sp_pl,
  count(fav_pl_bsp) filter (where model_won is not null and result_source = 'official')::int as fav_bsp_n,
  coalesce(sum(fav_won) filter (where fav_pl_bsp is not null and model_won is not null and result_source = 'official'), 0)::int as fav_bsp_wins,
  coalesce(sum(fav_pl_bsp) filter (where model_won is not null and result_source = 'official'), 0) as fav_bsp_pl,
  coalesce(sum(fav_pl) filter (where fav_pl_bsp is not null and model_won is not null and result_source = 'official'), 0) as fav_bsp_sp_pl,
  -- every pick at 1 unit, as the bets are paid (model_units): the All races view's totals
  count(model_units)::int                                    as units_n,
  coalesce(sum(model_won) filter (where model_units is not null), 0)::int as units_wins,
  coalesce(sum(model_units), 0)                              as units_pl,
  count(model_units) filter (where model_b365 is not null)::int as units_b365_n,
  -- the picks that didn't run (void, the stake back), and the settled ones left out for having no bet365 price
  count(*) filter (where status = 'void')::int               as units_void,
  count(*) filter (where status = 'settled' and model_won is not null and model_b365 is null)::int as units_no_b365
from public.gh_races
group by kind, test, day;

notify pgrst, 'reload schema';
