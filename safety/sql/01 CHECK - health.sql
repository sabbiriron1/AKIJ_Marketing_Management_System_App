-- CHECK ONLY. Start here when something is wrong. Look for PROBLEM or WATCH and follow "what_to_do".
-- "function app.health_rows() does not exist"? Run supabase/health_check.sql once, then try again.
select label, value, upper(status) as status, case when status = 'good' then '' else help end as what_to_do
  from app.health_rows() order by case status when 'problem' then 0 when 'watch' then 1 else 2 end;
