-- CHECK ONLY. Type part of the person's name, employee number or email between the quotes in the next line, then run.
with who as (select '%' || lower('TYPE HERE') || '%' as t)
select e.enroll, e.name, e.email, e.alt_email as second_email, e.role, e.function_key as team,
       case when not e.active then 'Switched off: turn on in People Management'
            when coalesce(e.email, e.alt_email, '') = '' then 'No email on the team list: add it in Users & Roles'
            when u.id is null then 'No account yet: open MMS and choose Create account once'
            when u.last_sign_in_at is null then 'Account made but never used: confirm the email or reset the password'
            else 'Looks fine: try "Forgot password"' end as answer,
       to_char(u.last_sign_in_at at time zone 'Asia/Dhaka', 'DD Mon YYYY HH12:MI am') as last_sign_in
  from who, public.employees e left join auth.users u on lower(u.email) in (lower(e.email), lower(e.alt_email))
 where lower(concat_ws(' ', e.name, e.enroll, e.email, e.alt_email)) like who.t order by e.name limit 20;
