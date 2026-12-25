/* Turns the Google Sheet's "KPI List" tab (downloaded as CSV) into an import file for Supabase.

   node tools/kpi_list_to_sql.js "<KPI List.csv>" "<out.sql>" ["<exact values.txt>"]

   A CSV carries numbers as the sheet shows them, so 4.5% arrives as 0.05. The optional third file gives the
   sheet's exact numbers for the rows where that matters: enroll|code|weight|target|target|... joined by ';',
   targets in the same order as the file's Target columns.

   The import file fills public.kpi_defs and public.kpi_targets (supabase/kpi_catalog.sql). It only adds
   and updates rows, so it is safe to run again after the sheet changes. It holds people's names and
   targets: keep it out of git (supabase/private/ is ignored). */
const fs = require('fs');
const [, , inPath, outPath, exactPath] = process.argv;
if (!inPath || !outPath) { console.error('Usage: node tools/kpi_list_to_sql.js "<KPI List.csv>" "<out.sql>"'); process.exit(1); }

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const warn = [];
const clean = v => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
/* "10%" -> 0.1, "1,200" -> 1200, "" -> null, anything else -> the text itself */
function num(v) {
  const s = clean(v).replace(/,/g, '');
  if (s === '') return null;
  const pct = /%$/.test(s), n = s.replace(/\s*%$/, '');
  if (n === '' || isNaN(n)) return clean(v);
  return pct ? Math.round(+n * 1e6) / 1e8 : +n;
}
const lit = v => v == null ? 'null' : "'" + String(v).replace(/'/g, "''") + "'";

const rows = parseCsv(fs.readFileSync(inPath, 'utf8'));
const hAt = rows.findIndex(r => r.some(c => clean(c) === 'Enroll') && r.some(c => clean(c) === 'KPI Code'));
if (hAt < 0) { console.error('This file has no "Enroll" and "KPI Code" headers. Download the "KPI List" tab.'); process.exit(1); }
const h = rows[hAt].map(clean), col = name => h.indexOf(name);
const c = { enroll: col('Enroll'), emp: col('Employee'), wing: col('Wing'), code: col('KPI Code'), name: col('KPI Name'), freq: col('Frequency'),
  wt: col('Weight'), uom: col('UoM'), dir: col('Direction'), tdef: col('Target Definition'), desc: col('KPI Description'), measure: col('How Measured'),
  evreq: col('Evidence Required'), persp: col('BSC Perspective'), charter: col('KPI Charter'), driver: col('KPI Driver') };
['enroll', 'emp', 'code', 'name', 'wt'].forEach(k => { if (c[k] < 0) { console.error('Column missing in the file: ' + k); process.exit(1); } });
const tcols = [];
h.forEach((x, i) => {
  const m = /^Target\s+([A-Za-z]{3})[-\s](\d{2,4})$/.exec(x);
  if (m && MON.indexOf(m[1]) >= 0) { let y = +m[2]; if (y < 100) y += 2000; tcols.push({ i, month: y + '-' + String(MON.indexOf(m[1]) + 1).padStart(2, '0') + '-01' }); }
});

const defs = new Map(), targets = [];
rows.slice(hAt + 1).forEach((r, n) => {
  const g = i => i >= 0 ? clean(r[i]) : '';
  const emp = g(c.emp), code = g(c.code), enroll = g(c.enroll), line = hAt + n + 2;
  if (!emp || !code) return;
  if (!/^\d{3,8}$/.test(enroll)) { warn.push('Row ' + line + ' (' + emp + ' ' + code + '): Enroll "' + enroll + '" is not a number, row skipped'); return; }
  let wt = num(r[c.wt]);
  if (typeof wt !== 'number') { if (wt !== null) warn.push('Row ' + line + ' (' + emp + ' ' + code + '): weight "' + wt + '" is not a number, left empty'); wt = null; }
  else if (wt > 1) { warn.push('Row ' + line + ' (' + emp + ' ' + code + '): weight ' + wt + ' read as ' + wt + '%'); wt = wt / 100; }
  const key = enroll + '|' + code.toUpperCase();
  if (defs.has(key)) warn.push('Row ' + line + ': ' + emp + ' has ' + code + ' twice; the later row is used');
  const uom = g(c.uom);
  defs.set(key, { order: n + 1, enroll, emp, wing: g(c.wing), code, name: g(c.name), freq: g(c.freq) || 'Monthly', wt, uom,
    dir: /^min/i.test(g(c.dir)) ? 'Min' : 'Max', tdef: g(c.tdef), desc: g(c.desc), measure: g(c.measure), evreq: g(c.evreq),
    persp: g(c.persp), charter: g(c.charter), driver: g(c.driver), t: tcols.map(tc => {
      const v = num(r[tc.i]);
      /* a % KPI's target may come as "10%" or as the fraction the sheet stores (0.10): both end up as 0.1 */
      return { month: tc.month, v };
    }) });
});

let exactN = 0;
if (exactPath) fs.readFileSync(exactPath, 'utf8').split(';').map(x => x.trim()).filter(Boolean).forEach(x => {
  const p = x.split('|'), d = defs.get(p[0] + '|' + String(p[1]).toUpperCase());
  if (!d) { warn.push('Exact values: ' + p[0] + ' ' + p[1] + ' is not in the file'); return; }
  const near = (a, b) => a == null || Math.abs(a - b) <= 0.0051;   /* an exact value must round to what the CSV showed */
  const wt = p[2] === '' ? null : +p[2];
  if (wt != null && !near(d.wt, wt)) { warn.push('Exact values: ' + p[0] + ' ' + p[1] + ' weight ' + wt + ' does not match the file (' + d.wt + ')'); return; }
  if (wt != null) d.wt = wt;
  d.t.forEach((t, i) => { const v = p[3 + i]; if (v === undefined || v === '') return; if (typeof t.v === 'number' && !near(t.v, +v)) { warn.push('Exact values: ' + p[0] + ' ' + p[1] + ' ' + t.month.slice(0, 7) + ' ' + v + ' does not match the file (' + t.v + ')'); return; } t.v = +v; });
  exactN++;
});
const list = [...defs.values()];
list.forEach(d => d.t.forEach(t => { if (t.v !== null) targets.push({ enroll: d.enroll, code: d.code, month: t.month, target: typeof t.v === 'number' ? t.v : null, note: typeof t.v === 'number' ? null : t.v }); }));
const textTargets = targets.filter(t => t.note !== null).length;
const sums = {}; list.forEach(d => { const s = sums[d.enroll] = sums[d.enroll] || { emp: d.emp, w: 0 }; s.w += d.wt || 0; });
const off = Object.keys(sums).filter(e => Math.abs(sums[e].w - 1) > 0.005);

const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
let sql = `-- KPI catalog import, built from the sheet's "KPI List" tab by tools/kpi_list_to_sql.js.
-- ${list.length} KPIs for ${Object.keys(sums).length} people, ${targets.length} monthly targets.
-- Run after supabase/kpi_catalog.sql and supabase/kpi_reports.sql (which adds the form order). It adds and updates rows; it deletes nothing. Safe to run again.
begin;
alter table public.kpi_defs    disable trigger kpi_defs_audit;
alter table public.kpi_targets disable trigger kpi_targets_audit;
`;
chunk(list, 100).forEach(part => {
  sql += `
insert into public.kpi_defs (enroll, emp_name, wing, code, name, frequency, weight, uom, direction, target_def, description, how_measured, evidence_required, bsc_perspective, kpi_charter, kpi_driver, source, sort_order)
values
${part.map(d => '  (' + [lit(d.enroll), lit(d.emp), lit(d.wing), lit(d.code), lit(d.name), lit(d.freq), d.wt == null ? 'null' : d.wt, lit(d.uom), lit(d.dir), lit(d.tdef), lit(d.desc), lit(d.measure), lit(d.evreq), lit(d.persp), lit(d.charter), lit(d.driver), "'sheet'", d.order].join(', ') + ')').join(',\n')}
on conflict (enroll, code) do update set
  emp_name = excluded.emp_name, wing = excluded.wing, name = excluded.name, frequency = excluded.frequency, weight = excluded.weight,
  uom = excluded.uom, direction = excluded.direction, target_def = excluded.target_def, description = excluded.description,
  how_measured = excluded.how_measured, evidence_required = excluded.evidence_required, bsc_perspective = excluded.bsc_perspective,
  kpi_charter = excluded.kpi_charter, kpi_driver = excluded.kpi_driver, sort_order = excluded.sort_order, active = true, updated_at = now();
`;
});
chunk(targets, 500).forEach(part => {
  sql += `
insert into public.kpi_targets (enroll, code, month, target, target_note)
values
${part.map(t => '  (' + [lit(t.enroll), lit(t.code), lit(t.month), t.target == null ? 'null' : t.target, lit(t.note)].join(', ') + ')').join(',\n')}
on conflict (enroll, code, month) do update set target = excluded.target, target_note = excluded.target_note, updated_at = now();
`;
});
sql += `
alter table public.kpi_defs    enable trigger kpi_defs_audit;
alter table public.kpi_targets enable trigger kpi_targets_audit;
commit;

-- Check: what was imported, and anything that needs a look
select 'KPIs' as item, count(*)::text as detail from public.kpi_defs
union all select 'People', count(distinct enroll)::text from public.kpi_defs
union all select 'Targets', count(*)::text from public.kpi_targets
union all select 'People whose weights do not total 100%', count(*)::text from (select enroll from public.kpi_defs where active group by enroll having abs(sum(coalesce(weight, 0)) - 1) > 0.005) x
union all select 'People not on the MMS team list', count(*)::text from (select distinct d.enroll from public.kpi_defs d where not exists (select 1 from public.employees e where e.enroll = d.enroll)) y;
`;
fs.mkdirSync(require('path').dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, sql);

console.log('KPIs: ' + list.length + ' | people: ' + Object.keys(sums).length + ' | targets: ' + targets.length + ' (months: ' + tcols.map(t => t.month.slice(0, 7)).join(', ') + ')');
console.log('Targets that are text, not numbers: ' + textTargets + ' | KPIs given exact values: ' + exactN);
console.log('People whose weights do not total 100%: ' + off.length + (off.length ? ' -> ' + off.map(e => e + ' ' + Math.round(sums[e].w * 1000) / 10 + '%').join(', ') : ''));
console.log('Warnings: ' + warn.length); warn.slice(0, 40).forEach(w => console.log('  ' + w));
console.log('Import file size: ' + Math.round(sql.length / 1024) + ' KB');
