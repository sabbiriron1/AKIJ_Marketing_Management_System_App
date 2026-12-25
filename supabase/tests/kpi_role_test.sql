-- ---------------------------------------------------------------------------
-- KPI role test. Run in the Supabase SQL editor. It CHANGES NOTHING: every
-- step runs inside a block that is rolled back at the end, and only the list
-- of results is kept (in a temporary table that goes when the session ends).
--
-- It acts as real people from the team list, without their passwords, by
-- setting the signed-in email the way a real sign-in does, so row security
-- and every function behave exactly as they would for that person:
--   Employee     an ordinary employee with KPIs and a supervisor
--   Supervisor   that employee's supervisor
--   Colleague    another ordinary employee (should see and decide nothing)
--   SP member    someone in Strategic Planning who is not an admin
--   Admin        a System Admin
--   Outsider     a company address that is not on the team list
--   Revenue ...  the person who types one SBU's revenue, its reviewer, and
--                someone whose revenue KPI adds that SBU up
--
-- The day reporting opens is moved inside the test (and rolled back) so both
-- "before the month opens" and "month open" are covered whatever today is.
--
-- Result column: PASS, FAIL, INFO (no right answer, read it) or SKIP (nobody
-- on the team list fits that part).
-- ---------------------------------------------------------------------------

drop table if exists pg_temp.kpi_role_test;
create temp table kpi_role_test (n integer, at_time text, who text, check_name text, expected text, got text, result text);

do $do$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_m     date := date_trunc('month', (now() at time zone 'Asia/Dhaka'))::date;
  e       public.employees;
  s       public.employees;
  o       public.employees;
  p       public.employees;
  a       public.employees;
  r       public.employees;
  rv      public.employees;
  sm      public.employees;
  v_k     text;
  v_t     numeric;
  v_sbu   text;
  v_rk    text;
  tok     jsonb := '{}'::jsonb;      -- <<NAME>> -> text put into the SQL of each step
  mail    jsonb := '{}'::jsonb;      -- who -> sign-in email
  label   jsonb;
  res     jsonb := '[]'::jsonb;
  steps   text[];
  i       integer;
  n       integer := 0;
  v_who   text;
  v_exp   text;
  v_sql   text;
  v_got   text;
  v_key   text;
  v_val   text;
  v_fatal text := '';
  v_entry jsonb;
