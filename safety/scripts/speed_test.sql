-- Used by "5 Speed Test.bat" on the private copy only. Asks every list as every active person.
do $$
declare p record; l record; t timestamptz; ms numeric; m date := date_trunc('month', (now() at time zone 'Asia/Dhaka') - interval '1 month')::date;
begin
  perform set_config('statement_timeout', '0', false);
  drop table if exists pg_temp.speed; create temp table speed(list text, ms numeric, err text);
  for l in select * from (values
      ('kpi_queue', 'select count(*) from public.kpi_queue()', 'public.kpi_queue()'),
      ('kpi_revision_watch', 'select count(*) from public.kpi_revision_watch()', 'public.kpi_revision_watch()'),
      ('showcause_list', 'select length(public.showcause_list()::text)', 'public.showcause_list()'),
      ('chat_list', 'select length(public.chat_list()::text)', 'public.chat_list()'),
      ('mlr_status', format('select count(*) from public.mlr_status(%L)', m), 'public.mlr_status(date)'),
      ('mlr_kpi', format('select count(*) from public.mlr_kpi(%L)', m), 'public.mlr_kpi(date)'),
      ('mlr_sku_links', format('select count(*) from public.mlr_sku_links(%L)', m), 'public.mlr_sku_links(date)'),
      ('my_profile', 'select length(public.my_profile()::text)', 'public.my_profile()'),
      ('employees (table)', 'select count(*) from public.employees', ''), ('docs (table)', 'select count(data) from public.docs', ''),
      ('task_orders (table)', 'select count(*) from public.task_orders', ''), ('signoffs (table)', 'select count(*) from public.signoff_events', ''),
      ('leave (table)', 'select count(*) from public.leave_requests', ''), ('movement (table)', 'select count(*) from public.movement_requests', ''),
      ('kpi_approvals (table)', 'select count(*) from public.kpi_approvals', ''), ('mlr_reports (table)', 'select count(*) from public.mlr_reports', '')
    ) v(list, q, fn) where fn = '' or to_regprocedure(fn) is not null loop
    for p in select lower(email) as email from public.employees where active and email is not null loop
      exit when (select count(*) from speed s where s.list = l.list and s.ms > 600) >= 3;   -- slow for three people is proof enough
      perform set_config('request.jwt.claims', jsonb_build_object('email', p.email, 'role', 'authenticated')::text, true);
      begin
        set local role authenticated; t := clock_timestamp(); execute l.q; ms := extract(epoch from clock_timestamp() - t) * 1000;
        -- slow once can be this computer being busy: ask twice more and keep the best time
        for i in 1..2 loop exit when ms <= 200; t := clock_timestamp(); execute l.q; ms := least(ms, extract(epoch from clock_timestamp() - t) * 1000); end loop;
        reset role;
        insert into speed values (l.list, ms, null);
      exception when others then reset role; insert into speed values (l.list, 0, left(sqlerrm, 90)); end;
    end loop;
  end loop;
end $$;
select list || '|' || round(max(ms)) || '|' || round(avg(ms)) || '|' || count(err) || '|' || coalesce(max(err), '') from speed group by list order by max(ms) desc;
