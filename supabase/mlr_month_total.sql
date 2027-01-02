-- ===========================================================================
-- System Architecture: the month's Marketing Led Revenue against its target, counted by itself.
-- Run after revenue_speed.sql and targets_from_sbus.sql. Safe to run twice. It changes no data.
--   actual = the "All brands" total of the Marketing Led Revenue page: Brand + PR reports that are
--            approved, or waiting for the CBDO
--   target = the revenue targets of the Brand people who type the figures, each person once
-- Every active employee gets the month's total and the targets. What a single brand achieved is not given.
-- ===========================================================================
create or replace function public.mlr_month_total(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_me    text := app.my_enroll();
  v_first date := app.kpi_first_month();
  v_now   date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
  v_month date;
  v_out   jsonb;
begin
  if v_me is null or v_me like 'guest:%' then raise exception 'Only employees can see this'; end if;
  -- no month asked for: the latest one that has revenue
  v_month := coalesce(date_trunc('month', p_month)::date,
    (select max(r.month) from public.mlr_reports r
       left join public.employees a on a.enroll = r.approver_enroll
      where r.gate in ('offline', 'pr') and r.month between v_first and v_now
        and (r.status = 'approved' or (r.status = 'pending' and a.active and a.function_key = 'cbdo'))), v_now);
  with need as materialized (
    select n.sbu, n.gate from app.mlr_need(v_month) n join public.mlr_sbus s on s.sbu = n.sbu where s.active or s.parent is not null),
  rep as (
    select r.status, r.revenue,
           coalesce(r.status = 'approved' or (r.status = 'pending' and a.active and a.function_key = 'cbdo'), false) as counted
      from need n join public.mlr_reports r on r.sbu = n.sbu and r.gate = n.gate and r.month = v_month and r.gate in ('offline', 'pr')
      left join public.employees a on a.enroll = r.approver_enroll),
  own as (   -- one line for each person whose target counts, with all their brands
    select e.enroll, string_agg(coalesce(nullif(b.label, ''), s.sbu), ', ' order by s.ord, s.sbu) as sbus, min(s.ord) as ord
      from app.kpi_revenue_srcs(v_month) s join public.kpi_revenue_sbus b on b.sbu = s.sbu cross join lateral unnest(s.tsrc) as e(enroll) group by e.enroll),
  tgt as (
    select o.sbus, o.ord, p.name as owner,
           (select sum(t.target) from public.kpi_defs d join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code and t.month = v_month
             where d.enroll = o.enroll and d.is_revenue and d.active) as target
      from own o left join public.employees p on p.enroll = o.enroll)
  select jsonb_build_object(
    'month', to_char(v_month, 'YYYY-MM'), 'now', to_char(v_now, 'YYYY-MM'),
    'months', (select jsonb_agg(to_char(m.d, 'YYYY-MM') order by m.d) from (
                 select generate_series(v_first, greatest(v_first, v_now), interval '1 month')::date as d
                 union select t.month from public.kpi_targets t join public.kpi_defs d on d.enroll = t.enroll and d.code = t.code
                        where d.is_revenue and d.active and t.month >= v_first) m),
    'actual', (select round(coalesce(sum(revenue) filter (where counted), 0) / 10000000, 4) from rep),
    'unapproved', (select round(coalesce(sum(revenue) filter (where counted and status = 'pending'), 0) / 10000000, 4) from rep),
    'reported', (select count(*) filter (where counted) from rep), 'need', (select count(*) from need),
    'target', (select round(coalesce(sum(target), 0), 4) from tgt),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('sbu', sbus, 'owner', owner, 'target', target) order by ord, sbus) from tgt), '[]'))
  into v_out;
  return v_out;
end $$;
revoke all on function public.mlr_month_total(date) from public, anon;
grant execute on function public.mlr_month_total(date) to authenticated;
notify pgrst, 'reload schema';

select 'The monthly total is ready' as result;
