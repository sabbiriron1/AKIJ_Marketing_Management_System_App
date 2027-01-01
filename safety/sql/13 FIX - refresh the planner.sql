-- FIX (harmless). After a large import, or when everything became slow without a reason. No data is changed.
-- It lets the database count its tables again, so it chooses the fast way to read them.
analyze;
select 'Done' as result;
