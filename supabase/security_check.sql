-- Looks for security problems from inside the database. Changes nothing, and
-- shows no personal data. Paste into the Supabase SQL Editor and press Run.
with checks(n, what, found) as (
  select 1, 'Tables without protection switched on',
    (select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity)
  union all select 2, 'Rules that let strangers in',
    (select string_agg(tablename || ': ' || policyname, ', ') from pg_policies where schemaname = 'public' and (roles && array['anon', 'public']::name[]))
  union all select 3, 'Rules that don''t check whose row it is',
    (select string_agg(tablename || ': ' || policyname, ', ') from pg_policies where schemaname = 'public' and coalesce(qual, with_check) not like '%my_user_id%')
  union all select 4, 'Tables or columns strangers have permission on',
    (select string_agg(distinct table_name, ', ') from information_schema.column_privileges where table_schema = 'public' and grantee in ('anon', 'PUBLIC'))
  union all select 5, 'Functions strangers can run (only health_ingest and health_read should be)',
    (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and proname not in ('health_ingest', 'health_read'))
  union all select 6, 'Old PIN readable by a login',
    (select 'yes' where has_column_privilege('authenticated', 'public.users', 'pin_hash', 'select'))
  union all select 7, 'Garmin or Monzo login, Shortcut code or Claude link readable',
    (select string_agg(t || ' by ' || r, ', ') from unnest(array['health_garmin_tokens', 'running_garmin_sessions', 'health_ingest_tokens', 'health_read_tokens', 'money_tokens', 'social_tokens']) t, unnest(array['anon', 'authenticated']) r
      where to_regclass('public.' || t) is not null and has_table_privilege(r, 'public.' || t, 'select'))
  union all select 8, 'Powerful functions that could be tricked (no fixed search path)',
    (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p where pronamespace = 'public'::regnamespace and prosecdef and not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%'))
  union all select 9, 'Views that skip the rules',
    (select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm') and not coalesce(reloptions, '{}') && array['security_invoker=true', 'security_invoker=on'])
  union all select 10, 'Public file storage',
    (select string_agg(name, ', ') from storage.buckets where public)
  union all select 11, 'Logins (should be 1)',
    (select count(*)::text from auth.users having count(*) <> 1)
  union all select 12, 'Accounts with no login linked',
    (select count(*)::text from public.users where auth_id is null having count(*) > 0)
  union all select 13, 'Code hidden behind sign-up or login',
    (select string_agg(tgname, ', ') from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal)
  union all select 14, 'Live-update feeds sharing tables',
    (select string_agg(tablename, ', ') from pg_publication_tables where pubname = 'supabase_realtime')
  union all select 15, 'New tables would be open to strangers',
    (select string_agg(distinct pg_get_userbyid(d.defaclrole), ', ') from pg_default_acl d, aclexplode(d.defaclacl) a
      where d.defaclnamespace = 'public'::regnamespace and d.defaclobjtype = 'r' and a.grantee in (0, 'anon'::regrole) and pg_get_userbyid(d.defaclrole) = 'postgres')
)
select what as "Check", case when found is null then 'OK' else 'PROBLEM' end as "Result", coalesce(found, '') as "Details"
from checks order by (found is null), n;
