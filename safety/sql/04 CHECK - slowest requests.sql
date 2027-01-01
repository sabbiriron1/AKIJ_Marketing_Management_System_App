-- CHECK ONLY. Which requests use the most database time since the statistics were last cleared.
-- Look at "percent" first. A list above 1000 average_ms with many "times" is the one to repair.
select round((100 * total_exec_time / sum(total_exec_time) over ())::numeric, 1) as percent, calls as times,
       round(mean_exec_time::numeric) as average_ms, round(max_exec_time::numeric) as slowest_ms,
       coalesce(substring(query from 'pgrst_source.*"public"[.]"([a-z_0-9]+)"[ (]'), left(regexp_replace(query, '\s+', ' ', 'g'), 120)) as request
  from extensions.pg_stat_statements
 where dbid = (select oid from pg_database where datname = current_database())
 order by total_exec_time desc limit 20;
