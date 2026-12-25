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
-- One block: either everything below is saved or nothing is.
do $$
declare
  m record;
  v_sbus text[];
begin
  if exists (select 1 from public.mlr_reports where gate = 'digital') then
    raise exception 'Some Digital reports were already sent. Nothing was changed: decide first what happens to them.';
  end if;

  for m in
    select v.enroll, v.sbus
    from (values ('571909', array['ACCL','AIL','ARMCL','AKIJ Agro Feed Ltd.']),
                 ('572085', array['ACCL','AIL','ARMCL','AKIJ Agro Feed Ltd.']),
                 ('572248', array['Akij Pharmacy','Akij Mediplex','ORCA','AEL']),
                 ('572421', array['Akij Pharmacy','Akij Mediplex','ORCA','AEL'])) v(enroll, sbus)
    join public.employees e on e.enroll = v.enroll
  loop
    select array_agg(s.sbu) into v_sbus from public.mlr_sbus s where s.sbu = any (m.sbus);
    if coalesce(cardinality(v_sbus), 0) <> cardinality(m.sbus) then
      raise exception 'Some SBUs of % are not in the MMS list (found: %). Nothing was changed.', m.enroll, v_sbus;
    end if;

    delete from public.mlr_cover where enroll = m.enroll and not (sbu = any (v_sbus));
    insert into public.mlr_cover (enroll, sbu) select m.enroll, unnest(v_sbus) on conflict do nothing;

    delete from public.mlr_targets where enroll = m.enroll;
    insert into public.mlr_targets (enroll, month, target_crore)
    select m.enroll, b.month, round(sum(b.part), 2)
    from (select c.sbu, t.month, t.target_crore / count(*) over (partition by t.enroll, t.month) as part
            from public.mlr_targets t
            join public.employees e on e.enroll = t.enroll and e.active and e.function_key = 'brand'
            join public.mlr_cover c on c.enroll = t.enroll) b
    where b.sbu = any (v_sbus)
    group by b.month;
  end loop;
end $$;

select e.name, (select string_agg(c.sbu, ', ' order by c.sbu) from public.mlr_cover c where c.enroll = e.enroll) as sbus,
       to_char(t.month, 'Mon YYYY') as month, t.target_crore
from public.mlr_targets t join public.employees e on e.enroll = t.enroll
where e.enroll in ('571909','572085','572248','572421') order by e.name, t.month;
