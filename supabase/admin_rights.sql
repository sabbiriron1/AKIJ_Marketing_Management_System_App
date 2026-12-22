-- Run once in the Supabase SQL editor (project akij-mms).
-- 1) System Admins can add, change and remove anything in every register (docs) and every function's operations (fn_ops);
--    Strategic Planning can change every function's operations. Leadership stays view-only.
-- 2) Md. Sabbir Ahmed (566332) becomes a System Admin, signing in as sabbir04@akijresource.com.
begin;
drop policy if exists docs_insert on public.docs;
drop policy if exists docs_update on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (
  app.my_role() = 'admin' or
  (function_key is null and (app.is_steward() or (key = 'martech' and app.my_role() = 'lead')))
  or (function_key is not null and function_key = app.my_fn() and app.my_role() <> 'leadership'));
create policy docs_update on public.docs for update to authenticated
  using (
    app.my_role() = 'admin' or
    (function_key is null and (app.is_steward() or (key = 'martech' and app.my_role() = 'lead')))
    or (function_key is not null and function_key = app.my_fn() and app.my_role() <> 'leadership'))
  with check (
    app.my_role() = 'admin' or
    (function_key is null and (app.is_steward() or (key = 'martech' and app.my_role() = 'lead')))
    or (function_key is not null and function_key = app.my_fn() and app.my_role() <> 'leadership'));

drop policy if exists ops_insert on public.fn_ops;
drop policy if exists ops_update on public.fn_ops;
drop policy if exists ops_delete on public.fn_ops;
create policy ops_insert on public.fn_ops for insert to authenticated with check (
  (fn = app.my_fn() or app.my_fn() = 'sp' or app.my_role() = 'admin') and created_by = app.my_enroll() and app.my_role() <> 'leadership');
create policy ops_update on public.fn_ops for update to authenticated
  using      ((fn = app.my_fn() and (created_by = app.my_enroll() or app.my_role() = 'lead'))
              or (app.my_fn() = 'sp' and app.my_role() <> 'leadership') or app.my_role() = 'admin')
  with check ((fn = app.my_fn() and (created_by = app.my_enroll() or app.my_role() = 'lead'))
              or (app.my_fn() = 'sp' and app.my_role() <> 'leadership') or app.my_role() = 'admin');
create policy ops_delete on public.fn_ops for delete to authenticated using (
  (fn = app.my_fn() and (created_by = app.my_enroll() or app.my_role() = 'lead'))
  or (app.my_fn() = 'sp' and app.my_role() <> 'leadership') or app.my_role() = 'admin');


update public.employees set role = 'admin', email = 'sabbir04@akijresource.com' where enroll = '566332';
commit;

-- Check: every rule below should mention admin.
select tablename, policyname, cmd, coalesce(with_check, qual) like '%admin%' as admin_allowed
from pg_policies where schemaname = 'public' and tablename in ('docs', 'fn_ops') and cmd in ('INSERT', 'UPDATE', 'DELETE') order by 1, 2;