begin
  begin
    -- ---------- pick the people ----------
    select x.* into e from public.employees x
     where x.active and x.role = 'employee' and coalesce(x.function_key, '') <> 'sp' and coalesce(x.email, '') <> ''
       and app.norm_name(x.supervisor) <> ''
       and exists (select 1 from public.employees y where y.active and y.enroll <> x.enroll and coalesce(y.email, '') <> ''
                    and y.role <> 'admin' and coalesce(y.function_key, '') <> 'sp'
                    and app.norm_name(y.name) = app.norm_name(x.supervisor))
       and not exists (select 1 from public.employees z where z.active and app.norm_name(z.supervisor) = app.norm_name(x.name))
       and not exists (select 1 from public.kpi_revenue_roles rr where rr.enroll = x.enroll)
       and not exists (select 1 from public.kpi_reports q where q.enroll = x.enroll and q.month >= (v_m - interval '2 month'))
       and not exists (select 1 from public.kpi_approvals q where q.enroll = x.enroll and q.month >= (v_m - interval '2 month'))
       and exists (select 1 from public.kpi_defs k join public.kpi_targets t on t.enroll = k.enroll and t.code = k.code
                    where k.enroll = x.enroll and k.active and not k.is_revenue and k.direction <> 'Min' and t.month = v_m and t.target > 0)
     order by x.enroll limit 1;
    if e.enroll is null then raise exception 'No ordinary employee with a supervisor and a target for % was found', to_char(v_m, 'FMMonth YYYY'); end if;

    select y.* into s from public.employees y
     where y.active and y.enroll <> e.enroll and app.norm_name(y.name) = app.norm_name(e.supervisor) limit 1;
    select y.* into o from public.employees y
     where y.active and y.role = 'employee' and coalesce(y.function_key, '') <> 'sp' and coalesce(y.email, '') <> ''
       and y.enroll not in (e.enroll, s.enroll) and app.norm_name(y.name) <> app.norm_name(e.supervisor)
     order by y.enroll limit 1;
    select y.* into p from public.employees y
     where y.active and y.function_key = 'sp' and y.role <> 'admin' and coalesce(y.email, '') <> ''
     order by (y.role = 'employee') desc, y.enroll limit 1;
    select y.* into a from public.employees y
     where y.active and y.role = 'admin' and coalesce(y.email, '') <> '' order by y.enroll limit 1;

    select k.code, t.target into v_k, v_t
      from public.kpi_defs k join public.kpi_targets t on t.enroll = k.enroll and t.code = k.code
     where k.enroll = e.enroll and k.active and not k.is_revenue and k.direction <> 'Min' and t.month = v_m and t.target > 0
     order by k.sort_order nulls last, k.code limit 1;

    -- an SBU typed by one person, with a reviewer
    select g.sbu into v_sbu
      from (select rr.sbu, count(*) filter (where rr.role = 'enter') as en, count(*) filter (where rr.role = 'pair') as pr,
                   count(*) filter (where rr.role = 'review') as rw
              from public.kpi_revenue_roles rr join public.kpi_revenue_sbus b on b.sbu = rr.sbu and b.active
             group by rr.sbu) g
     where g.en = 1 and g.pr = 0 and g.rw >= 1
       and exists (select 1 from public.kpi_revenue_roles rr join public.employees y on y.enroll = rr.enroll and y.active and coalesce(y.email, '') <> ''
                     join public.kpi_defs k on k.enroll = rr.enroll and k.active and k.is_revenue
                    where rr.sbu = g.sbu and rr.role = 'enter'
                      and not exists (select 1 from public.kpi_reports q where q.enroll = rr.enroll and q.month = v_m))
     order by g.sbu limit 1;
    if v_sbu is not null then
      select y.* into r from public.kpi_revenue_roles rr join public.employees y on y.enroll = rr.enroll
       where rr.sbu = v_sbu and rr.role = 'enter' limit 1;
      select k.code into v_rk from public.kpi_defs k where k.enroll = r.enroll and k.active and k.is_revenue limit 1;
      select y.* into rv from public.kpi_revenue_roles rr join public.employees y on y.enroll = rr.enroll and y.active and coalesce(y.email, '') <> ''
       where rr.sbu = v_sbu and rr.role = 'review' and rr.enroll <> r.enroll order by rr.position limit 1;
      select y.* into sm from app.kpi_revenue_roles(v_m) x join public.employees y on y.enroll = x.enroll and y.active and coalesce(y.email, '') <> ''
       where x.kind = 'sum' and v_sbu = any (x.sbus) and y.enroll not in (e.enroll, r.enroll) order by y.enroll limit 1;
    end if;

    mail := jsonb_build_object('Employee', e.email, 'Supervisor', s.email, 'Colleague', o.email, 'SP member', p.email, 'Admin', a.email,
                               'Outsider', 'role.test.nobody@akijresource.com',
                               'Revenue typist', r.email, 'Revenue reviewer', rv.email, 'Revenue sum', sm.email);
    v_entry := jsonb_build_array(jsonb_build_object('code', v_k, 'ach', v_t::text, 'plans', jsonb_build_array('', '', ''),
                 'acts', jsonb_build_array(jsonb_build_object('adate', v_m::text, 'edate', '', 'act', 'ROLE TEST - rolled back', 'evid', 'https://example.com/role-test'))));
    tok := jsonb_build_object(
      'E', e.enroll, 'S', s.enroll, 'O', o.enroll, 'K', v_k, 'T', v_t::text,
      'M', v_m::text, 'MP', (v_m - interval '1 month')::date::text, 'MO', (v_m - interval '2 month')::date::text, 'MN', (v_m + interval '1 month')::date::text,
      'PRE', least(28, extract(day from v_today)::int + 1)::text,
      'BEFORE', (app.kpi_first_month() - interval '1 month')::date::text,
      'ENTRY', quote_literal(v_entry::text) || '::jsonb',
      'BADLINK', quote_literal(jsonb_set(v_entry, '{0,acts,0,evid}', '"not a link"')::text) || '::jsonb',
      'NOTMINE', quote_literal(jsonb_set(v_entry, '{0,code}', '"ZZ-T99"')::text) || '::jsonb',
      'ITEMS', quote_literal(jsonb_build_array(jsonb_build_object('code', v_k, 'name', 'role test', 'unit', '', 'target', v_t::text, 'actual', v_t::text))::text) || '::jsonb',
      'FIELDS', quote_literal(jsonb_build_object('ach', (v_t / 2)::text, 'plans', jsonb_build_array(null, null, null), 'acts', v_entry->0->'acts', 'check', '', 'remark', 'role test')::text) || '::jsonb');
    if r.enroll is not null then
      tok := tok || jsonb_build_object('R', r.enroll, 'RK', v_rk,
        'RENTRY', quote_literal(jsonb_build_array(jsonb_build_object('code', v_rk, 'ach', '5', 'plans', jsonb_build_array('', '', ''), 'acts', v_entry->0->'acts'))::text) || '::jsonb',
        'RENTRY2', quote_literal(jsonb_build_array(jsonb_build_object('code', v_rk, 'ach', '7', 'plans', jsonb_build_array('', '', ''), 'acts', v_entry->0->'acts'))::text) || '::jsonb',
        'REVIEW', quote_literal(jsonb_build_array(jsonb_build_object('key', r.enroll || '|' || v_rk || '|' || to_char(v_m, 'YYYY-MM'), 'ach', '6', 'lock', true))::text) || '::jsonb');
      if sm.enroll is not null then
        tok := tok || jsonb_build_object('SM', sm.enroll,
          'SMENTRY', quote_literal(jsonb_build_array(jsonb_build_object('code', (select k.code from public.kpi_defs k where k.enroll = sm.enroll and k.active and k.is_revenue limit 1),
                       'ach', '1', 'plans', jsonb_build_array('', '', ''), 'acts', v_entry->0->'acts'))::text) || '::jsonb');
      end if;
    end if;

    res := res || jsonb_build_array(jsonb_build_object('n', 0, 'at', to_char(clock_timestamp() at time zone 'Asia/Dhaka', 'DD Mon YYYY HH24:MI:SS.MS'), 'who', 'Setup', 'check', 'People used (Enroll IDs), KPI and month',
      'expect', 'info', 'got', 'Employee ' || e.enroll || ', Supervisor ' || coalesce(s.enroll, '-') || ', Colleague ' || coalesce(o.enroll, '-')
        || ', SP member ' || coalesce(p.enroll || ' (' || p.role || ')', '-') || ', Admin ' || coalesce(a.enroll, '-')
        || ', Revenue ' || coalesce(v_sbu || ': typist ' || r.enroll || ', reviewer ' || coalesce(rv.enroll, '-') || ', sum ' || coalesce(sm.enroll, '-'), '-')
        || '; KPI ' || v_k || ' target ' || v_t::text || '; month ' || to_char(v_m, 'Mon YYYY')));

    -- ---------- the steps: who, what is checked, expected, one SELECT that returns one value ----------
    -- expected: refuse (must raise an error) | ok (must not) | blocked (error or 0 rows) | n>0 | eq:<value> | info | keep:<NAME> (remember the value)
    steps := array[
      -- before the month opens
      array['Setup', 'Move the opening day so this month is NOT open yet', 'ok',
            $q$with u as (update public.kpi_settings set report_open_day = <<PRE>>, lock_previous_month = true where id = 1 returning report_open_day) select report_open_day::text from u$q$],
      array['Employee', 'Report this month before it opens', 'refuse', $q$select public.kpi_report_save('<<M>>', <<ENTRY>>)::text$q$],
      array['Employee', 'Send this month for approval before it opens', 'refuse', $q$select public.kpi_report_submit('<<M>>', <<ITEMS>>)::text$q$],
      array['Employee', 'Report LAST month while it is still the open one', 'info', $q$select public.kpi_report_save('<<MP>>', <<ENTRY>>)::text$q$],
      array['Employee', 'Report a month that ended two months ago', 'refuse', $q$select public.kpi_report_save('<<MO>>', <<ENTRY>>)::text$q$],
      array['Employee', 'Report the month before KPIs began', 'refuse', $q$select public.kpi_report_save('<<BEFORE>>', <<ENTRY>>)::text$q$],
      array['Admin', 'Report the month before KPIs began', 'refuse', $q$select public.kpi_report_save('<<BEFORE>>', <<ENTRY>>)::text$q$],
      -- the month is open
      array['Setup', 'Move the opening day so this month IS open', 'ok',
            $q$with d as (delete from public.kpi_reports where enroll = '<<E>>'), u as (update public.kpi_settings set report_open_day = 1 where id = 1 returning report_open_day) select report_open_day::text from u$q$],
      array['Employee', 'Reads own KPIs', 'n>0', $q$select count(*)::text from public.kpi_defs where enroll = '<<E>>'$q$],
      array['Employee', 'Reads other people''s KPIs', 'eq:0', $q$select count(*)::text from public.kpi_defs where enroll <> '<<E>>'$q$],
      array['Employee', 'Reads other people''s targets', 'eq:0', $q$select count(*)::text from public.kpi_targets where enroll <> '<<E>>'$q$],
      array['Employee', 'Reports this month (achievement = target)', 'eq:1', $q$select public.kpi_report_save('<<M>>', <<ENTRY>>)::text$q$],
      array['Setup', 'The database scored it at 100%', 'eq:1.00', $q$select round(counted_pct, 2)::text from public.kpi_reports where enroll = '<<E>>' and code = '<<K>>' and month = '<<M>>'$q$],
      array['Employee', 'Sends it for approval', 'eq:1', $q$select public.kpi_report_submit('<<M>>', <<ITEMS>>)::text$q$],
      array['Setup', 'Remember the approval request', 'keep:AID', $q$select id from public.kpi_approvals where enroll = '<<E>>' and month = '<<M>>' and kpi_code = '<<K>>'$q$],
      array['Setup', 'Remember the report', 'keep:RID', $q$select id::text from public.kpi_reports where enroll = '<<E>>' and month = '<<M>>' and code = '<<K>>'$q$],
      array['Setup', 'The request went to the employee''s supervisor', 'eq:<<S>>', $q$select approver_enroll from public.kpi_approvals where id = '<<AID>>'$q$],
      array['Employee', 'Reports next month', 'refuse', $q$select public.kpi_report_save('<<MN>>', <<ENTRY>>)::text$q$],
      array['Employee', 'Reports last month (ended, lock on)', 'refuse', $q$select public.kpi_report_save('<<MP>>', <<ENTRY>>)::text$q$],
      array['Employee', 'Reports a KPI that is not theirs', 'refuse', $q$select public.kpi_report_save('<<M>>', <<NOTMINE>>)::text$q$],
      array['Employee', 'Reports with a bad evidence link', 'refuse', $q$select public.kpi_report_save('<<M>>', <<BADLINK>>)::text$q$],
      array['Employee', 'Writes a report row directly', 'blocked', $q$with x as (insert into public.kpi_reports (enroll, code, month, achievement) values ('<<E>>', 'ZZ-T99', '<<M>>', 1) returning 1) select count(*)::text from x$q$],
      array['Employee', 'Changes own achievement directly', 'blocked', $q$with x as (update public.kpi_reports set achievement = 999 where enroll = '<<E>>' returning 1) select count(*)::text from x$q$],
      array['Employee', 'Deletes own report directly', 'blocked', $q$with x as (delete from public.kpi_reports where enroll = '<<E>>' returning 1) select count(*)::text from x$q$],
      array['Employee', 'Marks own request approved directly', 'blocked', $q$with x as (update public.kpi_approvals set status = 'approved' where id = '<<AID>>' returning 1) select count(*)::text from x$q$],
      array['Employee', 'Approves own request', 'eq:0', $q$select public.kpi_approval_decide(array['<<AID>>'], 'approved', null)::text$q$],
      array['Employee', 'Locks the month', 'refuse', $q$select public.kpi_month_lock('<<M>>')::text$q$],
      array['Employee', 'Admin: edit a report', 'refuse', $q$select public.kpi_report_admin_edit('<<RID>>'::uuid, <<FIELDS>>)::text$q$],
      array['Employee', 'Admin: delete a report', 'refuse', $q$select public.kpi_report_admin_delete('<<RID>>'::uuid)::text$q$],
      array['Employee', 'Admin: change someone''s KPIs', 'refuse', $q$select public.kpi_defs_admin_save('<<E>>', 'x', 'x', '[]'::jsonb, array[]::text[], null, '')::text$q$],
      array['Employee', 'Admin: change revenue roles', 'refuse', $q$select public.kpi_revenue_roles_save('[]'::jsonb)::text$q$],
      array['Employee', 'Admin: change KPI settings', 'refuse', $q$select public.kpi_settings_save(1, false)::text$q$],
      array['Employee', 'Admin: change the opening day', 'refuse', $q$select public.kpi_report_day_set(1)::text$q$],
      array['Employee', 'Admin: switch back to the sheet', 'refuse', $q$select public.kpi_source_set('sheet')::text$q$],
      array['Employee', 'Rates a colleague', 'refuse', $q$select public.kpi_assessment_save('<<O>>', '<<M>>', '{"quality":5,"ownership":5,"collaboration":5,"communication":5,"initiative":5}'::jsonb, null)::text$q$],
      -- a colleague
      array['Colleague', 'Reads the employee''s report', 'eq:0', $q$select count(*)::text from public.kpi_reports where enroll = '<<E>>'$q$],
      array['Colleague', 'Reads the employee''s approval request', 'eq:0', $q$select count(*)::text from public.kpi_approvals where enroll = '<<E>>'$q$],
      array['Colleague', 'Has the request in their queue', 'eq:0', $q$select count(*)::text from public.kpi_queue() where id = '<<AID>>'$q$],
      array['Colleague', 'Approves the employee''s request', 'eq:0', $q$select public.kpi_approval_decide(array['<<AID>>'], 'approved', null)::text$q$],
      array['Colleague', 'Rates the employee', 'refuse', $q$select public.kpi_assessment_save('<<E>>', '<<M>>', '{"quality":5,"ownership":5,"collaboration":5,"communication":5,"initiative":5}'::jsonb, null)::text$q$],
      -- an outsider
      array['Outsider', 'Reports a KPI', 'refuse', $q$select public.kpi_report_save('<<M>>', <<ENTRY>>)::text$q$],
      array['Outsider', 'Reads KPI reports', 'eq:0', $q$select count(*)::text from public.kpi_reports$q$],
      array['Outsider', 'Reads KPIs', 'eq:0', $q$select count(*)::text from public.kpi_defs$q$],
      array['Outsider', 'Reads targets', 'eq:0', $q$select count(*)::text from public.kpi_targets$q$],
      array['Outsider', 'Reads approval requests', 'eq:0', $q$select count(*)::text from public.kpi_approvals$q$],
      array['Outsider', 'Reads supervisor ratings', 'eq:0', $q$select count(*)::text from public.kpi_assessments$q$],
      array['Outsider', 'Reads the revenue roles', 'eq:0', $q$select count(*)::text from public.kpi_revenue_roles$q$],
      array['Outsider', 'Approves the employee''s request', 'eq:0', $q$select public.kpi_approval_decide(array['<<AID>>'], 'approved', null)::text$q$],
      -- the supervisor
      array['Supervisor', 'Reads the employee''s report', 'eq:1', $q$select count(*)::text from public.kpi_reports where enroll = '<<E>>'$q$],
      array['Supervisor', 'Has the request in their queue', 'eq:1', $q$select count(*)::text from public.kpi_queue() where id = '<<AID>>'$q$],
      array['Supervisor', 'Changes the employee''s figure directly', 'blocked', $q$with x as (update public.kpi_reports set achievement = 999 where enroll = '<<E>>' returning 1) select count(*)::text from x$q$],
      array['Supervisor', 'Sends it back without saying why', 'refuse', $q$select public.kpi_approval_decide(array['<<AID>>'], 'revision', '')::text$q$],
      array['Supervisor', 'Sends it back with a note', 'eq:1', $q$select public.kpi_approval_decide(array['<<AID>>'], 'revision', 'role test: please check')::text$q$],
      array['Employee', 'Sees it was sent back', 'eq:revision', $q$select status from public.kpi_approvals where id = '<<AID>>'$q$],
      array['Employee', 'Reports again', 'eq:1', $q$select public.kpi_report_save('<<M>>', <<ENTRY>>)::text$q$],
      array['Employee', 'Sends it again', 'eq:1', $q$select public.kpi_report_submit('<<M>>', <<ITEMS>>)::text$q$],
      array['Supervisor', 'Approves', 'eq:1', $q$select public.kpi_approval_decide(array['<<AID>>'], 'approved', null)::text$q$],
      array['Supervisor', 'Rates the employee (5 x 4 = 0.8)', 'eq:0.800', $q$select public.kpi_assessment_save('<<E>>', '<<M>>', '{"quality":4,"ownership":4,"collaboration":4,"communication":4,"initiative":4}'::jsonb, 'role test')::text$q$],
      array['Supervisor', 'Rates themself', 'refuse', $q$select public.kpi_assessment_save('<<S>>', '<<M>>', '{"quality":5,"ownership":5,"collaboration":5,"communication":5,"initiative":5}'::jsonb, null)::text$q$],
      array['Supervisor', 'Locks the month', 'refuse', $q$select public.kpi_month_lock('<<M>>')::text$q$],
      array['Supervisor', 'Admin: delete the report', 'refuse', $q$select public.kpi_report_admin_delete('<<RID>>'::uuid)::text$q$],
      -- Strategic Planning
      array['SP member', 'Reads the employee''s report (how many they can see)', 'info', $q$select count(*)::text from public.kpi_reports where enroll = '<<E>>'$q$],
      array['SP member', 'Reads the employee''s approval request (how many)', 'info', $q$select count(*)::text from public.kpi_approvals where enroll = '<<E>>'$q$],
      array['SP member', 'Locks the month', 'n>0', $q$select public.kpi_month_lock('<<M>>')::text$q$],
      array['Employee', 'Reports after the month is locked', 'refuse', $q$select public.kpi_report_save('<<M>>', <<ENTRY>>)::text$q$],
      array['Supervisor', 'Rates after the month is locked', 'refuse', $q$select public.kpi_assessment_save('<<E>>', '<<M>>', '{"quality":5,"ownership":5,"collaboration":5,"communication":5,"initiative":5}'::jsonb, null)::text$q$],
      array['SP member', 'Reopens without a reason', 'refuse', $q$select public.kpi_approval_reopen(array['<<AID>>'], '')::text$q$],
      array['SP member', 'Reopens with a reason', 'eq:1', $q$select public.kpi_approval_reopen(array['<<AID>>'], 'role test')::text$q$],
      array['SP member', 'Admin: change KPI settings', 'refuse', $q$select public.kpi_settings_save(1, false)::text$q$],
      array['SP member', 'Admin: delete the report', 'refuse', $q$select public.kpi_report_admin_delete('<<RID>>'::uuid)::text$q$],
      -- revenue roll-up
      array['Revenue typist', 'Types the SBU''s revenue (5)', 'eq:1', $q$select public.kpi_report_save('<<M>>', <<RENTRY>>)::text$q$],
      array['Setup', 'Automatic revenue rows were written', 'n>0', $q$select count(*)::text from public.kpi_reports where month = '<<M>>' and auto$q$],
      array['Setup', 'The person who adds up SBUs got at least 5', 'eq:true', $q$select (achievement >= 5)::text from public.kpi_reports r join public.kpi_defs k on k.enroll = r.enroll and k.code = r.code and k.is_revenue where r.enroll = '<<SM>>' and r.month = '<<M>>' and r.auto$q$],
      array['Revenue sum', 'Types their own revenue figure (it is automatic)', 'refuse', $q$select public.kpi_report_save('<<M>>', <<SMENTRY>>)::text$q$],
      array['Employee', 'Corrects the SBU''s revenue (not a reviewer)', 'refuse', $q$select public.kpi_revenue_review('<<M>>', <<REVIEW>>)::text$q$],
      array['Revenue reviewer', 'Corrects it to 6 and locks it', 'eq:1', $q$select public.kpi_revenue_review('<<M>>', <<REVIEW>>)::text$q$],
      array['Setup', 'The figure is 6 and locked', 'eq:true', $q$select (achievement = 6 and locked)::text from public.kpi_reports where enroll = '<<R>>' and code = '<<RK>>' and month = '<<M>>'$q$],
      array['Revenue typist', 'Types again after the lock (7)', 'refuse', $q$select public.kpi_report_save('<<M>>', <<RENTRY2>>)::text$q$],
      array['Setup', 'The person who adds up SBUs now has at least 6', 'eq:true', $q$select (achievement >= 6)::text from public.kpi_reports r join public.kpi_defs k on k.enroll = r.enroll and k.code = r.code and k.is_revenue where r.enroll = '<<SM>>' and r.month = '<<M>>' and r.auto$q$],
      -- the admin
      array['Admin', 'Reads everyone''s reports', 'n>0', $q$select count(*)::text from public.kpi_reports$q$],
      array['Admin', 'Edits the employee''s report (half the target)', 'ok', $q$select public.kpi_report_admin_edit('<<RID>>'::uuid, <<FIELDS>>)::text$q$],
      array['Setup', 'The edit was saved and scored at 50%', 'eq:0.50', $q$select round(counted_pct, 2)::text from public.kpi_reports where id = '<<RID>>'::uuid$q$],
      array['Admin', 'Deletes the employee''s report', 'ok', $q$select public.kpi_report_admin_delete('<<RID>>'::uuid)::text$q$],
      array['Setup', 'The report is gone', 'eq:0', $q$select count(*)::text from public.kpi_reports where id = '<<RID>>'::uuid$q$],
      array['Setup', 'The employee''s automatic revenue row is still there', 'info', $q$select count(*)::text from public.kpi_reports where enroll = '<<E>>' and month = '<<M>>' and auto$q$],
      array['Setup', 'Its approval request is gone too', 'eq:0', $q$select count(*)::text from public.kpi_approvals where enroll = '<<E>>' and month = '<<M>>'$q$],
      array['Admin', 'Changes the opening day', 'ok', $q$select public.kpi_report_day_set(27)::text$q$],
      array['Admin', 'Changes KPI settings', 'ok', $q$select public.kpi_settings_save(1, true)::text$q$]
    ];

    for i in 1 .. array_length(steps, 1) loop
      v_who := steps[i][1]; v_exp := steps[i][3]; v_sql := steps[i][4];
      for v_key, v_val in select * from jsonb_each_text(tok) loop
        v_sql := replace(v_sql, '<<' || v_key || '>>', v_val);
        v_exp := replace(v_exp, '<<' || v_key || '>>', v_val);
      end loop;
      n := n + 1;
      if v_sql ~ '<<[A-Z0-9]+>>' or (v_who <> 'Setup' and coalesce(mail->>v_who, '') = '') then
        v_got := 'SKIPPED: nobody on the team list fits this part';
      else
        begin
          if v_who <> 'Setup' then
            perform set_config('request.jwt.claims', jsonb_build_object('email', lower(mail->>v_who), 'role', 'authenticated')::text, true);
            execute 'set local role authenticated';
          end if;
          execute v_sql into v_got;
          execute 'reset role';
          perform set_config('request.jwt.claims', '', true);
          v_got := coalesce(v_got, '(nothing)');
        exception when others then
          v_got := 'REFUSED: ' || sqlerrm;
          execute 'reset role';
          perform set_config('request.jwt.claims', '', true);
        end;
      end if;
      if v_exp like 'keep:%' and v_got not like 'REFUSED:%' and v_got not like 'SKIPPED:%' and v_got <> '(nothing)' then
        tok := tok || jsonb_build_object(substr(v_exp, 6), v_got);
      end if;
      res := res || jsonb_build_array(jsonb_build_object('n', n, 'who', v_who, 'check', steps[i][2], 'expect', v_exp, 'got', v_got,
        'at', to_char(clock_timestamp() at time zone 'Asia/Dhaka', 'DD Mon YYYY HH24:MI:SS.MS')));
    end loop;

    raise exception 'kpi_role_test_done';
  exception when others then
    -- everything the steps did is rolled back here; only the list of results (a variable) is kept
    if sqlerrm <> 'kpi_role_test_done' then v_fatal := sqlerrm; end if;
  end;
  execute 'reset role';

  if v_fatal <> '' then
    insert into kpi_role_test values (-1, '', 'Setup', 'The test could not run', 'ok', v_fatal, 'FAIL');
  end if;
  insert into kpi_role_test
  select (x->>'n')::int, x->>'at', x->>'who', x->>'check',
         case when x->>'expect' like 'keep:%' then 'ok' else x->>'expect' end,
         left(x->>'got', 160),
         case
           when x->>'got' like 'SKIPPED:%' then 'SKIP'
           when x->>'expect' = 'info' then 'INFO'
           when x->>'expect' = 'refuse' then case when x->>'got' like 'REFUSED:%' then 'PASS' else 'FAIL' end
           when x->>'expect' = 'ok' or x->>'expect' like 'keep:%' then case when x->>'got' like 'REFUSED:%' or x->>'got' = '(nothing)' and x->>'expect' like 'keep:%' then 'FAIL' else 'PASS' end
           when x->>'expect' = 'blocked' then case when x->>'got' like 'REFUSED:%' or x->>'got' = '0' then 'PASS' else 'FAIL' end
           when x->>'expect' = 'n>0' then case when x->>'got' ~ '^[0-9]+$' and (x->>'got')::int > 0 then 'PASS' else 'FAIL' end
           when x->>'expect' like 'eq:%' then case when x->>'got' = substr(x->>'expect', 4) then 'PASS' else 'FAIL' end
           else 'FAIL' end
    from jsonb_array_elements(res) x;
end $do$;

-- Nothing was changed: these counts are the real tables after the test.
select n, at_time, who, check_name, expected, got, result from kpi_role_test
union all
select 9999, to_char(clock_timestamp() at time zone 'Asia/Dhaka', 'DD Mon YYYY HH24:MI:SS.MS'), 'Summary', 'PASS / FAIL / INFO / SKIP', '',
       (select (count(*) filter (where result = 'PASS'))::text || ' / ' || (count(*) filter (where result = 'FAIL'))::text || ' / '
             || (count(*) filter (where result = 'INFO'))::text || ' / ' || (count(*) filter (where result = 'SKIP'))::text from kpi_role_test)
       || '; reports in the table now: ' || (select count(*)::text from public.kpi_reports)
       || ', opening day now: ' || (select report_open_day::text from public.kpi_settings where id = 1), ''
order by n;
