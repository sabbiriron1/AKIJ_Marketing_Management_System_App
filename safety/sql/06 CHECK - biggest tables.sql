-- CHECK ONLY. What fills the 500 MB of the Free plan.
select c.relname as table_name, pg_size_pretty(pg_total_relation_size(c.oid)) as size, coalesce(s.n_live_tup, 0) as about_rows,
       round(100.0 * pg_total_relation_size(c.oid) / pg_database_size(current_database()), 1) as percent_of_database
  from pg_class c left join pg_stat_user_tables s on s.relid = c.oid
 where c.relnamespace in ('public'::regnamespace, 'app'::regnamespace) and c.relkind in ('r', 'p')
 order by pg_total_relation_size(c.oid) desc limit 20;
