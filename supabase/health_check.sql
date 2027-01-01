-- The health check: the Health tab in the Admin Panel, and safety/sql/01. Safe to run twice. Run after bell_speed.sql
-- and revenue_speed.sql. Only a System Admin can open it in MMS. It reads only; the one thing it writes is its own
-- hourly note of how long the lists have taken, so it can show the last day and not the whole past.

create table if not exists app.backup_log (at timestamptz primary key default now(), size_bytes bigint, rows bigint);
create table if not exists app.health_snap (at timestamptz not null, list text not null, calls bigint not null, ms numeric not null, primary key (at, list));
alter table app.backup_log enable row level security;
alter table app.health_snap enable row level security;
revoke all on app.backup_log, app.health_snap from public, anon, authenticated;

-- How often each list was asked and how long it took in all, since the statistics were last cleared.
create or replace function app.health_lists() returns table (list text, calls bigint, ms numeric)
language plpgsql security definer set search_path = public, app as $$
declare v_schema text := (select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_stat_statements');
begin
  if v_schema is null then return; end if;
  return query execute format(
    'select x.l, sum(x.calls)::bigint, sum(x.t)::numeric from (select substring(s.query from %L) as l, s.calls, s.total_exec_time as t from %I.pg_stat_statements s where s.query like %L) x where x.l is not null group by x.l',
    'pgrst_source.*"public"[.]"([a-z_0-9]+)"[ (]', v_schema, '%pgrst_source%');
exception when others then return;
end $$;

create or replace function app.health_rows() returns table (key text, label text, value text, status text, help text)
language plpgsql security definer set search_path = public, app as $$
declare v_mb numeric := round(pg_database_size(current_database()) / 1048576.0, 0); v_max int := current_setting('max_connections')::int;
  n int; n2 int; v_txt text; v_at timestamptz; v_from timestamptz; r record;
begin
  return query select 'size', 'Database size', v_mb || ' MB of 500 MB', case when v_mb > 450 then 'problem' when v_mb > 350 then 'watch' else 'good' end,
    'Above 350 MB: see "The database is getting full" in the guide book.';

  select count(*) into n from pg_stat_activity where backend_type = 'client backend';
  return query select 'conn', 'Open connections', n || ' of ' || v_max, case when n > v_max * 0.85 then 'problem' when n > v_max * 0.65 then 'watch' else 'good' end,
    'Too many: ask people to close extra MMS tabs, then look at what is running (SQL file 02).';

  select count(*), coalesce(max(extract(epoch from now() - query_start)), 0)::int into n, n2 from pg_stat_activity
   where backend_type = 'client backend' and state = 'active' and pid <> pg_backend_pid() and query_start < now() - interval '5 seconds';
  return query select 'busy', 'Requests running for more than 5 seconds', case when n = 0 then 'None' else n || ' (longest ' || n2 || ' seconds)' end,
    case when n > 5 or n2 > 60 then 'problem' when n > 0 then 'watch' else 'good' end, 'If it stays red: SQL file 02, then 03.';

  -- lists: the last day where a note from that time exists, otherwise everything so far
  select min(s.at) into v_from from app.health_snap s where s.at > now() - interval '25 hours';
  for r in
    with now_l as materialized (select * from app.health_lists()),
    d as (select a.list, case when s.calls is null or s.calls > a.calls then a.calls else a.calls - s.calls end as c,
                 case when s.calls is null or s.calls > a.calls then a.ms else a.ms - s.ms end as t
            from now_l a left join app.health_snap s on s.list = a.list and s.at = v_from)
    select d.list, d.c, round(d.t / d.c) as avg_ms, round(100 * d.t / nullif(sum(d.t) over (), 0)) as share from d where d.c >= 5 order by d.t / d.c desc limit 6
  loop
    return query select 'list:' || r.list, 'List "' || r.list || '"', r.avg_ms || ' ms on average, ' || r.c || ' times' || case when v_from is null then ' (since the statistics began)' else ' since ' || to_char(v_from at time zone 'Asia/Dhaka', 'DD Mon HH12:MI am') end,
      case when r.avg_ms > 1500 then 'problem' when r.avg_ms > 500 then 'watch' else 'good' end,
      case when r.list in ('kpi_queue', 'kpi_revision_watch', 'showcause_list', 'mlr_status', 'mlr_kpi') then 'Slow: run SQL file 08 (the fast lists may have been replaced).' else 'Slow: send this line to the developer.' end;
  end loop;
  if not exists (select 1 from app.health_snap s where s.at > now() - interval '1 hour') then
    insert into app.health_snap(at, list, calls, ms) select date_trunc('second', now()), h.list, h.calls, h.ms from app.health_lists() h on conflict do nothing;
    delete from app.health_snap s where s.at < now() - interval '8 days';
  end if;

  select string_agg(f.n, ', ') into v_txt from unnest(array['kpi_queue', 'kpi_revision_watch', 'showcause_list', 'mlr_status', 'mlr_kpi']) f(n)
   where exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f.n and p.prosrc not like '%me as materialized%');
  return query select 'fast', 'Fast lists installed', coalesce('Slow version found: ' || v_txt, 'Yes'), case when v_txt is null then 'good' else 'problem' end, 'Run SQL file 08.';

  select count(*), min(submitted_at) into n, v_at from public.kpi_approvals a where a.status = 'submitted';
  return query select 'kpi', 'KPI lines waiting for approval', n || case when n > 0 and v_at is not null then ' (oldest since ' || to_char(v_at at time zone 'Asia/Dhaka', 'DD Mon') || ')' else '' end,
    case when n > 400 then 'problem' when n > 150 then 'watch' else 'good' end, 'SQL file 07 shows who has to approve them.';

  select string_agg(c.relname, ', ') into v_txt from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  return query select 'rls', 'Tables without access rules', coalesce(v_txt, 'None'), case when v_txt is null then 'good' else 'problem' end, 'Serious: run SQL file 09 and tell the developer today.';

  select max(b.at) into v_at from app.backup_log b;
  return query select 'backup', 'Last backup', case when v_at is null then 'None recorded yet' else to_char(v_at at time zone 'Asia/Dhaka', 'DD Mon YYYY HH12:MI am') end,
    case when v_at is null or v_at < now() - interval '7 days' then 'problem' when v_at < now() - interval '3 days' then 'watch' else 'good' end,
    'Run "2 Daily Backup.bat" in the safety folder.';
end $$;

-- For the Health tab: System Admins only.
create or replace function public.mms_health() returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' then raise exception 'Only a System Admin can open the health check'; end if;
  return (select jsonb_build_object('at', now(), 'rows', coalesce(jsonb_agg(to_jsonb(h)), '[]')) from app.health_rows() h);
end $$;
revoke execute on function app.health_lists(), app.health_rows(), public.mms_health() from public, anon, authenticated;
grant execute on function public.mms_health() to authenticated;
notify pgrst, 'reload schema';

-- Check: every line with its colour.
select label, value, upper(status) as status, case when status = 'good' then '' else help end as what_to_do from app.health_rows();
