-- CHECK ONLY. Can somebody without a sign-in reach the data? The result should be only lines that say OK.
select 'Table without access rules: ' || c.relname as finding, 'PROBLEM' as status from pg_class c
 where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
union all
select 'Visitors without a sign-in may ' || lower(x.what) || ': ' || x.relname, 'PROBLEM'
  from (select c.relname, c.oid, w.what, exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.cmd in (w.what, 'ALL')
                 and p.roles && array['anon', 'public']::name[] and coalesce(p.with_check, p.qual) = 'true') as open
          from pg_class c, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) w(what)
         where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')) x
 where x.open and has_table_privilege('anon', x.oid, x.what)
union all
select 'Function open to visitors: ' || p.proname,
       case when p.proname in ('is_registered_email', 'mlr_export') then 'OK (needed: sign-in page and the Google Sheet)' when p.proname = 'my_profile' then 'OK (gives nothing without a sign-in)' else 'CHECK with the developer' end
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
union all
select 'Access rules are on for ' || count(*) || ' tables', 'OK' from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relrowsecurity
order by 2 desc, 1;
