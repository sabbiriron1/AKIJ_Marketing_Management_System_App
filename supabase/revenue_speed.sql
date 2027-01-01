-- Faster Marketing Led Revenue lists (safe to run twice). Run after brand_sku_revenue.sql; run it again after that file.
-- Before: every line looked up the signed-in person again, several times. Now the person is looked up once per call.
-- Who can see what, and every figure, is unchanged.

create or replace function public.mlr_status(p_month date)
returns table (sbu text, label text, sort integer, gate text, status text, submitted_by text, submitter text,
               submitted_at timestamptz, late boolean, batch_id text, signoff_id text, revenue numeric, spend numeric,
               approver text, covered_by_me boolean, sbu_total numeric, counts boolean)
language sql stable security definer set search_path = public, app as $$
  with me as materialized (select m.enroll, m.role, m.function_key as fn, coalesce(m.enroll like 'guest:%', true) as guest from app.me() m),
  team as materialized (select t.enroll from me, app.my_report_enrolls() as t(enroll)),
  cbdo as materialized (select e.enroll from public.employees e where e.active and e.function_key = 'cbdo'),
  cov as materialized (select c.sbu from app.mlr_cover_all(p_month) c join me on c.enroll = me.enroll),
  need as materialized (select s.sbu, s.label, s.sort, s.parent, n.gate from app.mlr_need(p_month) n join public.mlr_sbus s on s.sbu = n.sbu
                         where s.active or s.parent is not null),
  rep as materialized (
    select r.*,
           coalesce(not me.guest and (me.role in ('oversight','admin','leadership') or me.fn = app.mlr_fn_of_gate(r.gate)
                    or r.approver_enroll = me.enroll or r.submitted_by in (select t.enroll from team t)), false) as seen,
           coalesce(r.status = 'approved' or (r.status = 'pending' and r.approver_enroll in (select b.enroll from cbdo b)), false) as counted
      from public.mlr_reports r, me where r.month = p_month),
  tot as materialized (   -- the counted Brand + PR revenue, and whether the caller sees every report behind it
    select x.sbu, coalesce(sum(x.revenue) filter (where x.counted), 0) as total, bool_or(x.counted and not x.seen) as hidden
      from rep x where x.gate in ('offline','pr') group by x.sbu)
  select n.sbu, n.label, n.sort, n.gate, coalesce(r.status, 'missing'), r.submitted_by, se.name, r.submitted_at, r.late,
         r.batch_id, r.signoff_id,
         case when r.seen then r.revenue end,
         case when r.seen then r.spend end,
         ap.name,
         (me.fn = app.mlr_fn_of_gate(n.gate) and (n.gate = 'pr' or n.sbu in (select c.sbu from cov c))),
         -- this row's counted Marketing Led Revenue (Brand + PR), never a part of it: empty unless the caller covers
         -- it, sees every report behind the total, or is Strategic Planning, admin or leadership
         case when me.role in ('oversight','admin','leadership') or n.sbu in (select c.sbu from cov c) or not coalesce(t.hidden, false)
              then coalesce(t.total, 0) end,
         coalesce(r.counted, false)
  from me cross join need n
  left join rep r on r.sbu = n.sbu and r.gate = n.gate
  left join tot t on t.sbu = n.sbu
  left join public.employees se on se.enroll = r.submitted_by
  left join public.employees ap on ap.enroll = r.approver_enroll
  where not me.guest or me.role = 'leadership'
  order by n.sort, coalesce(n.parent, n.sbu), n.parent nulls first, n.label, n.gate
$$;

create or replace function public.mlr_kpi(p_month date)
returns table (enroll text, name text, function_key text, basis text, sbus text[], actual numeric, waiting numeric,
               target_crore numeric, achievement numeric, unapproved numeric)
language sql stable security definer set search_path = public, app as $$
  with me as materialized (select m.enroll, m.role, m.function_key as fn, coalesce(m.enroll like 'guest:%', true) as guest from app.me() m),
  cbdo as materialized (select e.enroll from public.employees e where e.active and e.function_key = 'cbdo'),
  ppl as materialized (
    select e.enroll, e.name, e.function_key,
           case e.function_key when 'pr' then 'pr' else 'all' end as gate_rule
    from public.employees e, me
    where e.active
      and (e.enroll = me.enroll or me.role in ('oversight','admin') or (me.role = 'leadership' and not me.guest)
           or (me.role = 'lead' and e.function_key = me.fn))
      and (exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
           or exists (select 1 from public.mlr_targets t where t.enroll = e.enroll and t.month = p_month))),
  -- nobody's brand: what they submitted themselves in My KPIs
  own as (
    select p.enroll, sum(r.achievement) * 10000000 as actual
      from ppl p
      join public.kpi_defs d on d.enroll = p.enroll and d.is_revenue and d.active
      join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code and r.month = p_month and not r.auto
     where p.function_key is distinct from 'brand' and p.function_key is distinct from 'pr'
       and not exists (select 1 from public.mlr_cover c where c.enroll = p.enroll)
     group by p.enroll),
  rep as materialized (
    select r.sbu, r.gate, r.status, r.revenue,
           coalesce(r.status = 'approved' or (r.status = 'pending' and r.approver_enroll in (select b.enroll from cbdo b)), false) as counted
      from public.mlr_reports r where r.month = p_month and r.gate in ('offline','pr')),
  sums as (   -- mlr_cover_all gives each person a brand or SKU once, so nothing is added twice
    select p.enroll,
           coalesce(sum(r.revenue) filter (where r.counted), 0) as actual,
           coalesce(sum(r.revenue) filter (where r.status = 'pending' and r.counted), 0) as unapproved,
           coalesce(sum(r.revenue) filter (where r.status in ('pending','revision') and not r.counted), 0) as waiting
    from ppl p
    join app.mlr_cover_all(p_month) c on c.enroll = p.enroll
    join rep r on r.sbu = c.sbu and (p.gate_rule = 'all' or r.gate = p.gate_rule)
    group by p.enroll)
  select p.enroll, p.name, p.function_key,
         case when p.gate_rule = 'pr' then 'PR revenue of their brands'
              when p.function_key = 'brand' or exists (select 1 from public.mlr_cover c where c.enroll = p.enroll) then 'Their brands (Brand + PR)'
              else 'Submitted by them in My KPIs' end,
         coalesce((select array_agg(c.sbu order by s.sort, c.sbu) from public.mlr_cover c join public.mlr_sbus s on s.sbu = c.sbu where c.enroll = p.enroll), '{}'),
         coalesce(x.actual, o.actual, 0), coalesce(x.waiting, 0), t.target_crore,
         case when t.target_crore > 0 then round(coalesce(x.actual, o.actual, 0) / (t.target_crore * 10000000) * 100, 1) end,
         coalesce(x.unapproved, 0)   -- the part of actual that still waits for the CBDO
  from ppl p
  left join sums x on x.enroll = p.enroll
  left join own o on o.enroll = p.enroll
  left join public.mlr_targets t on t.enroll = p.enroll and t.month = p_month
  order by p.function_key, p.name
$$;

revoke execute on function public.mlr_status(date), public.mlr_kpi(date) from public, anon;
grant execute on function public.mlr_status(date), public.mlr_kpi(date) to authenticated;
notify pgrst, 'reload schema';

-- Check: two rows.
select proname as "Faster now" from pg_proc where pronamespace = 'public'::regnamespace and proname in ('mlr_status', 'mlr_kpi') order by 1;
