/* node tools/make_safety_sql.js — writes "safety/sql/08 FIX - fast lists again.sql" from the real files, so the two never differ.
   node tools/make_safety_sql.js check — only says whether it is up to date. */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const parts = ['bell_speed.sql', 'revenue_speed.sql'], out = path.join(root, 'safety/sql/08 FIX - fast lists again.sql');
const body = f => fs.readFileSync(path.join(root, 'supabase', f), 'utf8').replace(/\r/g, '').replace(/\n-- Check: [\s\S]*$/, '\n');
const text = `-- FIX. Run when the health check says "Slow version found", or after an older SQL file was run again.
-- It puts the fast versions of five lists back. No data is changed and the access rules stay the same. Safe to run twice.
-- Made by tools/make_safety_sql.js from ${parts.join(' and ')}. Change those files, not this one.

${parts.map(body).join('\n')}
-- Check: five rows, all "fast".
select proname as list, case when prosrc like '%me as materialized%' then 'fast' else 'SLOW' end as version from pg_proc
 where pronamespace = 'public'::regnamespace and proname in ('kpi_queue', 'kpi_revision_watch', 'showcause_list', 'mlr_status', 'mlr_kpi') order by 1;
`;
const now = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').replace(/\r/g, '') : '';
if (process.argv[2] === 'check') { console.log(now === text ? 'up to date' : 'OUT OF DATE: run node tools/make_safety_sql.js'); process.exit(now === text ? 0 : 1); }
fs.writeFileSync(out, text); console.log('written');
