-- Run this in the Supabase SQL Editor, before pushing the code that uses it.
-- Card and bank payments to sort into your spending categories. Safe to run again.
begin;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  source text not null,         -- 't212_card' for now, 'monzo' later
  source_id text not null,      -- the bank's own ID, so nothing is added twice
  paid_at timestamptz not null,
  date date not null,           -- the UK date it was paid
  merchant text not null,
  amount numeric not null,      -- money spent is positive, money back is negative
  status text not null default 'to_sort' check (status in ('to_sort', 'sorted', 'ignored', 'deleted')),
  parts jsonb not null default '[]', -- what counts as your spending: [{ "category": "Food", "amount": 10 }]
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, source, source_id)
);
create index if not exists payments_user_date_idx on public.payments (user_id, date);

-- What each shop was last sorted as, to suggest it next time.
-- An empty category means "not spending".
create table if not exists public.payment_rules (
  user_id uuid not null references public.users(id) on delete cascade,
  merchant_key text not null,
  category text not null,
  primary key (user_id, merchant_key)
);

-- Only your login can reach your own rows, like every other table.
do $$
declare t text;
begin
  foreach t in array array['payments', 'payment_rules'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select public.my_user_id())) with check (user_id = (select public.my_user_id()))', t);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
