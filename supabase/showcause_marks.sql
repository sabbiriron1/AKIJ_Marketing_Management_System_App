-- ===========================================================================
-- Showcause: the sender marks each defence from 1 to 5.
-- Run once in Supabase after showcause_chat.sql. Safe to run twice.
-- The mark is shown to the people who may read the case. It does not change the MMS score;
-- only a rejected or missing defence does that, as before.
-- ===========================================================================
begin;
alter table public.showcause_cases add column if not exists score smallint;
alter table public.showcause_cases drop constraint if exists showcause_cases_score_check;
alter table public.showcause_cases add constraint showcause_cases_score_check check (score between 1 and 5);

-- the version without the mark is replaced, so that only one remains
drop function if exists public.showcause_decide(bigint, boolean, text);
create or replace function public.showcause_decide(p_case bigint, p_approve boolean, p_note text default null, p_score integer default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare c public.showcause_cases; v_by text;
begin
  select * into c from public.showcause_cases where id = p_case for update;
  select created_by into v_by from public.showcauses where id = c.showcause_id;
  if c.id is null or not coalesce(v_by = app.my_enroll() or app.my_role() = 'admin', false) then raise exception 'Only the sender or a System Admin can decide'; end if;
  if c.enroll = app.my_enroll() then raise exception 'You cannot decide on your own showcause'; end if;
  if c.status not in ('replied', 'approved', 'rejected') then raise exception 'There is no defence to decide on yet'; end if;
  if p_approve is null then raise exception 'Choose approve or reject'; end if;
  if p_score is not null and p_score not between 1 and 5 then raise exception 'The mark is from 1 to 5'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Write why you reject the defence'; end if;
  update public.showcause_cases set status = case when p_approve then 'approved' else 'rejected' end, score = coalesce(p_score, score),
         decision_note = nullif(btrim(coalesce(p_note, '')), ''), decided_by = app.my_enroll(), decided_at = now() where id = p_case;
end $$;
revoke all on function public.showcause_decide(bigint, boolean, text, integer) from public, anon;
grant execute on function public.showcause_decide(bigint, boolean, text, integer) to authenticated;
commit;
notify pgrst, 'reload schema';

select 'Showcause marks are ready: defences can be marked from 1 to 5' as result;
