-- CHECK ONLY. Who has to approve the waiting KPI lines. Ask the people at the top first.
select coalesce(b.name, 'Nobody is set (Strategic Planning or a System Admin decides)') as approver, count(*) as lines, count(distinct a.enroll) as people,
       to_char(min(a.submitted_at) at time zone 'Asia/Dhaka', 'DD Mon YYYY') as oldest, string_agg(distinct to_char(a.month, 'Mon YYYY'), ', ') as months
  from public.kpi_approvals a left join public.employees b on b.enroll = a.approver_enroll
 where a.status = 'submitted' group by 1 order by 2 desc;
