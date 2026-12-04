-- Run this in the Supabase SQL Editor, before pushing the code that uses it.
-- Lets you delete a payment from sorting. It's kept, hidden, so the next
-- Monzo sync or statement upload doesn't add it again. Safe to run again.
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check
  check (status in ('to_sort', 'sorted', 'ignored', 'deleted'));

notify pgrst, 'reload schema';
