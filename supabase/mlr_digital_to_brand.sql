-- =====================================================================
-- Marketing Led Revenue: Digital is part of Brand (decision of 23 December 2026).
-- Run after mlr.sql. Safe to re-run.
--
-- The Brand Custodians report offline and digital marketing together, so Digital
-- Management has no report of its own. Each member gets the sum (Brand + PR) of the
-- SBUs they are responsible for, and a target that is the sum of the Brand
-- Custodians' targets for those SBUs. A custodian with one target for several SBUs
-- has it split equally between them.
--
-- Akij Automobiles (Aolong Tyres) and Benzol Lubricants are also Digital's, but have
-- no Brand Custodian and are not in mlr_sbus, so they are left out: nobody reports them.
-- =====================================================================
begin;
do $$
begin
  if exists (select 1 from public.mlr_reports where gate = 'digital') then
    raise exception 'Some Digital reports were already sent. Nothing was changed: decide first what happens to them.';
  end if;
end $$;

create temp table mlr_dig (enroll text, sbu text) on commit drop;
insert into mlr_dig
select v.enroll, s.sbu
from (values ('571909', array['ACCL','AIL','ARMCL','AKIJ Agro Feed Ltd.']),
             ('572085', array['ACCL','AIL','ARMCL','AKIJ Agro Feed Ltd.']),
             ('572248', array['Akij Pharmacy','Akij Mediplex','ORCA','AEL']),
             ('572421', array['Akij Pharmacy','Akij Mediplex','ORCA','AEL'])) v(enroll, sbus)
join public.employees e on e.enroll = v.enroll
cross join lateral unnest(v.sbus) u(sbu)
join public.mlr_sbus s on s.sbu = u.sbu;

delete from public.mlr_cover c where c.enroll in (select enroll from mlr_dig)
  and not exists (select 1 from mlr_dig d where d.enroll = c.enroll and d.sbu = c.sbu);
insert into public.mlr_cover (enroll, sbu) select enroll, sbu from mlr_dig on conflict do nothing;

delete from public.mlr_targets where enroll in (select enroll from mlr_dig);
insert into public.mlr_targets (enroll, month, target_crore)
select d.enroll, b.month, round(sum(b.part), 2)
from mlr_dig d
join (select c.sbu, t.month, t.target_crore / count(*) over (partition by t.enroll, t.month) as part
        from public.mlr_targets t
        join public.employees e on e.enroll = t.enroll and e.active and e.function_key = 'brand'
        join public.mlr_cover c on c.enroll = t.enroll) b on b.sbu = d.sbu
group by d.enroll, b.month;
commit;

select e.name, (select string_agg(c.sbu, ', ' order by c.sbu) from public.mlr_cover c where c.enroll = e.enroll) as sbus,
       to_char(t.month, 'Mon YYYY') as month, t.target_crore
from public.mlr_targets t join public.employees e on e.enroll = t.enroll
where e.enroll in ('571909','572085','572248','572421') order by e.name, t.month;
