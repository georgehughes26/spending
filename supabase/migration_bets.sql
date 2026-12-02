-- Run this in the Supabase SQL Editor, before pushing the code that uses it.
-- One row per bet, for the Bet Tracker. Safe to run again: it keeps your bets.
--
-- A pending bet has no result yet, so it's left out of every total. `returns` is all the money that came back, stake included, so profit is
-- returns minus stake. For an each-way bet, `stake` is both halves together.
-- sport is plain text, so adding one only needs a change in src/lib/bets.js.

create table if not exists bets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  bet_date date not null default current_date,
  name text not null,
  sport text not null,
  result text not null,
  stake numeric not null check (stake >= 0),
  returns numeric not null default 0 check (returns >= 0),
  created_at timestamptz not null default now()
);

alter table bets drop constraint if exists bets_result_check;
alter table bets add constraint bets_result_check check (result in ('pending', 'won', 'lost', 'each_way'));

create index if not exists bets_user_id_idx on bets(user_id, bet_date);

alter table bets enable row level security;

drop policy if exists "anon full access" on bets;
create policy "anon full access" on bets
  for all
  to anon
  using (true)
  with check (true);

notify pgrst, 'reload schema';
