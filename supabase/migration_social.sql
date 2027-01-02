-- Run this in the Supabase SQL Editor BEFORE pushing the code that uses it.
-- The Social tab: how Footy Sketched's videos do on TikTok, YouTube and Instagram.
-- social-sync/sync.py (GitHub Actions, every hour) fills in YouTube and Instagram.
-- TikTok's numbers are typed in on the tab. Safe to run again.
begin;

-- One row per video on one platform, with its latest numbers.
create table if not exists public.social_posts (
  user_id uuid not null references public.users(id) on delete cascade,
  platform text not null check (platform in ('tiktok', 'youtube', 'instagram')),
  post_id text not null,       -- the platform's id. TikTok: the video's day (YYYY-MM-DD), as it's typed in
  posted_at timestamptz not null,
  title text,
  url text,
  duration_s numeric,          -- YouTube
  views bigint,
  likes bigint,
  comments bigint,
  shares bigint,               -- Instagram and TikTok
  saves bigint,                -- Instagram and TikTok
  reach bigint,                -- Instagram: accounts that saw it
  avg_watch_s numeric,         -- Instagram and TikTok
  skip_rate numeric,           -- Instagram: % of views that skipped in the first 3 seconds
  full_watch_pct numeric,      -- TikTok: % who watched to the end
  read_at timestamptz,         -- when these numbers were read
  history_at timestamptz,      -- when they were last added to social_post_checks
  primary key (user_id, platform, post_id)
);

-- The same numbers over time, so videos can be compared at the same age (24 hours, 7 days).
-- The job adds one an hour for a video's first 2 days, then one a day to 28 days, then one a week.
create table if not exists public.social_post_checks (
  user_id uuid not null,
  platform text not null,
  post_id text not null,
  checked_at timestamptz not null,
  age_h numeric not null,      -- the video's age then, in hours: the tab reads only the checks it compares
  views bigint,
  likes bigint,
  comments bigint,
  shares bigint,
  saves bigint,
  avg_watch_s numeric,
  primary key (user_id, platform, post_id, checked_at),
  foreign key (user_id, platform, post_id) references public.social_posts (user_id, platform, post_id) on delete cascade
);
create index if not exists social_post_checks_recent on public.social_post_checks (user_id, checked_at);
create index if not exists social_post_checks_age on public.social_post_checks (user_id, age_h);

-- Followers and total views for each account over time.
create table if not exists public.social_account_checks (
  user_id uuid not null references public.users(id) on delete cascade,
  platform text not null check (platform in ('tiktok', 'youtube', 'instagram')),
  checked_at timestamptz not null,
  followers bigint,
  views bigint,                -- YouTube: the channel's total views
  posts int,
  primary key (user_id, platform, checked_at)
);

-- Each platform's last run, for the tab's "updated" time and any problem.
create table if not exists public.social_sync (
  user_id uuid not null references public.users(id) on delete cascade,
  platform text not null,
  ran_at timestamptz not null,
  ok_at timestamptz,
  problem text,
  primary key (user_id, platform)
);

-- The Instagram login, renewed every day by the job. Only the job's secret key can read it.
create table if not exists public.social_tokens (
  user_id uuid not null references public.users(id) on delete cascade,
  platform text not null,
  token text not null,
  seed_hash text not null,     -- which INSTAGRAM_TOKEN secret it came from, so a new one takes over
  refreshed_at timestamptz not null,
  expires_at timestamptz,
  primary key (user_id, platform)
);

do $$
declare t text;
begin
  foreach t in array array['social_posts', 'social_post_checks', 'social_account_checks', 'social_sync', 'social_tokens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('drop policy if exists "type in TikTok" on public.%I', t);
  end loop;
end $$;

-- Your login reads its own rows. It can only write TikTok's, since the job fills in the others.
grant select, insert, update, delete on public.social_posts, public.social_post_checks to authenticated;
grant select, insert, update, delete on public.social_account_checks to authenticated;
grant select on public.social_sync to authenticated;

create policy "own rows" on public.social_posts for select to authenticated
  using (user_id = (select public.my_user_id()));
create policy "type in TikTok" on public.social_posts for all to authenticated
  using (user_id = (select public.my_user_id()) and platform = 'tiktok')
  with check (user_id = (select public.my_user_id()) and platform = 'tiktok');

create policy "own rows" on public.social_post_checks for select to authenticated
  using (user_id = (select public.my_user_id()));
create policy "type in TikTok" on public.social_post_checks for all to authenticated
  using (user_id = (select public.my_user_id()) and platform = 'tiktok')
  with check (user_id = (select public.my_user_id()) and platform = 'tiktok');

create policy "own rows" on public.social_account_checks for select to authenticated
  using (user_id = (select public.my_user_id()));
create policy "type in TikTok" on public.social_account_checks for all to authenticated
  using (user_id = (select public.my_user_id()) and platform = 'tiktok')
  with check (user_id = (select public.my_user_id()) and platform = 'tiktok');

create policy "own rows" on public.social_sync for select to authenticated
  using (user_id = (select public.my_user_id()));

commit;

notify pgrst, 'reload schema';
