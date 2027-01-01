-- CHECK ONLY. What the database is doing at this moment, the longest first.
-- Normal: no rows, or rows with 0 to 2 seconds. Bad: many rows above 5 seconds (then use file 03).
-- blocked_by: this request waits for the one with that number.
select pid as number, extract(epoch from now() - query_start)::int as seconds, state, wait_event_type as waits_for,
       pg_blocking_pids(pid)::text as blocked_by, usename as who, left(regexp_replace(query, '\s+', ' ', 'g'), 160) as request
  from pg_stat_activity
 where backend_type = 'client backend' and pid <> pg_backend_pid() and (state = 'active' or state like 'idle in transaction%')
 order by query_start;
