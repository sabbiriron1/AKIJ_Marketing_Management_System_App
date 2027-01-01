-- FIX. Use only after file 02 shows requests running for more than 30 seconds.
-- It asks the database to stop MMS requests older than 30 seconds. Saved data is not changed;
-- a person whose request is stopped sees an error and tries again. Backups and Supabase's own work are left alone.
select pid as number, extract(epoch from now() - query_start)::int as seconds, pg_cancel_backend(pid) as stopped,
       left(regexp_replace(query, '\s+', ' ', 'g'), 120) as request
  from pg_stat_activity
 where backend_type = 'client backend' and state = 'active' and pid <> pg_backend_pid()
   and usename = 'authenticator' and query_start < now() - interval '30 seconds';
-- Run file 02 again after this. Still many? Supabase > Project Settings > General > Restart project (about 2 minutes, no data is lost).
