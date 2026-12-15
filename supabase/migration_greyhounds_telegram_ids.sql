-- Greyhounds: each Telegram post's message id in each chat ({"<chat>": <id>}), so a post can be edited later
-- (greyhounds/telegram_posts.py). Posts sent before this are matched to their messages once, in the order they
-- were sent. Run once in the SQL Editor, before pushing the code that uses it. Safe to run again.
alter table public.gh_telegram add column if not exists messages jsonb;

-- Tell the API (PostgREST) about the new column now.
notify pgrst, 'reload schema';
