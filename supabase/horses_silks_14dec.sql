-- Horses, one-off: the silks of 14 Dec's runners (Plumpton), the day before the jobs saved silks. From Sporting
-- Life's race pages: (off time, cloth number, silk_filename). Run once in the SQL Editor after
-- migration_horses_silks.sql. Safe to run again: it only fills silks still empty. The 15:30 wasn't in our list (see
-- the jumpsType fix), so its runners match nothing.
with v(t, cloth, silk) as (values
  ('12:30', 1, '20261214plu123001.png'),
  ('12:30', 2, '20261214plu123002.png'),
  ('12:30', 3, '20261214plu123003.png'),
  ('12:30', 4, '20261214plu123004.png'),
  ('12:30', 5, '20261214plu123005.png'),
  ('12:30', 6, '20261214plu123006.png'),
  ('12:30', 7, '20261214plu123007.png'),
  ('12:30', 8, '20261214plu123008.png'),
  ('12:30', 9, '20261214plu123009.png'),
  ('12:30', 10, '20261214plu123010.png'),
  ('13:00', 1, '20261214plu130001.png'),
  ('13:00', 2, '20261214plu130002.png'),
  ('13:00', 3, '20261214plu130003.png'),
  ('13:00', 4, '20261214plu130004.png'),
  ('13:00', 5, '20261214plu130005.png'),
  ('13:00', 6, '20261214plu130006.png'),
  ('13:30', 1, '20261214plu133001.png'),
  ('13:30', 2, '20261214plu133002.png'),
  ('13:30', 3, '20261214plu133003.png'),
  ('13:30', 4, '20261214plu133004.png'),
  ('13:30', 5, '20261214plu133005.png'),
  ('13:30', 6, '20261214plu133006.png'),
  ('13:30', 7, '20261214plu133007.png'),
  ('13:30', 8, '20261214plu133008.png'),
  ('14:00', 1, '20261214plu140001.png'),
  ('14:00', 2, '20261214plu140002.png'),
  ('14:00', 3, '20261214plu140003.png'),
  ('14:00', 4, '20261214plu140004.png'),
  ('14:00', 5, '20261214plu140005.png'),
  ('14:00', 6, '20261214plu140006.png'),
  ('14:00', 7, '20261214plu140007.png'),
  ('14:00', 8, '20261214plu140008.png'),
  ('14:30', 1, '20261214plu143001.png'),
  ('14:30', 2, '20261214plu143002.png'),
  ('14:30', 3, '20261214plu143003.png'),
  ('14:30', 4, '20261214plu143004.png'),
  ('14:30', 5, '20261214plu143005.png'),
  ('14:30', 6, '20261214plu143006.png'),
  ('15:00', 1, '20261214plu150001.png'),
  ('15:00', 2, '20261214plu150002.png'),
  ('15:00', 3, '20261214plu150003.png'),
  ('15:00', 4, '20261214plu150004.png'),
  ('15:30', 1, '20261214plu153001.png'),
  ('15:30', 2, '20261214plu153002.png'),
  ('15:30', 3, '20261214plu153003.png'),
  ('15:30', 4, '20261214plu153004.png'),
  ('15:30', 5, '20261214plu153005.png'),
  ('15:30', 6, '20261214plu153006.png'),
  ('15:30', 7, '20261214plu153007.png'),
  ('15:30', 8, '20261214plu153008.png'),
  ('15:30', 9, '20261214plu153009.png'),
  ('15:30', 10, '20261214plu153010.png'),
  ('15:30', 11, '20261214plu153011.png')
)
update public.horse_runners u
set silk = v.silk
from public.horse_races r, v
where u.race_id = r.race_id
  and r.day = '2026-12-14'
  and r.course ilike 'plumpton%'
  and to_char(r.off_at at time zone 'Europe/London', 'HH24:MI') = v.t
  and u.cloth = v.cloth
  and u.silk is null;

-- How many of 14 Dec's runners have a silk now: Sporting Life lists 42 in our 6 races (Betfair's list can differ by a non-runner)
select count(*) filter (where u.silk is not null) as with_silk, count(*) as runners
from public.horse_runners u join public.horse_races r using (race_id)
where r.day = '2026-12-14';
