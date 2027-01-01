-- CHECK ONLY. The last 200 recorded changes. To narrow it down, take the two dashes away from a line below and change the words.
select to_char(a.at at time zone 'Asia/Dhaka', 'DD Mon YYYY HH12:MI am') as time, coalesce(e.name, nullif(a.actor_email, ''), 'the system') as person,
       a.action, a.tbl as table_name, a.row_key as key, left(a.detail::text, 300) as detail
  from public.audit_log a left join public.employees e on e.enroll = a.actor
 where true
--   and a.at > now() - interval '2 days'
--   and a.tbl = 'kpi_approvals'
--   and a.action ilike '%delete%'
--   and e.name ilike '%type a name%'
 order by a.at desc limit 200;
