-- =====================================================================
-- My KPIs: the SBUs added up into the revenue KPI of two Digital members.
-- Run after kpi_revenue.sql and its private seed file. Safe to re-run.
--
-- Same list as mlr_digital_to_brand.sql (decision of 23 December 2026):
-- Cement, Ispat, Ready Mix and Agro Feed. Akij Air is no longer theirs.
-- Akij Automobiles (Aolong Tyres) and Benzol Lubricants stay in the text only:
-- nobody types revenue for them.
-- =====================================================================
do $$
declare
  v_sbus text[] := array['ARMCL','ACCL','AIL','AAFL'];
  v_n    integer;
begin
  select count(*) into v_n from public.kpi_revenue_sbus where active and sbu = any (v_sbus);
  if v_n <> cardinality(v_sbus) then
    raise exception 'Only % of the 4 SBUs are active in the KPI revenue list. Nothing was changed.', v_n;
  end if;

  insert into public.kpi_revenue_map (enroll, sbus, source_text)
  select e.enroll, v_sbus, 'Akij Cement, Akij Ispat, Akij Ready Mix, Akij Automobiles (AOLONG TYRES), Benzol Lubricants, Akij Agro Feed'
  from public.employees e where e.enroll in ('571909','572085')
  on conflict (enroll) do update set sbus = excluded.sbus, source_text = excluded.source_text;

  -- figures already reported for the open month are added up again (never for a month before December 2026)
  if app.kpi_open_month() >= date '2026-12-01' then
    perform app.kpi_revenue_recompute(app.kpi_open_month());
  end if;
end $$;

select e.name, array_to_string(m.sbus, ', ') as sbus_in_my_kpis
from public.kpi_revenue_map m join public.employees e on e.enroll = m.enroll
where m.enroll in ('571909','572085','572248','572421') order by e.name;
