-- FIX. Only if file 06 shows that session_log is large. It removes sign-in time records older than 6 months FOR EVER.
-- Time Tracker reports for those old months will then be empty. Run "2 Daily Backup.bat" first.
-- It changes nothing until you change the last word ROLLBACK to COMMIT.
begin;
delete from public.session_log where signed_in_at < now() - interval '6 months';
select count(*) as records_left, to_char(min(signed_in_at), 'DD Mon YYYY') as oldest_left from public.session_log;
rollback;
