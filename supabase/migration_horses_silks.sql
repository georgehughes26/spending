-- Horses: each runner's silk, for the page (the silk image beside the horse, its cloth number in the corner).
-- Sporting Life's silk_filename: the image is https://www.sportinglife.com/images/silks/<silk>. Filled by the 09:30
-- picks for the day's carded races and by the results jobs for every race resulted. Run once in the SQL Editor,
-- before pushing the code that reads it. Safe to run again.
alter table public.horse_runners add column if not exists silk text;

-- Tell the API (PostgREST) about the new column now, so the page and the jobs can read and write it straight away.
notify pgrst, 'reload schema';
