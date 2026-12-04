-- Run this in the Supabase SQL Editor, before pushing the code that uses it.
-- Lets Monzo and Trading 212 update the app by themselves. Safe to run again.
begin;

-- Monzo's saved login. Only the sync (with the secret key) can read it.
create table if not exists public.money_tokens (
  user_id uuid primary key references public.users(id) on delete cascade,
  monzo text,
  updated_at timestamptz not null default now()
);
alter table public.money_tokens enable row level security;
revoke all on public.money_tokens from public, anon, authenticated;
grant all on public.money_tokens to service_role;

-- Balances read from Monzo (account and pots) and Trading 212, so each of
-- your savings pots can follow one.
create table if not exists public.live_balances (
  user_id uuid not null references public.users(id) on delete cascade,
  source text not null,   -- 'monzo' or 't212'
  account text not null,  -- the bank's ID for it
  name text not null,
  balance numeric not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, source, account)
);

-- When each one last updated, and any problem.
create table if not exists public.money_sync (
  user_id uuid primary key references public.users(id) on delete cascade,
  monzo_ok_at timestamptz,
  monzo_error text,
  t212_ok_at timestamptz,
  t212_error text
);

-- Your login can read these two, never change them. Only the sync writes.
do $$
declare t text;
begin
  foreach t in array array['live_balances', 'money_sync'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for select to authenticated using (user_id = (select public.my_user_id()))', t);
  end loop;
end $$;

-- Which balance a savings pot follows, like 'monzo:pot_0000…'. Empty means
-- typed in by hand.
alter table public.savings_pots add column if not exists live_source text;

commit;

notify pgrst, 'reload schema';
