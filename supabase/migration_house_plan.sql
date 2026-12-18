-- Run this in the Supabase SQL Editor BEFORE pushing the code that uses it.
-- Keeps the numbers behind the dashboard's Road to house (your salary, the
-- house price, the lodger's rent and so on). Safe to run again.
begin;

create table if not exists public.house_plan (
  user_id uuid primary key references public.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.house_plan enable row level security;
revoke all on public.house_plan from public, anon, authenticated;
grant select, insert, update, delete on public.house_plan to authenticated;
grant all on public.house_plan to service_role;
drop policy if exists "own rows" on public.house_plan;
create policy "own rows" on public.house_plan for all to authenticated
  using (user_id = (select public.my_user_id())) with check (user_id = (select public.my_user_id()));

commit;

notify pgrst, 'reload schema';
