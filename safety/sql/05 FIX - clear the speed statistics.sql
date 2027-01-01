-- FIX (harmless). After a repair, clear the old statistics, wait an hour of normal work, then run file 04 again.
-- Only the speed measurements are cleared. No MMS data is touched.
select extensions.pg_stat_statements_reset() is not null as cleared;
