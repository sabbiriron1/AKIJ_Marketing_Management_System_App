/* =========================================================================
   My KPIs + Admin → KPI Responses — loaded after the main app script.
   Each marketing employee reports their monthly KPI achievement, activities,
   evidence and next-3-month plans. The KPI list, targets, scoring and the
   Marketing-Led Revenue brand roll-up live in the "AR Marketing – Monthly
   Activity Calendar" Google Sheet; its Apps Script web app is the backend.
   Every call carries the person's Supabase sign-in token; the script checks
   it with Supabase and uses the Enroll ID on the MMS team list.
   ========================================================================= */
(function () {
  'use strict';
  const API = 'https://script.google.com/macros/s/AKfycbxGwG2t9eLzC8NbTaJzcwhHJXGbmraPMhZOKQyrRZ87xoRNTLmSiryBxGE0yiNVSCh6/exec';
  const K = window.KPIM = {
    init: null, initErr: '', busy: false, month: '', data: null, loading: false, err: '', draft: null, msg: null, saving: false,
    hist: { data: null, busy: false, err: '', month: '' },
    appr: { month: '', rows: null, err: '' },          /* this person's approval state for K.month (Supabase) */
    team: { rows: null, busy: false, err: '' },        /* reports waiting for this person to approve (Supabase) */
    lock: { month: '', rows: null, busy: false, err: '' },  /* Strategic Planning: every report in a month, to lock or reopen */
    deleg: { rows: null, emps: null, busy: false, err: '' }, /* this approver's delegate, and the people to choose from */
    rev: { rows: null },                                    /* this person's reports sent back for correction (all months) */
    cfg: { yearStart: 1, lockPrev: false, source: 'sheet', hasSource: false, openDay: 27, hasDay: false, firstMonth: '', loaded: false, setup: false, saving: false },   /* KPI settings: set by the System Admin */
    ts: { mode: 'month', key: '', fn: '', busy: false, err: '', rows: null, months: [] },   /* team scores: everyone this person may see */
    ms: { month: '', busy: false, err: '', loaded: false, appr: [], assess: null, team: [], cal: null, setup: false }, /* the full monthly score */
    adm: { rows: null, kpis: [], open: [], checks: [], busy: false, err: '', month: '', fn: '', emp: '', status: '', type: '', q: '' }
  };

  /* ---------- helpers ---------- */
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !!cloud.sb;
  const isPct = u => /%/.test(String(u || ''));
  const pctTxt = v => v == null || v === '' || isNaN(+v) ? '—' : Math.round(+v * 1000) / 10 + '%';
  const unitTxt = u => u && !isPct(u) && String(u).trim() !== '#' ? ' ' + esc(u) : '';
  function refresh(view) { if (ui.view === view) renderView(); }
  /* ---------- KPIs kept in the MMS (Supabase) instead of the Google Sheet ----------
     Answers the same requests as the sheet's service, in the same shapes, so the screens do not change.
     Reading goes through the tables' read rules; a report is saved only by kpi_report_save. */
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const KPI_SBU = { 'AKIJ Agro Feed Ltd.': 'AAFL', 'Akij Property Development Ltd.': 'APDL' };   /* Marketing Led Revenue's name: the KPI lists' name */
  const M = {
    ym: v => String(v || '').slice(0, 7),
    add: (k, n) => { const t = +k.slice(0, 4) * 12 + (+k.slice(5, 7) - 1) + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); },
    label: k => MON3[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4),
    isPct: uom => /%/.test(String(uom || '')),
    fmt: v => v == null || v === '' ? '' : Math.round(+v * 100) / 100,
    /* % KPIs are kept as a fraction (0.1); people see and type whole percentages (10 or 10%) */
    show: (v, uom) => v == null || v === '' ? '' : M.isPct(uom) ? (Math.round(+v * 10000) / 100) + '%' : M.fmt(v),
    read(s, uom, label, errs) {
      s = String(s == null ? '' : s).replace(/,/g, '').trim();
      if (s === '') return null;
      const n = s.replace(/\s*%$/, '').trim();
      if (n === '' || isNaN(n)) { errs.push(label + ': enter a number' + (M.isPct(uom) ? ' such as 10 or 10%' : '')); return null; }
      return M.isPct(uom) ? Math.round(+n * 1e6) / 1e8 : +n;
    },
    day: iso => { const p = String(iso).split('-'); return p[2] + '-' + MON3[+p[1] - 1] + '-' + p[0]; },
    dateLabel: a => !a.adate ? 'Full month' : M.day(a.adate) + (a.edate ? ' to ' + M.day(a.edate) : ''),
    stamp: v => { if (!v) return ''; const p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(v)).forEach(x => { p[x.type] = x.value; }); return p.day + '-' + p.month + '-' + p.year + ' ' + p.hour + ':' + p.minute; },
    months: () => { const cur = todayDhaka().slice(0, 7), o = openMonth(), s = {}; [cur, M.add(cur, -1), o, M.add(o, -1)].concat(extMonths()).forEach(k => { s[k] = 1; });
      return Object.keys(s).sort().reverse().map(k => ({ key: k, label: M.label(k) })); },
    /* every row of a table the signed-in person may read, 1,000 at a time */
    async all(table, build) {
      let out = [];
      for (let from = 0; ; from += 1000) {
        const r = await build(cloud.sb.from(table).select('*')).range(from, from + 999);
        if (r.error) throw new Error(/does not exist|schema cache|could not find/i.test(r.error.message || '') ? 'KPI data is not set up in the MMS yet. Ask the System Admin.' : r.error.message);
        out = out.concat(r.data || []);
        if (!r.data || r.data.length < 1000) return out;
      }
    },
    defs: enroll => M.all('kpi_defs', q => { q = q.eq('active', true); if (enroll) q = q.eq('enroll', enroll); return q.order('enroll').order('sort_order', { nullsFirst: false }).order('code'); }),
    targets: async enroll => { const t = {}; (await M.all('kpi_targets', q => (enroll ? q.eq('enroll', enroll) : q).order('enroll').order('code').order('month'))).forEach(x => { (t[x.enroll + '|' + x.code] = t[x.enroll + '|' + x.code] || {})[M.ym(x.month)] = x.target; }); return t; },
    reports: (enroll, month) => M.all('kpi_reports', q => { if (enroll) q = q.eq('enroll', enroll); if (month) q = q.eq('month', month + '-01'); return q.order('month', { ascending: false }).order('wing').order('emp_name').order('code'); }),
    /* the KPI list as the screens expect it, with each month's target as shown to people */
    kpiList(defs, tg) {
      return defs.map(d => { const t = {}, src = tg[d.enroll + '|' + d.code] || {}; Object.keys(src).forEach(m => { t[m] = M.show(src[m], d.uom); });
        return { enroll: d.enroll, emp: d.emp_name, func: d.wing, code: d.code, name: d.name, uom: d.uom || '', wt: d.weight == null ? null : +d.weight, rev: !!d.is_revenue, targets: t }; });
    },
    /* one saved report as a row of "KPI Responses" */
    row(r) {
      const m = M.ym(r.month), acts = Array.isArray(r.acts) ? r.acts : [], num = f => acts.map((a, i) => (i + 1) + '. ' + f(a)).join('\n');
      const n = v => v == null ? null : +v;
      return { key: r.enroll + '|' + r.code + '|' + m, ver: String(r.submitted_at || ''), row: r.id, type: r.auto ? 'Auto' : 'Live',
        at: M.stamp(r.submitted_at), month: m, func: r.wing, emp: r.emp_name, enroll: r.enroll, code: r.code, name: r.kpi_name, uom: r.uom || '', dir: r.direction || '',
        target: M.show(r.target, r.uom), ach: M.show(r.achievement, r.uom), pct: n(r.pct), wt: n(r.weight), cpct: n(r.counted_pct), wsc: n(r.weighted),
        act: num(a => a.act), adate: num(a => M.dateLabel(a)), evid: num(a => a.evid),
        p1m: M.label(M.add(m, 1)), p1: M.show(r.plan1, r.uom), p2m: M.label(M.add(m, 2)), p2: M.show(r.plan2, r.uom), p3m: M.label(M.add(m, 3)), p3: M.show(r.plan3, r.uom),
        check: r.manager_check || '', remark: r.remarks || '', review: r.review_note || '', nact: acts.length };
    },
    /* the signed-in person's Marketing-Led Revenue picture for a month, in the shape the form draws (null: no roll-up) */
    async rev(month, uom) {
      const r = await cloud.sb.rpc('kpi_revenue_view', { p_month: month + '-01' });
      if (r.error || !r.data) return null;
      const v = r.data, f = x => x == null ? '' : M.fmt(x);
      v.raw = { ach: v.ach, target: v.target };   /* unrounded, for the score */
      v.uom = uom; v.target = f(v.target); v.ach = f(v.ach); v.waiting = f(v.waiting); v.unapproved = f(v.unapproved); v.note = v.note || '';
      v.parts = (v.parts || []).map(p => Object.assign(p, { target: f(p.target), ach: f(p.ach) }));
      v.review = (v.review || []).map(p => Object.assign(p, { target: f(p.target), ach: f(p.ach) }));
      return v.type === 'own' && !v.review.length ? null : v;
    },
    /* CRM's Customer Acquisition: the sum of the Brand team's figures (null: not a CRM person, or not set up yet) */
    async acq(month) {
      const r = await cloud.sb.rpc('kpi_acq_view', { p_month: month + '-01' }).then(x => x, () => null), v = r && !r.error ? r.data : null;
      if (!v) return null;
      const f = x => x == null ? '' : M.fmt(x);
      return Object.assign(v, { raw: { ach: v.ach, target: v.target }, target: f(v.target), ach: f(v.ach), parts: (v.parts || []).map(p => Object.assign(p, { target: f(p.target), ach: f(p.ach) })) });
    },
    /* people whose revenue KPI fills in from Marketing Led Revenue, per open month: 'enroll|month' -> crore sent but not approved yet */
    async waits(months) {
      const w = {};
      await Promise.all(months.map(async m => { const r = await cloud.sb.rpc('mlr_kpi', { p_month: m + '-01' }); if (!r.error) (r.data || []).forEach(x => { if ((x.sbus || []).length) w[x.enroll + '|' + m] = M.fmt((+x.waiting || 0) / 1e7); }); }));
      return w;
    },
    checkMonth(m) { if (!M.months().some(x => x.key === m)) throw new Error('That month is closed for reporting.'); return m; },
    async load(month) {
      const me = cloud.me.enroll, defs = await M.defs(me);
      if (!defs.length) throw new Error('No KPIs are set for your Enroll ID (' + me + ') in the KPI list.');
      const revDef = defs.find(d => d.is_revenue);
      const [tg, saved, rev, acq] = await Promise.all([M.targets(me), M.reports(me, month), revDef ? M.rev(month, revDef.uom) : null, cloud.me.function_key === 'crm' ? M.acq(month) : null]);
      const next = [1, 2, 3].map(n => { const k = M.add(month, n); return { key: k, label: M.label(k) }; });
      const by = {}; saved.forEach(r => { by[r.code] = r; });
      return { emp: defs[0].emp_name, enroll: me, func: defs[0].wing, month: { key: month, label: M.label(month) }, next,
        kpis: defs.map(d => {
          const t = tg[me + '|' + d.code] || {}, r = by[d.code], rv = rev && revDef && d.code === revDef.code ? rev : acq && d.code === acq.code ? acq : null, auto = rv && (rv.type === 'copy' || rv.type === 'sum');
          if (rv) rv.acts = auto && r ? (Array.isArray(r.acts) ? r.acts : []).map(a => ({ act: a.act || '', date: M.dateLabel(a), evid: a.evid || '' })) : [];
          const s = r ? { ach: M.show(r.achievement, d.uom), p: [M.show(r.plan1, d.uom), M.show(r.plan2, d.uom), M.show(r.plan3, d.uom)],
            acts: (Array.isArray(r.acts) ? r.acts : []).map((a, i) => ({ n: i + 1, adate: a.adate || '', edate: a.edate || '', act: a.act || '', evid: a.evid || '' })) } : {};
          return { code: d.code, name: d.name, uom: d.uom, dir: d.direction, freq: d.frequency, wt: d.weight == null ? '' : +d.weight, evreq: d.evidence_required,
            tdef: d.target_def, desc: d.description, measure: d.how_measured, target: auto ? rv.target : M.show(t[month], d.uom), tval: auto ? +rv.target || '' : (t[month] == null ? '' : +t[month]), need: 0,
            nextTargets: next.map(n => M.show(t[n.key], d.uom)), saved: s, rev: rv };
        }) };
    },
    async submit(p) {
      const month = M.checkMonth(String(p.month || '')), info = await M.load(month);
      const byCode = {}; info.kpis.forEach(k => { byCode[k.code] = k; });
      const errs = [], todo = [], sent = {}, checks = [];
      (p.entries || []).forEach(e => {
        const k = byCode[e.code]; if (!k) return; sent[k.code] = 1;
        const ok = {}; ((k.rev && k.rev.review) || []).forEach(r => { ok[r.key] = r; });
        (e.review || []).forEach(x => { const r = ok[x.key]; if (!r || !r.submitted || r.locked) return;
          const val = M.read(x.ach, k.uom, r.sbu + ' (' + r.who + ') achievement', errs), changed = val !== null && String(val) !== String(r.ach);
          if (changed || x.lock) checks.push({ key: x.key, ach: changed ? val : null, lock: !!x.lock }); });
        if (k.rev && (k.rev.type === 'copy' || k.rev.type === 'sum' || k.rev.locked)) return;   /* filled automatically or locked: nothing to type */
        const acts = (e.acts || []).map(a => ({ adate: String(a.adate || '').trim(), edate: String(a.edate || '').trim(), act: String(a.act || '').trim(), evid: String(a.evid || '').trim() }))
          .filter(a => a.adate || a.edate || a.act || a.evid)
          .map(a => { if (!a.adate && a.edate) { a.adate = a.edate; a.edate = ''; } if (a.edate === a.adate) a.edate = ''; return a; });
        acts.forEach((a, i) => {
          if ((a.adate && !/^\d{4}-\d{2}-\d{2}$/.test(a.adate)) || (a.edate && !/^\d{4}-\d{2}-\d{2}$/.test(a.edate)) || !a.act) errs.push(k.code + ' row ' + (i + 1) + ': enter what was done (dates are optional)');
          else if (a.edate && a.edate < a.adate) errs.push(k.code + ' row ' + (i + 1) + ': end date is before the start date');
          if (!/^https?:\/\/\S+/i.test(a.evid)) errs.push(k.code + ' row ' + (i + 1) + ': evidence link required (http:// or https://)');
        });
        const ach = M.read(e.ach, k.uom, k.code + ' achievement', errs);
        const plans = [e.p1, e.p2, e.p3].map((x, j) => M.read(x, k.uom, k.code + ' ' + info.next[j].label + ' plan', errs));
        k.nextTargets.forEach((t, j) => { if (t === '' && plans[j] === null) errs.push(k.code + ': ' + info.next[j].label + ' has no target, enter your planned target'); });
        if (ach !== null || acts.length || plans.some(x => x !== null)) todo.push({ code: k.code, ach, plans, acts });
      });
      info.kpis.forEach(k => { if (!sent[k.code] && !k.rev && k.nextTargets.some(t => t === '')) errs.push(k.code + ': planned target required'); });
      if (errs.length) throw new Error(errs.join(' • '));
      if (!todo.length && !checks.length) throw new Error('Nothing to save: fill in at least one KPI.');
      if (checks.length) { const c = await cloud.sb.rpc('kpi_revenue_review', { p_month: month + '-01', p_items: checks }); if (c.error) throw new Error(c.error.message); }
      if (!todo.length) return { n: 0, short: [] };
      const r = await cloud.sb.rpc('kpi_report_save', { p_month: month + '-01', p_entries: todo });
      if (r.error) throw new Error(r.error.message);
      return { n: r.data, short: [] };
    },
    /* Employee KPIs screen: every person's KPIs can be changed here, so all of them are "local" */
    async setup() {
      const soft = (t, o) => M.all(t, q => q.order(o)).catch(() => []);
      const [defs, tg, map, sb, roles, cover, units] = await Promise.all([M.defs(''), M.targets(''), soft('kpi_revenue_map', 'enroll'), soft('kpi_revenue_sbus', 'sort_order'), soft('kpi_revenue_roles', 'sbu'), soft('mlr_cover', 'enroll'), soft('mlr_sbus', 'sbu')]);
      /* a brand or SKU of Marketing Led Revenue: its brand's name in this list */
      const line = s => { const x = units.find(u => u.sbu === s) || { sbu: s }, b = units.find(u => u.sbu === x.parent) || x, k = b.brand_id && sb.find(o => o.brand_id === b.brand_id); return k ? k.sbu : KPI_SBU[b.sbu] || b.sbu; };
      const cov = {}; cover.forEach(x => { const l = cov[x.enroll] = cov[x.enroll] || [], s = line(x.sbu); if (l.indexOf(s) === -1) l.push(s); });   /* Edit coverage: whose brands add up */
      const cur = todayDhaka().slice(0, 7), ms = {}; [0, 1, 2, 3].forEach(n => { ms[M.add(cur, n)] = 1; });
      Object.keys(tg).forEach(k => Object.keys(tg[k]).forEach(m => { if (m >= M.add(cur, -1)) ms[m] = 1; }));
      const months = Object.keys(ms).sort(), sbuText = {}; map.forEach(x => { sbuText[x.enroll] = x.source_text || (x.sbus || []).join(', '); });
      const local = {}, wings = {};
      defs.forEach(d => { const t = {}, src = tg[d.enroll + '|' + d.code] || {}; months.forEach(m => { if (src[m] != null) t[m] = String(M.show(src[m], d.uom)); });
        if (d.wing) wings[d.wing] = 1;
        (local[d.enroll] = local[d.enroll] || []).push({ code: d.code, name: d.name, freq: d.frequency || 'Monthly', wt: d.weight == null ? '' : Math.round(+d.weight * 1e6) / 1e4, uom: d.uom || '#', dir: d.direction,
          targets: t, tdef: d.target_def || '', desc: d.description || '', measure: d.how_measured || '', evreq: d.evidence_required || '', status: '', wing: d.wing, sbu: sbuText[d.enroll] || '' }); });
      Object.keys(FN_WING).forEach(k => { wings[FN_WING[k]] = 1; });
      return { list: M.kpiList(defs, tg), local, wings: Object.keys(wings).sort(), months, map, cov, roles, raw: tg, sbus: sb.filter(x => x.active !== false).map(x => x.sbu), sbuName: sb.reduce((m, x) => { m[x.sbu] = x.label || x.sbu; return m; }, {}) };
    },
    async call(action, p) {
      if (!cloud.me || !cloud.me.enroll || String(cloud.me.enroll).indexOf('guest:') === 0) throw new Error('Your account is not on the MMS team list, so it has no KPIs.');
      const me = cloud.me, open = M.months().map(x => x.key), cur = open[0];
      if (action === 'init') {
        const ks = await M.defs(me.enroll);
        return { me: { enroll: me.enroll, name: me.name, role: me.role, kpiName: ks.length ? ks[0].emp_name : '', func: ks.length ? ks[0].wing : '' }, kpis: ks.length, months: M.months(), admin: me.role === 'admin' };
      }
      if (action === 'load') return M.load(M.checkMonth(String(p.month || '')));
      if (action === 'submit') return M.submit(p);
      if (action === 'history') {
        const [defs, tg, reps, waits] = await Promise.all([M.defs(me.enroll), M.targets(me.enroll), M.reports(me.enroll), M.waits(open)]);
        const rows = reps.map(M.row), ms = {}; open.forEach(m => { ms[m] = 1; }); rows.forEach(r => { ms[r.month] = 1; });
        Object.keys(tg).forEach(k => Object.keys(tg[k]).forEach(m => { ms[m] = 1; }));
        return { rows, kpis: M.kpiList(defs, tg), months: Object.keys(ms).filter(x => x <= cur).sort().reverse(), open, waits };
      }
      if (action === 'responses') {
        const [defs, tg, reps, waits] = await Promise.all([M.defs(''), M.targets(''), M.reports(''), M.waits(open)]);
        return { rows: reps.map(M.row), kpis: M.kpiList(defs, tg), open, waits, checks: ['Verified', 'Rejected', 'Need more evidence'] };
      }
      /* ---- System Admin screens ---- */
      if (action === 'edit' || action === 'delete') {
        const row = (K.adm.rows || []).find(x => x.key === p.key);
        if (!row) throw new Error('That report is no longer in the list. Refresh and try again.');
        if (action === 'delete') { const r = await cloud.sb.rpc('kpi_report_admin_delete', { p_id: row.row }); if (r.error) throw new Error(r.error.message); return {}; }
        const f = p.fields || {}, errs = [];
        const lines = t => String(t || '').split('\n').map(x => x.replace(/^\s*\d+[.)]\s*/, '').trim());
        const trimEnd = a => { a = a.slice(); while (a.length && a[a.length - 1] === '') a.pop(); return a; };
        const act = trimEnd(lines(f.act)), dt = trimEnd(lines(f.adate)), ev = trimEnd(lines(f.evid));
        if (dt.length > act.length || ev.length !== act.length) errs.push('Activities, dates and evidence need the same number of lines (' + act.length + ' activities, ' + dt.length + ' dates, ' + ev.length + ' evidence links)');
        const day = t => { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(t).trim()); if (!m) return null;
          const i = MON3.map(x => x.toLowerCase()).indexOf(m[2].toLowerCase()); return i < 0 ? null : m[3] + '-' + String(i + 1).padStart(2, '0') + '-' + String(+m[1]).padStart(2, '0'); };
        const acts = act.map((a, i) => {
          const d = (dt[i] || '').trim(); let adate = '', edate = '';
          if (d && !/^full month$/i.test(d)) { const q = d.split(/\s+to\s+/i); adate = day(q[0]); edate = q[1] ? day(q[1]) : '';
            if (adate === null || edate === null) { errs.push('Activity ' + (i + 1) + ': write the date like 10-Dec-2026, 10-Dec-2026 to 15-Dec-2026, or Full month'); adate = ''; edate = ''; } }
          return { adate, edate, act: a, evid: ev[i] || '' };
        });
        const ach = M.read(f.ach, row.uom, 'Achievement', errs), plans = [f.p1, f.p2, f.p3].map((x, j) => M.read(x, row.uom, 'Planned month ' + (j + 1), errs));
        if (errs.length) throw new Error(errs.join(' • '));
        const r = await cloud.sb.rpc('kpi_report_admin_edit', { p_id: row.row, p_fields: { ach, plans, acts, check: f.check || '', remark: f.remark || '' } });
        if (r.error) throw new Error(r.error.message);
        return {};
      }
      if (action === 'kpiSetup') return M.setup();
      if (action === 'kpiSave') {
        const S = (K.set && K.set.data) || await M.setup(), errs = [];
        const kpis = (p.kpis || []).map((k, i) => {
          const label = k.code || 'KPI ' + (i + 1), w = String(k.wt == null ? '' : k.wt).replace('%', '').trim();
          if (w === '' || isNaN(w)) errs.push(label + ': enter the weight as a number such as 20');
          const targets = {}; S.months.forEach(m => { targets[m] = M.read((k.targets || {})[m], k.uom, label + ' target for ' + M.label(m), errs); });
          return { code: k.code, name: k.name, freq: k.freq, wt: Math.round(+w * 1e4) / 1e6, uom: k.uom, dir: k.dir, tdef: k.tdef, desc: k.desc, measure: k.measure, evreq: k.evreq, targets };
        });
        if (errs.length) throw new Error(errs.join(' • '));
        const txt = String(p.sbu || '').trim(), names = S.sbus || [], find = t => names.filter(s => t.toLowerCase().indexOf(s.toLowerCase()) >= 0);
        const all = /^all(?:\s+except\s+(.+))?$/i.exec(txt), sbus = all ? names.filter(s => find(all[1] || '').indexOf(s) < 0) : find(txt);
        const r = await cloud.sb.rpc('kpi_defs_admin_save', { p_enroll: p.enroll, p_name: p.name, p_wing: p.wing, p_kpis: kpis, p_months: S.months,
          /* the brand list is sent only when the text was changed here: older texts came from the sheet, which read them by its own name rules */
          p_sbus: txt === String((((S.local || {})[p.enroll] || [])[0] || {}).sbu || '') ? null : sbus, p_sbu_text: txt });
        if (r.error) throw new Error(r.error.message);
        return { saved: r.data, setup: await M.setup() };
      }
      throw new Error('That is not available while KPI reports are kept in the MMS.');
    }
  };
  async function call(action, body) {
    await cfgReady();
    if (K.cfg.source === 'mms') return M.call(action, body || {});   /* KPI reports are kept in the MMS */
    const s = await cloud.sb.auth.getSession();
    const token = s && s.data && s.data.session && s.data.session.access_token;
    if (!token) throw new Error('Your sign-in has expired. Please reload the page.');
    let r;
    try { r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ action, token }, body || {})) }); }
    catch (e) { throw new Error('Could not reach the KPI service. Check your connection and try again.'); }
    if (!r.ok) throw new Error('The KPI service did not answer (' + r.status + ').');
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'Unknown error');
    return j.data;
  }
  const loadingBox = t => `<div class="card kpim-wait"><span class="kpim-spin"></span>${esc(t)}</div>`;
  const errBox = (t, action) => `<div class="callout kpim-err">${icon('alert', 18)}<div>${esc(t)}${action ? ` <button type="button" class="btn sm" data-action="${action}">Try again</button>` : ''}</div></div>`;

  /* ---------- KPI settings: the month the year starts in, and the lock on months that have ended ---------- */
  let cfgWait = null;
  function cfgReady() {
    if (!cloud.sb) return Promise.resolve();
    if (!cfgWait) cfgWait = Promise.all([cloud.sb.from('kpi_settings').select('*').eq('id', 1).limit(1), window.MMSDUE ? window.MMSDUE.load() : null, window.SHOWC ? window.SHOWC.ready() : null]).then(([r]) => {
      const row = !r.error && r.data && r.data[0];
      K.cfg.setup = !row;   /* kpi_settings.sql has not been run yet: January start, nothing locked */
      if (row) { K.cfg.yearStart = +row.year_start || 1; K.cfg.lockPrev = !!row.lock_previous_month; K.cfg.hasSource = 'source' in row; K.cfg.source = row.source === 'mms' ? 'mms' : 'sheet'; K.cfg.hasDay = 'report_open_day' in row; K.cfg.openDay = +row.report_open_day || 27; }
      K.cfg.firstMonth = row && row.first_month ? String(row.first_month).slice(0, 7) : '';   /* nothing is reported for a month before this one */
      K.cfg.loaded = true;
      refresh('kpi'); refresh('admin');
    });
    return cfgWait;
  }
  const isSysAdmin = () => !!cloud.me && cloud.me.role === 'admin' && String(cloud.me.enroll || '').indexOf('guest:') !== 0;
  /* a month that has ended is closed to everyone but the System Admin */
  /* Reporting window: a month opens for reporting on the set day of that month and stays open until the day before the same
     day of the next month (27 Dec to 26 Jan for December). Without the setting, the month is the calendar month, as before. */
  const openMonth = () => { const t = todayDhaka(), cur = t.slice(0, 7); return !K.cfg.hasDay || +t.slice(8, 10) >= K.cfg.openDay ? cur : M.add(cur, -1); };
  const beforeStart = m => !!m && !!K.cfg.firstMonth && m < K.cfg.firstMonth;   /* before KPIs began: closed to everyone */
  /* months the System Admin keeps open longer (deadlines.js) */
  const extMonths = () => window.MMSDUE ? window.MMSDUE.months('kpi') : [];
  const monthClosed = m => beforeStart(m) || (!!m && K.cfg.lockPrev && !isSysAdmin() && m < openMonth() && extMonths().indexOf(m) === -1);
  const monthNotOpen = m => !!m && K.cfg.hasDay && !isSysAdmin() && m > openMonth();
  /* the months this person may report now, out of the ones the source offers */
  const reportMonths = list => { list = (list || []).filter(x => !beforeStart(x.key));
    if (!K.cfg.hasDay || isSysAdmin()) return list;
    const o = openMonth(), ok = list.filter(x => x.key === o || extMonths().indexOf(x.key) !== -1 || (!K.cfg.lockPrev && x.key === M.add(o, -1)));
    /* before the very first month opens, show that month: it cannot be sent yet, and the note above the form says when it opens */
    return ok.length ? ok : beforeStart(o) ? list.filter(x => x.key === K.cfg.firstMonth) : list.filter(x => x.key <= o).slice(0, 1); };
  const openNote = () => { const cur = todayDhaka().slice(0, 7), o = openMonth();
    if (!K.cfg.hasDay || o >= cur) return '';
    return 'Reporting for ' + mLabel(cur) + ' opens on ' + K.cfg.openDay + ' ' + mLabel(cur) + '. ' + (beforeStart(o) ? 'KPI reporting starts with ' + mLabel(K.cfg.firstMonth) + ', so nothing can be reported until then.' : 'Until then, ' + mLabel(o) + ' is the month open for reporting.'); };
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function cfgCard() {
    if (!isSysAdmin()) return '';
    const c = K.cfg;
    if (!c.loaded) { cfgReady(); return ''; }
    if (c.setup) return `<div class="callout mt-16">${icon('alert', 18)}<div><b>KPI settings are not switched on yet.</b> Run <code>supabase/kpi_settings.sql</code> in Supabase to choose the month the year starts in and to lock months that have ended.</div></div>`;
    return `<div class="card mt-16"><div class="kpim-h"><h3>KPI settings</h3></div>
      <div class="toolbar">
        <label class="kpim-muted" for="kpimCfgStart">Evaluation year starts in</label>
        <select class="input filter-select" id="kpimCfgStart">${MONTH_NAMES.map((n, i) => `<option value="${i + 1}"${i + 1 === c.yearStart ? ' selected' : ''}>${n}</option>`).join('')}</select>
        <label><input type="checkbox" id="kpimCfgLock"${c.lockPrev ? ' checked' : ''}> Lock KPIs of months that have ended</label>
        ${c.hasSource ? `<label class="kpim-muted" for="kpimCfgSource">KPI reports are kept in</label>
        <select class="input filter-select" id="kpimCfgSource"><option value="sheet"${c.source === 'sheet' ? ' selected' : ''}>The Google Sheet</option><option value="mms"${c.source === 'mms' ? ' selected' : ''}>The MMS</option></select>` : ''}
        ${c.hasDay ? `<label class="kpim-muted" for="kpimCfgDay">Reporting for a month opens on day</label>
        <select class="input filter-select" id="kpimCfgDay">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}"${i + 1 === c.openDay ? ' selected' : ''}>${i + 1}</option>`).join('')}</select>` : ''}
        <button type="button" class="btn primary sm" data-action="kpim-cfg-save"${c.saving ? ' disabled' : ''}>${c.saving ? 'Saving…' : 'Save settings'}</button>
      </div>
      <p class="kpim-note">Quarters and the year score follow the start month. When the lock is on, people cannot send or change a KPI report for a month that has ended; only the System Admin can. To give everyone more time for one month, use <b>Deadlines</b> in Email Center → Report request.${c.hasDay ? ' Reporting rule: a month is reported from day ' + c.openDay + ' of that month to the day before day ' + c.openDay + ' of the next month' + (c.openDay === 1 ? ' (the calendar month)' : '') + '; after that the month has ended.' : ''}${c.hasSource ? ' Switching where reports are kept does not copy reports across: each place shows only the reports saved in it.' : ''}</p></div>`;
  }
  /* ---------- admin: who types, pairs, reviews and copies each brand's Marketing-Led Revenue (MMS tables) ---------- */
  K.rv = { rows: null, busy: false, err: '', saving: false, names: {}, open: false };
  const RV_ROLES = [['enter', 'Types the figure'], ['pair', 'Pair: first to send types it'], ['review', 'Reviews'], ['copy', 'Gets the same figure']];
  function rvLoad() {
    const R = K.rv; if (R.busy) return;
    R.busy = true; R.err = '';
    Promise.all([cloud.sb.from('kpi_revenue_sbus').select('*').order('sort_order'), cloud.sb.from('kpi_revenue_roles').select('*').order('position'),
      cloud.sb.from('kpi_defs').select('enroll,emp_name').eq('is_revenue', true).eq('active', true).limit(1000)]).then(([s, r, d]) => {
      if (s.error || r.error) throw (s.error || r.error);
      R.names = {}; (d.data || []).forEach(x => { R.names[x.enroll] = x.emp_name; });
      R.rows = (s.data || []).map(x => { const o = { sbu: x.sbu, active: x.active !== false, enter: [], pair: [], review: [], copy: [] };
        (r.data || []).filter(y => y.sbu === x.sbu).forEach(y => { if (o[y.role]) o[y.role].push(String(y.enroll)); }); return o; });
    }).catch(e => { R.err = e.message || 'Could not load the revenue roles.'; }).finally(() => { R.busy = false; refresh('admin'); });
  }
  function rvCollect() {
    return $$('#kpimRv tr[data-rv-row]').map(tr => {
      const o = { sbu: tr.querySelector('[data-rv="sbu"]').value.trim(), active: tr.querySelector('[data-rv="active"]').checked };
      RV_ROLES.forEach(([k]) => { o[k] = tr.querySelector('[data-rv="' + k + '"]').value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean); });
      return o;
    });
  }
  function rvCard() {
    const R = K.rv;
    if (!isSysAdmin() || !K.cfg.loaded || K.cfg.setup || !K.cfg.hasSource) return '';
    const box = $('#kpimRvBox');
    if (box) { R.open = box.open; if (R.rows && $('#kpimRv')) R.rows = rvCollect(); }   /* keep what was typed when the page is drawn again */
    if (!R.rows && !R.err) { rvLoad(); return ''; }
    if (!R.rows) return '';   /* the revenue tables are not there yet */
    const who = list => list.map(e => R.names[e] ? esc(R.names[e]) : `<span class="kpim-req">${esc(e)}: no revenue KPI</span>`).join(', ');
    return `<details class="card mt-16" id="kpimRvBox"${R.open ? ' open' : ''}><summary><b>Marketing-Led Revenue roles</b> <small class="kpim-muted">· ${R.rows.filter(x => x.active).length} brands · used when KPI reports are kept in the MMS</small></summary>
      <p class="kpim-note"><b>The achievement now comes from the Marketing Led Revenue reports.</b> This table only decides whose target is the brand’s target: the people under “Types the figure”, or the first of a pair. The other columns are no longer used.</p>
      <p class="kpim-note">Type Enroll IDs, separated by commas. <b>Types the figure</b>: enters the brand's revenue (several people: the brand is their sum). <b>Pair</b>: two people; whoever sends first types it, the other gets the same figure and reviews it. <b>Reviews</b>: may correct or lock the figure. <b>Gets the same figure</b>: their revenue KPI copies this brand. Everybody else's revenue KPI adds up the brands set for them in Employee KPIs.</p>
      <div class="table-wrap flat"><table class="data-table" id="kpimRv"><thead><tr><th>Brand</th><th>On</th>${RV_ROLES.map(x => `<th>${esc(x[1])}</th>`).join('')}</tr></thead><tbody>
      ${R.rows.map(o => `<tr data-rv-row><td><input class="input" data-rv="sbu" value="${esc(o.sbu)}" aria-label="Brand"></td>
        <td><input type="checkbox" data-rv="active"${o.active ? ' checked' : ''} aria-label="In use"></td>
        ${RV_ROLES.map(([k, label]) => `<td><input class="input" data-rv="${k}" value="${esc(o[k].join(', '))}" aria-label="${esc(label)}">${o[k].length ? `<br><small class="kpim-muted">${who(o[k])}</small>` : ''}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
      <div class="toolbar mt-8"><button type="button" class="btn sm" data-action="kpim-rv-add">${icon('plus', 14)}<span>Add brand</span></button><div class="toolbar-spacer"></div>
        <button type="button" class="btn primary sm" data-action="kpim-rv-save"${R.saving ? ' disabled' : ''}>${R.saving ? 'Saving…' : 'Save revenue roles'}</button></div></details>`;
  }
  function rvAdd() {
    const R = K.rv;
    if ($('#kpimRv')) R.rows = rvCollect();
    R.rows.push({ sbu: '', active: true, enter: [], pair: [], review: [], copy: [] });
    R.open = true; const b = $('#kpimRvBox'); if (b) b.open = true;
    refresh('admin');
  }
  function rvSave() {
    const R = K.rv, rows = rvCollect().filter(o => o.sbu || RV_ROLES.some(([k]) => o[k].length));
    R.rows = rows; R.saving = true; refresh('admin');
    cloud.sb.rpc('kpi_revenue_roles_save', { p_rows: rows }).then(r => {
      if (r.error) throw r.error;
      R.rows = null; K.data = null; K.adm.rows = null; K.hist.data = null;   /* figures that depend on the roles are read again */
      toast('Revenue roles saved.', 'success');
    }).catch(e => toast(e.message || 'Could not save the revenue roles.', 'danger'))
      .finally(() => { R.saving = false; refresh('admin'); });
  }
  function cfgSave() {
    const c = K.cfg, st = +($('#kpimCfgStart') || {}).value || 1, lk = !!($('#kpimCfgLock') || {}).checked;
    /* read every field before the card is drawn again: the redraw puts the saved values back */
    const src = c.hasSource ? (($('#kpimCfgSource') || {}).value === 'mms' ? 'mms' : 'sheet') : c.source, moved = src !== c.source;
    const day = c.hasDay ? Math.min(28, Math.max(1, +($('#kpimCfgDay') || {}).value || c.openDay)) : c.openDay, dayMoved = day !== c.openDay;
    c.saving = true; refresh('admin');
    cloud.sb.rpc('kpi_settings_save', { p_year_start: st, p_lock_previous_month: lk }).then(r => {
      if (r.error) throw r.error;
      c.yearStart = st; c.lockPrev = lk;
      return dayMoved ? cloud.sb.rpc('kpi_report_day_set', { p_day: day }) : null;
    }).then(r => {
      if (r && r.error) throw r.error;
      if (dayMoved) { c.openDay = day; K.init = null; K.initErr = ''; K.data = null; K.draft = null; }
      return moved ? cloud.sb.rpc('kpi_source_set', { p_source: src }) : null;
    }).then(r => {
      if (r && r.error) throw r.error;
      if (moved) {   /* everything read from the old place is dropped and read again */
        c.source = src; K.init = null; K.initErr = ''; K.data = null; K.draft = null; K.msg = null; K.hist.data = null; K.hist.err = '';
        K.adm.rows = null; K.adm.err = ''; if (K.set) K.set.data = null;
      }
      K.ts.rows = null; K.ts.key = ''; K.ms.loaded = false;   /* quarters and years are worked out again */
      toast('KPI settings saved.', 'success');
    }).catch(e => toast(e.message || 'Could not save the KPI settings.', 'danger'))
      .finally(() => { c.saving = false; refresh('admin'); });
  }

  /* ---------- employee: loading ---------- */
  function ensureInit() {
    if (K.init || K.busy || K.initErr) return;
    K.busy = true;
    call('init').then(d => {
      K.init = d;
      d.report = reportMonths(d.months);   /* the form offers only the months open for this person; other screens keep the full list */
      if (!K.month || !d.report.some(m => m.key === K.month)) K.month = d.report.length ? d.report[0].key : '';
    }).catch(e => { K.initErr = e.message; })
      .finally(() => { K.busy = false; if (K.init && K.init.kpis) loadMonth(K.month); else refresh('kpi'); });
  }
  /* one month of the signed-in person's KPIs, for the Control Tower; leaves this page's own state alone */
  K.homeMonth = m => call('load', { month: m });
  function loadMonth(m) {
    K.month = m; K.data = null; K.err = ''; K.draft = null; K.loading = true; refresh('kpi');
    call('load', { month: m }).then(d => { K.data = d; }).catch(e => { K.err = e.message; })
      .finally(() => { K.loading = false; refresh('kpi'); loadAppr(); });
  }

  /* ---------- approvals (Supabase): each KPI's state, and the supervisor's list ---------- */
  const monthDate = m => (m || '') + '-01';
  function loadRev() {
    if (!cloud.sb || !K.init || !K.init.me) return;
    cloud.sb.from('kpi_approvals').select('*').eq('enroll', K.init.me.enroll).eq('status', 'revision')
      .order('revision_due_at', { ascending: true }).limit(200)
      .then(r => { if (!r.error) { K.rev = { rows: r.data || [] }; refresh('kpi'); } });
  }
  /* the reminder on My KPIs: which reports to send again, and by when */
  function revBanner() {
    const all = (K.rev && K.rev.rows) || [];
    /* a report from a month that has ended keeps its figure: the correction goes into this month's report */
    const past = all.filter(r => monthClosed(String(r.month).slice(0, 7))), rows = all.filter(r => past.indexOf(r) === -1);
    const pastHtml = past.length ? `<div class="callout kpim-auto">${icon('alert', 18)}<div><b>${past.length} KPI report${past.length === 1 ? '' : 's'} from a month that has ended ${past.length === 1 ? 'was' : 'were'} sent back</b> (${esc([...new Set(past.map(r => r.kpi_code))].join(', '))}). The old figure stays as it is. Add the correction to this month's report; it counts for this month once your supervisor approves it.</div></div>` : '';
    if (!rows.length) return pastHtml;
    const now = new Date();
    const dues = rows.filter(r => r.revision_due_at).map(r => new Date(r.revision_due_at)).sort((a, b) => a - b);
    const late = rows.filter(r => r.revision_due_at && new Date(r.revision_due_at) < now);
    const escalated = late.some(r => r.revision_escalated_at);
    const n = rows.length, one = n === 1;
    return pastHtml + `<div class="callout ${late.length ? 'kpim-err' : 'kpim-auto'}">${icon('alert', 18)}<div><b>${n} KPI report${one ? '' : 's'} ${one ? 'needs' : 'need'} your correction.</b>`
      + (dues.length ? ` Send ${one ? 'it' : 'them'} again by <b>${esc(dues[0].toLocaleDateString('en-GB'))}</b>.` : '')
      + (late.length ? ` <b>${late.length} ${late.length === 1 ? 'is' : 'are'} overdue</b>${escalated ? '; your supervisor has been told' : ''}.` : '')
      + ` Change the figures and press Submit KPI report.</div></div>`;
  }
  function loadAppr() {
    const m = K.month;
    loadRev();
    if (!m || !cloud.sb || !K.init || !K.init.me) return;
    K.appr = { month: m, rows: null, err: '' };
    cloud.sb.from('kpi_approvals').select('*').eq('enroll', K.init.me.enroll).eq('month', monthDate(m))
      .then(r => { if (r.error) throw r.error; if (K.appr.month === m) K.appr.rows = r.data || []; })
      .catch(e => { if (K.appr.month === m) { K.appr.rows = []; K.appr.err = e.message || 'Could not load approvals.'; } })
      .finally(() => refresh('kpi'));
  }
  function loadTeam() {
    if (!cloud.sb || !K.init || !K.init.me) return;
    K.team = { rows: null, busy: true, err: '' };
    refresh('kpi');
    const me = K.init.me.enroll;
    /* kpi_queue() returns what this person may decide: their own, their delegated, or (Strategic Planning) unassigned */
    Promise.all([cloud.sb.rpc('kpi_queue'), cloud.sb.rpc('kpi_revision_watch')])
      .then(([q, w]) => {
        if (q.error) throw q.error;
        if (w.error) throw w.error;
        K.team.rows = (q.data || []).filter(x => x.enroll !== me);
        K.team.watch = w.data || [];
      })
      .catch(e => { K.team.rows = []; K.team.err = e.message || 'Could not load approvals.'; })
      .finally(() => { K.team.busy = false; refresh('kpi'); });
  }
  function teamDecide(el) {
    const tr = el.closest('tr'), id = el.dataset.id, decision = el.dataset.decision;
    const note = tr.querySelector('.kpim-team-note').value.trim();
    if (decision === 'revision' && !note) { toast('Write what needs to change first.', 'warning'); return; }
    $$('button', tr).forEach(b => { b.disabled = true; });
    cloud.sb.rpc('kpi_approval_decide', { p_ids: [id], p_decision: decision, p_note: note || null })
      .then(r => {
        if (r.error) throw r.error;
        toast(decision === 'approved' ? 'Approved.' : 'Revision requested.', 'success');
        loadTeam();
      })
      .catch(e => { $$('button', tr).forEach(b => { b.disabled = false; }); toast(e.message || 'Could not save.', 'danger'); });
  }
  /* one person's whole report for a month: every line of it that waits for this approver */
  const teamKey = r => r.enroll + '|' + String(r.month).slice(0, 7);
  function teamApproveAll(key) {
    const list = ((K.team && K.team.rows) || []).filter(r => teamKey(r) === key);
    if (!list.length) return;
    const who = list[0].emp_name || nameOfEnroll(list[0].enroll), mon = mLabel(key.split('|')[1]);
    openFormModal({
      title: 'Approve the whole KPI report?', submitLabel: `Approve all ${list.length} KPIs`, fields: [],
      subtitle: `${who}, ${mon}: ${list.map(r => (r.kpi_name || r.kpi_code) + ' ' + r.actual + (r.target ? ' of ' + r.target : '')).join('; ')}.`,
      onSubmit: () => {
        cloud.sb.rpc('kpi_approval_decide', { p_ids: list.map(r => r.id), p_decision: 'approved', p_note: null })
          .then(r => {
            if (r.error) throw r.error;
            const n = +r.data || 0;
            toast(n === list.length ? `Approved all ${n} KPIs of ${who}.` : `Approved ${n} of ${list.length} KPIs of ${who}. The others were already decided or changed.`, n === list.length ? 'success' : 'warning');
            loadTeam();
          })
          .catch(e => toast(e.message || 'Could not save.', 'danger'));
      }
    });
  }
  function apprRow(code) {
    return K.appr && K.appr.month === K.month && K.appr.rows ? K.appr.rows.find(r => r.kpi_code === code) : null;
  }
  function apprBadge(code) {
    const r = apprRow(code); if (!r) return '';
    const map = { submitted: ['Awaiting approval', 'warning'], revision: ['Revision requested', 'danger'], approved: ['Approved', 'success'], locked: ['Locked', 'neutral'] };
    const b = map[r.status] || ['', 'neutral'];
    return badge(b[0], b[1]);
  }
  function apprNote(code) {
    const r = apprRow(code);
    if (!r || r.status !== 'revision') return '';
    return `<div class="callout kpim-err">${icon('alert', 18)}<div><b>${esc(r.decided_by ? nameOfEnroll(r.decided_by) : 'Your supervisor')} asked for changes:</b> ${esc(r.decision_note || '')}. Correct the figures below and press Submit KPI report to send them again.</div></div>`;
  }
  /* the KPIs with an achievement in this submit, as the approval service stores them */
  function approvalItems(entries) {
    const kpis = (K.data && K.data.kpis) || [];
    return entries.filter(e => e.ach !== '' && e.ach != null).map(e => {
      const k = kpis.find(x => x.code === e.code) || {};
      return { code: e.code, name: k.name || '', unit: k.uom || '', target: k.target == null ? '' : String(k.target), actual: e.ach };
    });
  }
  /* resolves to '' when sent, or to the reason it was not */
  function sendForApproval(items) {
    if (!items.length || !cloud.sb) return Promise.resolve('');
    return cloud.sb.rpc('kpi_report_submit', { p_month: monthDate(K.month), p_items: items })
      .then(r => { if (r.error) throw r.error; return ''; })
      .catch(e => e.message || 'the approval service did not answer.');
  }
  /* ---------- Strategic Planning (and admin): lock an approved month, reopen a locked item ---------- */
  const canLockKpi = () => !!cloud.me && !!cloud.me.enroll && String(cloud.me.enroll).indexOf('guest:') !== 0
    && (cloud.me.function_key === 'sp' || cloud.me.role === 'admin');
  const lockMonth = () => K.lock.month || K.month;
  function loadLock() {
    if (!cloud.sb || !canLockKpi()) return;
    const m = lockMonth();
    K.lock = { month: m, rows: null, busy: true, err: '' };
    refresh('kpi');
    cloud.sb.from('kpi_approvals').select('*').eq('month', monthDate(m)).order('emp_name', { ascending: true }).limit(2000)
      .then(r => { if (r.error) throw r.error; if (K.lock.month === m) K.lock.rows = r.data || []; })
      .catch(e => { if (K.lock.month === m) { K.lock.rows = []; K.lock.err = e.message || 'Could not load the month.'; } })
      .finally(() => { if (K.lock.month === m) K.lock.busy = false; refresh('kpi'); });
  }
  function lockAction() {
    const m = lockMonth(), rows = K.lock.rows || [];
    const approved = rows.filter(r => r.status === 'approved').length;
    const open = rows.filter(r => r.status === 'submitted' || r.status === 'revision').length;
    if (!approved) { toast('No approved KPIs to lock for ' + mLabel(m) + '.', 'warning'); return; }
    confirmDialog({
      title: 'Lock ' + mLabel(m) + '?',
      message: approved + ' approved KPI' + (approved === 1 ? '' : 's') + ' will be locked. Nobody can change them except Strategic Planning, who can reopen one with a reason. '
        + (open ? open + ' still awaiting approval or revision will stay open.' : 'Nothing is left open.'),
      confirmLabel: 'Lock month', danger: true,
      onConfirm: () => {
        cloud.sb.rpc('kpi_month_lock', { p_month: monthDate(m) })
          .then(r => { if (r.error) throw r.error; toast('Locked ' + r.data + ' KPI' + (r.data === 1 ? '' : 's') + '.', 'success'); loadLock(); })
          .catch(e => toast(e.message || 'Could not lock the month.', 'danger'));
      }
    });
  }
  function reopenRow(el) {
    const tr = el.closest('tr'), id = el.dataset.id, reason = tr.querySelector('.kpim-reopen-reason').value.trim();
    if (!reason) { toast('Write the reason for reopening first.', 'warning'); return; }
    $$('button', tr).forEach(b => { b.disabled = true; });
    cloud.sb.rpc('kpi_approval_reopen', { p_ids: [id], p_reason: reason })
      .then(r => { if (r.error) throw r.error; toast('Reopened for correction.', 'success'); loadLock(); })
      .catch(e => { $$('button', tr).forEach(b => { b.disabled = false; }); toast(e.message || 'Could not reopen.', 'danger'); });
  }
  function statusBadge(s) {
    const map = { submitted: ['Awaiting approval', 'warning'], revision: ['Revision requested', 'danger'], approved: ['Approved', 'success'], locked: ['Locked', 'neutral'] };
    const b = map[s] || [s || '', 'neutral'];
    return badge(b[0], b[1]);
  }
  function renderLock() {
    const L = K.lock, m = lockMonth();
    const months = (K.init && K.init.months) || [];
    const pick = `<select class="input filter-select" data-kpim-change="lock-month" aria-label="Month">${months.map(x => `<option value="${esc(x.key)}"${x.key === m ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`;
    if (L.err) return pick + errBox(L.err, 'kpim-lock-reload');
    if (!L.rows) return pick + loadingBox('Loading ' + mLabel(m) + '…');
    const n = s => L.rows.filter(r => r.status === s).length;
    const stats = `<div class="kpi-grid mt-16">${statCard('Awaiting approval', String(n('submitted')), 'reports', n('submitted') ? 'warning' : '')}${statCard('Revision requested', String(n('revision')), 'reports', n('revision') ? 'danger' : '')}${statCard('Approved', String(n('approved')), 'ready to lock', 'success')}${statCard('Locked', String(n('locked')), 'final', '')}</div>`;
    const bar = `<div class="kpim-bar"><span class="kpim-muted">${L.rows.length} KPI report${L.rows.length === 1 ? '' : 's'} for ${esc(mLabel(m))}</span>
      <button type="button" class="btn primary" data-action="kpim-lock-month"${n('approved') ? '' : ' disabled'}>${icon('check', 15)}<span>Lock approved KPIs</span></button></div>`;
    if (!L.rows.length) return pick + stats + emptyState('check', 'Nothing reported for this month', 'No KPI reports have been sent for approval for ' + mLabel(m) + '.');
    return pick + stats + bar + `<div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>Person</th><th>KPI</th><th class="num">Target</th><th>Actual</th><th>Status</th><th>Note</th><th>Reopen</th></tr></thead><tbody>
      ${L.rows.map(r => `<tr><td>${esc(r.emp_name || r.enroll)}<br><small class="kpim-muted">${esc(r.enroll)}</small></td>
        <td>${esc(r.kpi_code)}${r.kpi_name ? ' — ' + esc(r.kpi_name) : ''}</td>
        <td class="num">${esc(r.target || '—')}${unitTxt(r.unit)}</td>
        <td class="num">${esc(r.actual)}${unitTxt(r.unit)}</td>
        <td>${statusBadge(r.status)}</td>
        <td><small>${esc(r.reopen_reason ? 'Reopened: ' + r.reopen_reason : (r.decision_note || ''))}</small></td>
        <td class="kpim-actions">${r.status === 'locked' ? `<input class="input kpim-reopen-reason" aria-label="Reason for reopening" placeholder="Reason"> <button type="button" class="btn sm" data-action="kpim-reopen" data-id="${esc(r.id)}">Reopen</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  /* ---------- delegation: an approver names one person to decide for them while away ---------- */
  const todayDhaka = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  function addDays(ymd, n) {
    const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + n);
    const p = x => String(x).padStart(2, '0');
    return [d.getFullYear(), p(d.getMonth() + 1), p(d.getDate())].join('-');
  }
  function loadDeleg() {
    if (!cloud.sb || !K.init || !K.init.me) return;
    K.deleg = Object.assign({}, K.deleg, { busy: true, err: '' });
    refresh('kpi');
    const me = K.init.me.enroll, today = todayDhaka();
    Promise.all([
      cloud.sb.from('kpi_delegations').select('*').eq('approver_enroll', me).gte('ends_on', today).order('starts_on', { ascending: true }).limit(5),
      K.deleg.emps ? Promise.resolve({ data: K.deleg.emps }) : cloud.sb.from('employees').select('enroll,name').eq('active', true).order('name', { ascending: true }).limit(1000)
    ]).then(([d, e]) => {
      if (d.error) throw d.error;
      if (e.error) throw e.error;
      K.deleg = { rows: d.data || [], emps: (e.data || []).filter(x => x.enroll !== me), busy: false, err: '' };
    }).catch(e => {
      K.deleg = Object.assign({}, K.deleg, { rows: K.deleg.rows || [], busy: false, err: e.message || 'Could not load the delegate.' });
    }).finally(() => refresh('kpi'));
  }
  function delegHtml() {
    const D = K.deleg;
    if (D.err) return errBox(D.err, 'kpim-deleg-reload');
    if (!D.rows) return loadingBox('Loading your delegate…');
    const cur = D.rows[0], emps = D.emps || [];
    /* a supervisor chooses from their own team and their own supervisor; someone with no reports has nothing to delegate */
    const all = typeof seesAll !== 'function' || seesAll() || isStrategic(), sup = all ? null : supervisorOf(cloud.me);
    if (!all && !cur && !mySubordinates().length) return '';
    const team = all ? [] : myTeamPeople().map(e => e.enroll).concat(sup ? [sup.enroll] : []);
    const pick = all ? emps : emps.filter(e => team.indexOf(e.enroll) !== -1);
    const from = todayDhaka(), to = addDays(from, 7);
    const who = id => { const e = emps.find(x => x.enroll === id); return e ? esc(e.name) + ' (' + esc(e.enroll) + ')' : esc(id); };
    const status = cur ? `<b>${who(cur.delegate_enroll)}</b> decides your team's reports from ${esc(cur.starts_on)} to ${esc(cur.ends_on)}.` : 'No delegate is set, so reports wait for you.';
    return `<div class="card kpim-deleg mt-16"><div class="kpim-h"><h3>Away? Name a delegate</h3></div>
      <p class="kpim-note">${status} Your delegate can approve or ask for a revision on your team's reports during that time. One delegate, up to 90 days.</p>
      <div class="kpim-deleg-form">
        <select id="kpimDelegate" class="input filter-select" aria-label="Delegate">${pick.map(e => `<option value="${esc(e.enroll)}">${esc(e.name)} (${esc(e.enroll)})</option>`).join('')}</select>
        <input id="kpimDelFrom" type="date" class="input" value="${from}" aria-label="From">
        <input id="kpimDelTo" type="date" class="input" value="${to}" aria-label="To">
        <button type="button" class="btn primary" data-action="kpim-deleg-save">Save delegate</button>
        ${cur ? '<button type="button" class="btn" data-action="kpim-deleg-clear">Clear</button>' : ''}
      </div></div>`;
  }
  function delegSave() {
    const d = document.getElementById('kpimDelegate').value, f = document.getElementById('kpimDelFrom').value, t = document.getElementById('kpimDelTo').value;
    if (!d || !f || !t) { toast('Choose a delegate and the dates.', 'warning'); return; }
    cloud.sb.rpc('kpi_delegate_set', { p_delegate: d, p_from: f, p_to: t })
      .then(r => { if (r.error) throw r.error; toast('Delegate saved.', 'success'); loadDeleg(); loadTeam(); })
      .catch(e => toast(e.message || 'Could not save the delegate.', 'danger'));
  }
  function delegClear() {
    cloud.sb.rpc('kpi_delegate_clear')
      .then(r => { if (r.error) throw r.error; toast('Delegate cleared.', 'success'); loadDeleg(); loadTeam(); })
      .catch(e => toast(e.message || 'Could not clear the delegate.', 'danger'));
  }
  /* the deadline, and whether it is overdue or was passed up to the supervisor's supervisor */
  function dueCell(r) {
    const due = r.due_at ? new Date(r.due_at) : null;
    const over = !!due && due < new Date();
    return `<small>${due ? esc(due.toLocaleDateString('en-GB')) : '—'}</small> ${over ? badge('Overdue', 'danger') : ''} ${r.escalated_from ? badge('Escalated', 'info') : ''}`;
  }
  /* the approver's view of revisions the person has not answered by the deadline */
  function watchHtml() {
    const w = (K.team && K.team.watch) || [];
    if (!w.length) return '';
    return `<div class="card mt-16"><div class="kpim-h"><h3>Revisions not answered on time</h3></div>
      <p class="kpim-note">These reports were sent back for correction and the deadline has passed. Nothing to do here: the person needs to send them again.</p>
      <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>Person</th><th>KPI</th><th>Due</th><th></th><th></th></tr></thead><tbody>
      ${w.map(r => `<tr><td>${esc(r.emp_name || r.enroll)}</td><td>${esc(r.kpi_code)}</td>
        <td><small>${esc(new Date(r.revision_due_at).toLocaleDateString('en-GB'))}</small></td>
        <td>${r.revision_escalated_at ? badge('Escalated', 'info') : badge('Overdue', 'danger')}</td>
        <td><button type="button" class="btn sm" data-action="kpim-draft-mail" data-id="${esc(r.id)}">Draft email</button></td></tr>`).join('')}
      </tbody></table></div></div>`;
  }
  function renderTeam() {
    const T = K.team;
    if (T.err) return errBox(T.err, 'kpim-team-reload');
    if (!T.rows) return loadingBox('Loading approvals…');
    if (!T.rows.length) return emptyState('check', 'Nothing waiting for you', 'KPI reports from people who report to you appear here when they are sent for approval.');
    /* one block per person and month, in the order the reports are due */
    const groups = []; T.rows.forEach(r => { const k = teamKey(r); let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, rows: [] }); g.rows.push(r); });
    const head = g => { const r = g.rows[0], n = g.rows.length; return `<tr class="kpim-grp"><td colspan="8"><b>${esc(r.emp_name || r.enroll)}</b> <small class="kpim-muted">${esc(mLabel(String(r.month).slice(0, 7)))} · ${n} KPI${n === 1 ? '' : 's'} waiting</small>${n > 1 ? ` <button type="button" class="btn sm primary" data-action="kpim-team-all" data-key="${esc(g.k)}">Approve all ${n}</button>` : ''}</td></tr>`; };
    return `<p class="kpim-note">Approve one KPI, or a person’s whole report with <b>Approve all</b>. To ask for a revision, write a note explaining what to change.</p>
      <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>Person</th><th>KPI</th><th class="num">Target</th><th>Achievement</th><th>Sent</th><th>Decide by</th><th>Note (needed for a revision)</th><th></th></tr></thead><tbody>
      ${groups.map(g => head(g) + g.rows.map(r => `<tr><td>${esc(r.emp_name || r.enroll)}<br><small class="kpim-muted">${esc(r.enroll)} · ${esc(mLabel(String(r.month).slice(0, 7)))}${r.approver_enroll && r.approver_enroll !== K.init.me.enroll ? '<br>Supervisor: ' + esc(nameOfEnroll(r.approver_enroll)) : ''}</small></td>
        <td>${esc(r.kpi_code)}${r.kpi_name ? ' — ' + esc(r.kpi_name) : ''}</td>
        <td class="num">${esc(r.target || '—')}${unitTxt(r.unit)}</td>
        <td class="num">${esc(r.actual)}${unitTxt(r.unit)}</td>
        <td><small>${esc(new Date(r.submitted_at).toLocaleDateString('en-GB'))}</small></td>
        <td>${dueCell(r)}</td>
        <td><input class="input kpim-team-note" aria-label="Note for the person"></td>
        <td class="kpim-actions"><button type="button" class="btn sm primary" data-action="kpim-team-decide" data-id="${esc(r.id)}" data-decision="approved">Approve</button>
          <button type="button" class="btn sm" data-action="kpim-team-decide" data-id="${esc(r.id)}" data-decision="revision">Ask for revision</button></td></tr>`).join('')).join('')}
      </tbody></table></div>`;
  }

  /* ---------- employee: the form ---------- */
  function actRow(a) {
    a = a || {};
    return `<tr data-row>
      <td class="kpim-n"><span></span><button type="button" class="kpim-del" data-action="kpim-del-row" title="Remove this row" aria-label="Remove this row">×</button></td>
      <td><input type="date" class="input" data-a="adate" value="${esc(a.adate)}" aria-label="Start date"></td>
      <td><input type="date" class="input" data-a="edate" value="${esc(a.edate)}" aria-label="End date"></td>
      <td><textarea class="input" rows="1" data-a="act" aria-label="Activity done">${esc(a.act)}</textarea></td>
      <td><input type="url" class="input" data-a="evid" placeholder="https:// (required)" value="${esc(a.evid)}" aria-label="Evidence link"></td></tr>`;
  }
  function actsTable(code, rows) {
    return `<div class="table-wrap flat"><table class="data-table kpim-acts">
      <thead><tr><th class="kpim-n">#</th><th style="width:150px">Start date</th><th style="width:150px">End date <small>(blank = one day)</small></th><th>Activity done (what &amp; where)</th><th style="width:30%">Evidence link</th></tr></thead>
      <tbody>${(rows.length ? rows : [{}]).map(actRow).join('')}</tbody></table></div>
      <button type="button" class="btn sm mt-8" data-action="kpim-add-row" data-code="${esc(code)}">${icon('plus', 14)}<span>Add activity row</span></button>`;
  }
  function reviewHtml(k, dr) {
    const v = k.rev;
    if (!v || !v.review || !v.review.length) return '';
    const draft = {}; ((dr && dr.review) || []).forEach(r => { draft[r.key] = r; });
    return `<div class="kpim-sec">Review – brand revenue you check</div>
      <p class="kpim-note">Correct an achievement if needed and tick <b>Lock</b> to approve it (once locked nobody can change it), then press Submit.</p>
      <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>Brand</th><th>Entered by</th><th class="num">Target</th><th>Achievement (${esc(k.uom || '')})</th><th>Lock</th></tr></thead><tbody>
      ${v.review.map(r => {
        const c = `<td>${esc(r.sbu)}</td><td>${esc(r.who)}${r.note ? `<br><small class="kpim-muted">${esc(r.note)}</small>` : ''}</td><td class="num">${esc(r.target)}</td>`;
        if (!r.submitted) return `<tr>${c}<td colspan="2"><i class="kpim-muted">Not submitted yet</i></td></tr>`;
        if (r.locked) return `<tr>${c}<td>${esc(r.ach)}</td><td>🔒 Locked</td></tr>`;
        const d = draft[r.key];
        return `<tr data-rv="${esc(r.key)}">${c}<td><input class="input kpim-rva" inputmode="decimal" value="${esc(d ? d.ach : r.ach)}"></td>
          <td><label class="kpim-lock"><input type="checkbox" class="kpim-rvl"${d && d.lock ? ' checked' : ''}> Lock</label></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }
  /* the revenue KPI, filled in from approved Marketing Led Revenue reports */
  function mlrCard(k, d) {
    const v = k.rev, u = unitTxt(k.uom), pct = v.ach !== '' && +v.target > 0 ? pctTxt(Math.min(1, v.ach / v.target)) : '';
    const st = p => (p.approved ? badge('Approved', 'success') + ' ' : '') + (p.waiting ? badge('Waiting to approve', 'warning') : p.back ? badge('Sent back', 'danger') : p.approved ? '' : badge('Not sent yet', 'neutral'));
    return `<div class="card kpim-card" data-code="${esc(k.code)}">
      <div class="kpim-h"><h3>${esc(k.code)} — ${esc(k.name)}</h3>${badge('Fills in by itself', 'info')}</div>
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b>${k.wt !== '' ? ' · Weight: ' + esc(pctTxt(k.wt)) : ''}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(d.month.label)}: <b>${k.target !== '' ? esc(k.target) + u : 'not set'}</b></span>
        <span class="kpim-pill${v.ach !== '' ? ' wt' : ' dim'}">Achievement: <b>${v.ach !== '' ? esc(v.ach) + u + (pct ? ' (' + esc(pct) + ')' : '') : 'nothing to count yet'}</b></span>
        ${scorePill(k)}${v.unapproved !== '' ? badge('Waiting to approve' + (v.unapproved !== v.ach ? ': ' + v.unapproved + u : ''), 'warning') : ''}
        ${v.waiting !== '' ? `<span class="kpim-pill">Not counted yet, waiting to approve: <b>${esc(v.waiting) + u}</b></span>` : ''}</div>
      <div class="callout kpim-auto">${icon('sparkle', 16)}<div>This KPI is ${esc(v.desc)}. You do not type it here.${v.unapproved !== '' ? ' It already counts; the CBDO’s approval is still open.' : ''}${v.waiting !== '' ? ' The waiting amount counts as soon as ' + (v.approvers ? '<b>' + esc(v.approvers) + '</b> approves it' : 'it is approved') + '.' : ''}
        <div class="mt-8"><button type="button" class="btn sm" data-action="kpim-open" data-view="mlr">Open Marketing Led Revenue</button></div></div></div>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Brand</th><th>Sent by</th><th>Status</th><th class="num">Counted (${esc(k.uom || '')})</th></tr></thead><tbody>
        ${v.parts.map(p => `<tr><td>${esc(p.sbu)}</td><td>${esc(p.who || '—')}</td><td>${st(p)}</td><td class="num">${p.submitted ? esc(p.ach) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  /* CRM's Customer Acquisition, added up from the Brand team */
  function acqCard(k, d) {
    const v = k.rev, u = unitTxt(k.uom), got = v.parts.filter(p => p.submitted).length;
    const st = p => !p.submitted ? badge('Not submitted yet', 'neutral') : p.status === 'approved' || p.status === 'locked' ? badge('Approved', 'success') : p.status === 'revision' ? badge('Sent back', 'danger') : badge('Submitted', 'info');
    return `<div class="card kpim-card" data-code="${esc(k.code)}">
      <div class="kpim-h"><h3>${esc(k.code)} — ${esc(k.name)}</h3>${badge('Fills in by itself', 'info')}</div>
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b>${k.wt !== '' ? ' · Weight: ' + esc(pctTxt(k.wt)) : ''}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(d.month.label)}, sum of the brands: <b>${k.target !== '' ? esc(k.target) + u : 'not set'}</b></span>
        <span class="kpim-pill${v.ach !== '' ? ' wt' : ' dim'}">Achievement: <b>${v.ach !== '' ? esc(v.ach) + u : 'nothing submitted yet'}</b></span>${scorePill(k)}</div>
      <div class="callout kpim-auto">${icon('sparkle', 16)}<div>This KPI is the sum of the Brand team’s Customer Acquisition: their targets make your target and their achievements make yours. You do not type it here: it updates as soon as a brand figure is submitted or corrected. <b>${got} of ${v.parts.length}</b> have submitted.</div></div>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Brand team member</th><th>Status</th><th class="num">Target</th><th class="num">Achievement</th></tr></thead><tbody>
        ${v.parts.map(p => `<tr><td>${esc(p.who)}</td><td>${st(p)}</td><td class="num">${p.target === '' ? '—' : esc(p.target)}</td><td class="num">${p.submitted ? esc(p.ach) : '—'}</td></tr>`).join('')}
        <tr><td colspan="2"><b>Total</b></td><td class="num"><b>${v.target === '' ? '—' : esc(v.target)}</b></td><td class="num"><b>${v.ach === '' ? '—' : esc(v.ach)}</b></td></tr></tbody></table></div></div>`;
  }
  /* ---------- the score while typing: achievement ÷ target (at most 100%) × weight, as on every score page ---------- */
  function scoreNow(k, typed) {
    const v = k.rev, auto = v && (v.type === 'copy' || v.type === 'sum'), wt = +k.wt || 0, target = auto ? (v.raw ? v.raw.target : v.target) : k.tval;
    const err = [], ach = auto ? (v.raw ? v.raw.ach : v.ach) : M.read(typed, k.uom, '', err), has = !err.length && ach != null && ach !== '';
    const p = has ? window.KPISCORE.calc.achOf(k.dir, target, ach) : null;
    return { wt, has, bad: err.length > 0, noTarget: target == null || target === '', p, score: p == null ? 0 : p * wt };
  }
  function typedOf(k) { const dr = K.draft && K.draft[k.code], v = k.rev; return dr && !(v && v.type === 'src' && v.locked) ? dr.ach : (k.saved || {}).ach; }
  function scoreTxt(k) {
    const s = scoreNow(k, typedOf(k)), of = ' of ' + esc(pctTxt(s.wt));
    return s.bad ? 'KPI score: <b>enter a number</b>' : !s.has ? 'KPI score: <b>—</b>' + of : s.p == null ? 'KPI score: <b>' + (s.noTarget ? 'no target set' : 'cannot be worked out') + '</b>' : 'KPI score: <b>' + esc(pctTxt(s.score)) + '</b>' + of + ' <small>(' + esc(pctTxt(s.p)) + ' achieved)</small>';
  }
  const scorePill = k => k.wt === '' || !window.KPISCORE ? '' : `<span class="kpim-pill kpim-sc" data-kpim-score="${esc(k.code)}">${scoreTxt(k)}</span>`;
  function totalTxt(d) {
    if (!window.KPISCORE) return d.kpis.length + ' KPIs for ' + esc(d.month.label);
    const l = d.kpis.map(k => scoreNow(k, typedOf(k))), sum = f => l.reduce((a, s) => a + f(s), 0), n = l.filter(s => s.has).length;
    return `<span class="kpim-total">Total KPI score <b>${n ? esc(pctTxt(sum(s => s.score))) : '—'}</b> of ${esc(pctTxt(sum(s => s.wt)))}</span><small>${n} of ${d.kpis.length} KPIs filled in · ${esc(d.month.label)}</small>`;
  }
  /* only the figures change, so the cursor stays where it is */
  function liveScore() {
    if (!K.data) return;
    $$('[data-kpim-score]').forEach(el => { const k = K.data.kpis.find(x => x.code === el.dataset.kpimScore); if (k) el.innerHTML = scoreTxt(k); });
    const t = document.getElementById('kpimTotal'); if (t) t.innerHTML = totalTxt(K.data);
  }
  function autoCard(k, d, dr) {
    if (k.rev.acq) return acqCard(k, d);
    if (k.rev.mlr) return mlrCard(k, d);
    const v = k.rev, s = k.saved || {}, auto = v.type !== 'src', u = unitTxt(k.uom);
    let h = `<div class="card kpim-card" data-code="${esc(k.code)}">
      <div class="kpim-h"><h3>${esc(k.code)} — ${esc(k.name)}</h3>${badge(auto ? 'Filled automatically' : 'Locked', auto ? 'info' : 'neutral')}</div>
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b>${k.wt !== '' ? ' · Weight: ' + esc(pctTxt(k.wt)) : ''}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(d.month.label)}: <b>${k.target !== '' ? esc(k.target) + u : 'not set'}</b></span>
        <span class="kpim-pill dim">Achievement: <b>${auto ? (v.ach !== '' ? esc(v.ach) + u : 'nothing entered yet') : (s.ach ? esc(s.ach) + u : '—')}</b></span>${scorePill(k)}</div>`;
    if (auto) {
      h += `<div class="callout kpim-auto">${icon('sparkle', 16)}<div>Filled automatically – ${esc(v.desc)}. You do not need to enter this KPI: it updates as soon as the brand figures change.</div></div>
        <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>Brand</th><th>Entered by</th><th class="num">Target</th><th class="num">Achievement</th></tr></thead><tbody>
        ${v.parts.map(p => `<tr><td>${esc(p.sbu)}${p.locked ? ' 🔒' : ''}</td><td>${esc(p.who)}</td><td class="num">${esc(p.target)}</td><td class="num">${p.submitted ? esc(p.ach) : '<i class="kpim-muted">not yet</i>'}</td></tr>`).join('')}
        </tbody></table></div>`;
      if (v.acts && v.acts.length) h += `<details class="kpim-det"><summary>Activities &amp; evidence from the brands (${v.acts.length})</summary>${v.acts.map((a, i) => `<p>${i + 1}. ${esc(a.act)} · ${esc(a.date)} · ${linkify(a.evid)}</p>`).join('')}</details>`;
    } else h += `<div class="callout kpim-auto">${icon('shield', 16)}<div>${esc(v.sbu)} figure ${esc(v.note)}. It can no longer be changed.</div></div>`;
    return h + reviewHtml(k, dr) + '</div>';
  }
  function srcNote(k) {
    const v = k.rev;
    if (!v || v.type !== 'src') return '';
    return `<div class="callout kpim-auto">${icon('target', 16)}<div>You enter <b>${esc(v.sbu)}</b>’s Marketing-Led Revenue for the whole brand.${v.open && v.partner ? ' Whoever submits first between you and ' + esc(v.partner) + ' enters it; the other one reviews it.' : ''}${v.reviewers ? ' Reviewed by ' + esc(v.reviewers) + '.' : ''}${v.note ? ' <b>' + esc(v.note) + '</b>' : ''}</div></div>`;
  }
  function kpiCard(k, d, i) {
    const dr = K.draft && K.draft[k.code];
    if (k.rev && (k.rev.type === 'copy' || k.rev.type === 'sum' || (k.rev.type === 'src' && k.rev.locked))) return autoCard(k, d, dr);
    const s = k.saved || {}, p = dr ? [dr.p1, dr.p2, dr.p3] : (s.p || ['', '', '']);
    const ach = dr ? dr.ach : s.ach, rows = dr ? dr.acts : (s.acts || []);
    const unit = k.uom ? `<span class="kpim-unit">${esc(k.uom)}</span>` : '';
    return `<div class="card kpim-card" data-code="${esc(k.code)}">
      <div class="kpim-h"><h3>${esc(k.code)} — ${esc(k.name)}</h3>${k.saved && k.saved.p ? badge('Saved', 'success') : ''}${apprBadge(k.code)}</div>
      ${apprNote(k.code)}
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b> · Frequency: ${esc(k.freq || '—')}${k.dir ? ' · Better when: ' + (String(k.dir).toLowerCase() === 'min' ? 'lower' : 'higher') : ''}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(d.month.label)}: <b>${k.target !== '' ? esc(k.target) + unitTxt(k.uom) : 'not set'}</b></span>
        ${k.wt !== '' ? `<span class="kpim-pill wt">Weight: <b>${esc(pctTxt(k.wt))}</b> of your KPI score</span>` : ''}</div>
      ${srcNote(k)}
      <details class="kpim-det"${i === 0 ? ' open' : ''}><summary>Target definition &amp; KPI description</summary>
        ${k.tdef ? `<p><b>Target:</b> ${esc(k.tdef)}</p>` : ''}${k.desc ? `<p><b>Description:</b> ${esc(k.desc)}</p>` : ''}
        ${k.measure ? `<p><b>How it is measured:</b> ${esc(k.measure)}</p>` : ''}${k.evreq ? `<p><b>Evidence required:</b> ${esc(k.evreq)}</p>` : ''}</details>
      <div class="kpim-sec">Achievement – ${esc(d.month.label)}</div>
      <div class="kpim-line"><div class="kpim-ach"><input class="input" data-f="ach" inputmode="decimal" value="${esc(ach)}"${isPct(k.uom) ? ' placeholder="e.g. 10 or 10% (not 0.1)"' : ''} aria-label="Achievement">${unit}</div>${scorePill(k)}</div>
      <div class="kpim-sec">Activities &amp; evidence – ${esc(d.month.label)}</div>
      <p class="kpim-note">Add a row per activity, each with an evidence link. Dates: start + end for work over several days, start only for one day, both blank when it ran across the whole month. One row with one evidence file can cover a month's result.</p>
      ${actsTable(k.code, rows)}
      <div class="kpim-sec">Planned achievement – next 3 months</div>
      <p class="kpim-note">Optional where a target is set. <b class="kpim-req">Required</b> where the month has no target yet.</p>
      <div class="kpim-plans">${d.next.map((n, j) => {
        const req = k.nextTargets[j] === '';
        return `<div class="field"><label>${esc(n.label)} · ${req ? '<span class="kpim-req">no target – enter yours *</span>' : 'target ' + esc(k.nextTargets[j])}</label>
          <div class="kpim-ach"><input class="input" data-f="p${j + 1}" inputmode="decimal"${req ? ' data-req="1" placeholder="Required"' : ''} value="${esc(p[j])}">${unit}</div></div>`;
      }).join('')}</div>
    </div>`;
  }
  /* read the form (validate = mark and list problems) */
  function collect(validate) {
    const errs = [], entries = [];
    $$('#kpimForm .kpim-card').forEach(c => {
      const code = c.dataset.code, e = { code, acts: [], review: [] };
      $$('[data-f]', c).forEach(x => {
        e[x.dataset.f] = x.value.trim();
        if (validate && x.dataset.req && !x.value.trim()) { x.classList.add('kpim-bad'); errs.push(code + ': enter your planned target for the month with no target'); }
      });
      $$('tr[data-row]', c).forEach((tr, i) => {
        const a = {};
        $$('[data-a]', tr).forEach(x => { a[x.dataset.a] = x.value.trim(); });
        if (!a.adate && !a.edate && !a.act && !a.evid) return;
        if (validate) {
          const bad = (f, msg) => { tr.querySelector('[data-a=' + f + ']').classList.add('kpim-bad'); errs.push(code + ' row ' + (i + 1) + ': ' + msg); };
          if (a.adate && a.edate && a.edate < a.adate) bad('edate', 'end date is before the start date');
          if (!a.act) bad('act', 'activity done missing');
          if (!/^https?:\/\/\S+/i.test(a.evid)) bad('evid', 'evidence link required (http:// or https://)');
        }
        e.acts.push(a);
      });
      $$('tr[data-rv]', c).forEach(tr => e.review.push({ key: tr.dataset.rv, ach: tr.querySelector('.kpim-rva').value.trim(), lock: tr.querySelector('.kpim-rvl').checked }));
      entries.push(e);
    });
    return { entries, errs };
  }
  /* keep what the person typed when the page is drawn again */
  function captureDraft() {
    if (!document.getElementById('kpimForm') || !K.data) return;
    const d = {};
    collect(false).entries.forEach(e => { d[e.code] = e; });
    K.draft = d;
  }
  function renderPage() {
    captureDraft();
    const months = K.init && K.init.months ? K.init.months : [];
    const seesTeam = !!window.KPISCORE && window.KPISCORE.allowed();
    const seesCbdo = !!window.CBDOKPI && window.CBDOKPI.allowed();
    const tab = activeTab('kpi', seesCbdo && cloud.me.function_key === 'cbdo' && K.init && !K.init.kpis ? 'cbdokpi' : 'report');   /* the CBDO reports in the CBDO's KPI tab */
    if (!K.cfg.loaded) cfgReady();
    const tools = on() && K.init && K.init.kpis && tab === 'report' ? `<select class="input" data-kpim-change="month" aria-label="Reporting month">${((K.init && K.init.report) || months).map(m => `<option value="${esc(m.key)}"${m.key === K.month ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
      <button type="button" class="btn" data-action="kpim-reload">${icon('activity', 15)}<span>Refresh</span></button>` : '';
    const head = pageHead('My work', 'My KPIs', 'Report each KPI for the month: achievement, the activities behind it with evidence, and your plan for the next three months. You can come back and update the month any time.', tools);
    if (!on()) return head + emptyState('target', 'Sign in to report your KPIs', 'My KPIs works with your MMS sign-in, so your report is saved under your own Enroll ID.');
    if (isGuest()) return head + emptyState('target', 'No KPIs for this account', 'KPIs are reported by marketing team members on the team list.');
    ensureInit();
    if (K.initErr) return head + errBox(K.initErr, 'kpim-retry');
    if (!K.init) return head + loadingBox('Loading your KPIs…');
    const tabs = renderTabs('kpi', [{ id: 'report', label: 'Submit KPIs' }, { id: 'history', label: 'Previous KPIs' }, { id: 'score', label: 'MMS score' }, { id: 'approvals', label: 'Team approvals' }]
      .concat(seesCbdo ? [{ id: 'cbdokpi', label: 'CBDO\'s KPI' }] : [])
      .concat(seesTeam ? [{ id: 'cbdo', label: 'Marketing Team KPI' }] : [])
      .concat(canLockKpi() ? [{ id: 'team', label: 'Team scores' }, { id: 'lock', label: 'Month lock' }] : []), tab);
    if (tab === 'team' && canLockKpi()) return head + tabs + renderTeamScores();
    if (tab === 'cbdokpi' && seesCbdo) return head + tabs + window.CBDOKPI.render();
    if (tab === 'cbdo' && seesTeam) return head + tabs + window.KPISCORE.render();
    if (tab === 'approvals') {
      if (K.team.rows === null && !K.team.busy && !K.team.err) setTimeout(loadTeam, 0);
      if (!K.deleg.rows && !K.deleg.busy && !K.deleg.err) setTimeout(loadDeleg, 0);
      return head + tabs + delegHtml() + watchHtml() + renderTeam();
    }
    if (tab === 'lock' && canLockKpi()) { if (!K.lock.rows && !K.lock.busy && !K.lock.err) setTimeout(loadLock, 0); return head + tabs + renderLock(); }
    if (tab === 'score') return head + tabs + renderScore();
    if (!K.init.kpis && seesCbdo && cloud.me.function_key === 'cbdo') return head + tabs + emptyState('target', 'Your KPIs are in the CBDO\'s KPI tab', 'Open the CBDO\'s KPI tab above to enter and submit them.');
    if (!K.init.kpis) return head + tabs + emptyState('target', 'No KPIs set for you yet', 'Your Enroll ID ' + K.init.me.enroll + ' has no KPIs in the KPI List. Ask Strategic Planning to add them.');
    if (tab === 'history') return head + tabs + renderHistory();
    if (K.err) return head + tabs + errBox(K.err, 'kpim-reload');
    if (K.loading || !K.data) return head + tabs + loadingBox('Loading ' + ((months.find(m => m.key === K.month) || {}).label || 'the month') + '…');
    const d = K.data, msg = K.msg ? `<div class="callout kpim-${K.msg.tone}">${icon(K.msg.tone === 'ok' ? 'check' : 'alert', 18)}<div>${K.msg.html}</div></div>` : '';
    const on27 = [openNote()].concat(window.MMSDUE ? window.MMSDUE.notes('kpi') : []).filter(Boolean);
    return head + tabs + msg + on27.map(t => `<div class="callout">${icon('calendar', 18)}<div>${esc(t)}</div></div>`).join('') + revBanner() + `
      <div class="card kpim-who"><b>${esc(d.emp)}</b> · ${esc(d.func)} · Enroll ${esc(d.enroll)}<br>
        <span class="kpim-muted">Reporting month: <b>${esc(d.month.label)}</b> · ${d.kpis.length} KPIs · fill what applies this month; leave the rest blank.</span></div>
      ${monthClosed(K.month) ? `<div class="callout kpim-err">${icon('alert', 18)}<div><b>${esc(d.month.label)} has ended, so its KPIs are locked.</b> You can read this report but not change it. Ask the System Admin if a figure needs to change.</div></div>` : ''}
      <form id="kpimForm" onsubmit="return false"><fieldset${monthClosed(K.month) ? ' disabled' : ''} style="border:0;padding:0;margin:0;min-width:0">${d.kpis.map((k, i) => kpiCard(k, d, i)).join('')}</fieldset></form>
      <div class="kpim-bar"><div id="kpimTotal" class="kpim-tot" aria-live="polite">${totalTxt(d)}</div>
        <button type="button" class="btn primary" data-action="kpim-save"${K.saving || monthClosed(K.month) ? ' disabled' : ''}>${icon('send', 15)}<span>${K.saving ? 'Saving…' : 'Submit KPI report'}</span></button></div>`;
  }
  function renum(tb) { $$('tr', tb).forEach((r, i) => { r.cells[0].firstChild.textContent = i + 1; }); }
  function afterRender() { $$('#kpimForm .kpim-acts tbody').forEach(renum); }
  function save() {
    if (!K.cfg.loaded) { cfgReady().then(save); return; }
    if (monthClosed(K.month)) { toast('This month has ended, so its KPIs are locked. Ask the System Admin.', 'warning'); renderView(); return; }
    if (monthNotOpen(K.month)) { toast('Reporting for ' + mLabel(K.month) + ' opens on ' + K.cfg.openDay + ' ' + mLabel(K.month) + '.', 'warning'); return; }
    $$('#kpimForm .kpim-bad').forEach(x => x.classList.remove('kpim-bad'));
    const c = collect(true);
    if (c.errs.length) {
      K.msg = { tone: 'err', html: 'Please fix ' + c.errs.length + ' item' + (c.errs.length > 1 ? 's' : '') + ' (marked in red):<br>' + c.errs.slice(0, 8).map(esc).join('<br>') + (c.errs.length > 8 ? '<br>…' : '') };
      const keep = c.entries; K.draft = {}; keep.forEach(e => { K.draft[e.code] = e; });
      renderView(); setTimeout(() => c.errs.length && collect(true), 0); window.scrollTo(0, 0); return;
    }
    K.saving = true; K.msg = null; renderView();
    const monthLabel = K.data.month.label, sent = approvalItems(c.entries);
    call('submit', { month: K.month, entries: c.entries }).then(r => sendForApproval(sent).then(err => {
      const sentOk = !err && sent.length > 0;
      K.adm.rows = null;   /* Admin → KPI Responses reads the new report the next time it is opened */
      K.msg = { tone: (err || (r.short && r.short.length)) ? 'err' : 'ok', html: 'Saved ' + r.n + ' KPI' + (r.n === 1 ? '' : 's') + ' for ' + esc(monthLabel) + '. Thank you! You can update and submit again any time this month.'
        + (err ? '<br><b>Not yet sent to your supervisor for approval:</b> ' + esc(err) + ' Press Submit KPI report again to retry.' : sentOk ? ' Sent to your supervisor for approval.' : '') };
      toast(err ? 'Saved, but not sent for approval.' : 'KPI report saved.', err ? 'warning' : 'success');
      K.saving = false; K.hist.data = null; loadMonth(K.month);
    })).catch(e => {
      K.saving = false; K.msg = { tone: 'err', html: esc(e.message) };
      renderView(); window.scrollTo(0, 0);
    });
  }

  /* ---------- employee: Previous KPIs (submitted and pending, month by month) ---------- */
  function loadHist() {
    const h = K.hist;
    h.busy = true; h.err = ''; refresh('kpi');
    call('history').then(d => {
      h.data = d;
      if (!h.month || d.months.indexOf(h.month) === -1) h.month = d.months[0] || '';
    }).catch(e => { h.err = e.message; }).finally(() => { h.busy = false; refresh('kpi'); });
  }
  /* reports of month m, plus a "pending" line for each KPI in the list with no report that month */
  function monthLines(rows, kpis, m, keyOf, waits) {
    const mine = rows.filter(r => r.month === m), have = {};
    mine.forEach(r => { have[keyOf(r)] = 1; });
    const pend = kpis.filter(k => !have[keyOf(k)]).map(k => ({ pending: true, month: m, enroll: k.enroll, emp: k.emp, func: k.func, code: k.code, name: k.name,
      uom: k.uom, target: k.targets[m] || '', wt: k.wt, rev: k.rev, type: 'Pending', wait: k.rev && waits ? waits[k.enroll + '|' + m] : undefined }));   /* wait: a number (0: nothing sent yet) when the KPI fills in by itself */
    return { rows: mine, pend };
  }
  /* KPI score (0 to 1): the sum of capped achievement × weight; null when nothing is reported. Kept apart from the MMS score. */
  const kpiScoreOf = rows => rows.length ? Math.min(1, rows.reduce((a, r) => a + (+r.wsc || 0), 0)) : null;
  /* the bands of the KPI report format */
  const scoreBand = v => v >= 0.95 - 1e-9 ? ['Excellent', 'success'] : v >= 0.8 - 1e-9 ? ['Acceptable', 'info'] : v >= 0.6 - 1e-9 ? ['Risk', 'warning'] : ['Critical', 'danger'];
  const waitTxt = r => r.wait ? r.wait + unitTxt(r.uom) + ' waiting to approve' : r.wait === 0 ? 'fills in from Marketing Led Revenue' : '';
  /* a revenue row that already counts while the CBDO's approval is open (the database writes it in the remark) */
  const unapproved = r => r.type === 'Auto' && /waiting to approve/i.test(r.remark || '');
  const openMark = r => unapproved(r) ? '<br>' + badge('Waiting to approve', 'warning') : '';
  const statusBadgeOf = r => r.pending ? badge(r.wait ? 'Waiting to approve' : 'Pending', 'warning') : r.type === 'Auto' ? badge('Filled automatically', 'info') : badge('Submitted', 'success');
  function renderHistory() {
    const h = K.hist;
    if (!h.data && !h.busy && !h.err) loadHist();
    if (h.err) return errBox(h.err, 'kpim-hist-reload');
    if (!h.data) return loadingBox('Loading your previous KPIs…');
    const d = h.data, m = h.month, byCode = r => r.code;
    if (!d.months.length) return emptyState('target', 'Nothing yet', 'Your KPI reports will appear here month by month.');
    const L = monthLines(d.rows, d.kpis, m, byCode, d.waits), open = d.open.indexOf(m) !== -1;
    const opts = d.months.map(x => { const q = monthLines(d.rows, d.kpis, x, byCode); return `<option value="${esc(x)}"${x === m ? ' selected' : ''}>${esc(mLabel(x))} · ${q.rows.length} submitted${q.pend.length ? ', ' + q.pend.length + ' pending' : ''}</option>`; }).join('');
    const score = kpiScoreOf(L.rows);
    const past = d.months.map(x => { const q = monthLines(d.rows, d.kpis, x, byCode), n = q.rows.length + q.pend.length;
      return !q.rows.length && !q.pend.some(p => String(p.target) !== '') ? null : { m: x, n, done: q.rows.length, v: kpiScoreOf(q.rows) }; }).filter(Boolean);
    const line = r => `<tr>
      <td>${statusBadgeOf(r)}</td>
      <td><b>${esc(r.code)}</b><br><small class="kpim-muted">${esc(r.name)}</small></td>
      <td class="num">${esc(r.target || '—')}${r.target ? unitTxt(r.uom) : ''}</td>
      <td class="num">${r.pending ? (waitTxt(r) ? `<small class="kpim-muted">${esc(waitTxt(r))}</small>` : '—') : esc(r.ach || '—') + (r.ach ? unitTxt(r.uom) : '') + openMark(r)}</td>
      <td class="num">${r.pending ? '—' : esc(pctTxt(r.cpct))}</td><td class="num">${esc(pctTxt(r.wt))}</td><td class="num">${r.pending ? '—' : esc(pctTxt(r.wsc))}</td>
      <td>${r.pending ? '' : r.check ? badge(r.check, r.check === 'Verified' ? 'success' : r.check === 'Rejected' ? 'danger' : 'warning') : '<span class="kpim-muted">—</span>'}</td>
      <td><small>${r.pending ? '' : esc(r.at)}</small></td>
      <td class="kpim-actions">${r.pending
        ? r.wait !== undefined ? '<button type="button" class="btn sm" data-action="kpim-open" data-view="mlr">Open revenue</button>' : (open && !monthClosed(m) && !monthNotOpen(m) ? `<button type="button" class="btn sm" data-action="kpim-report-month" data-month="${esc(m)}">Report now</button>` : `<small class="kpim-muted">${monthNotOpen(m) ? 'Opens on ' + K.cfg.openDay + ' ' + esc(mLabel(m)) : 'Month closed'}</small>`)
        : iconBtn('kpim-view', r.key, 'view', 'View')}</td></tr>`;
    return `
      <div class="toolbar mt-16">
        <select class="input filter-select" data-kpim-change="hist-month" aria-label="Month">${opts}</select>
        <div class="toolbar-spacer"></div>
        <button type="button" class="btn sm" data-action="kpim-hist-reload">${icon('activity', 14)}<span>Refresh</span></button>
        ${window.KPISCORE ? window.KPISCORE.ownButton(m) : ''}
      </div>
      <div class="stat-grid">
        ${statCard('My KPIs', String(L.rows.length + L.pend.length), mLabel(m))}
        ${statCard('Submitted', String(L.rows.length), 'reports this month', 'success')}
        ${statCard('Pending', String(L.pend.length), open ? 'still open for reporting' : 'month closed', L.pend.length ? 'danger' : '')}
        ${statCard('KPI score', score == null ? '—' : pctTxt(score), L.pend.length ? L.pend.length + ' KPI' + (L.pend.length > 1 ? 's' : '') + ' not reported count as 0' : 'sum of achievement × weight', score == null ? '' : scoreBand(score)[1])}
      </div>
      <div class="table-wrap mt-16"><table class="data-table kpim-adm">
        <thead><tr><th>Status</th><th class="kpim-kcol">KPI</th><th class="num">Target</th><th class="num">Achievement</th><th class="num">Ach %</th><th class="num">Weight</th><th class="num">Score</th><th>Manager check</th><th>Submitted</th><th></th></tr></thead>
        <tbody>${L.rows.concat(L.pend).map(line).join('') || `<tr><td colspan="10">${emptyState('target', 'No KPIs this month', 'There were no KPIs set for you in ' + mLabel(m) + '.')}</td></tr>`}</tbody>
      </table></div>
      ${past.length ? `<div class="card mt-16"><div class="kpim-h"><h3>KPI score by month</h3></div><p class="kpim-note">Each KPI: achievement ÷ target, never above 100%, × its weight. The KPI score is the sum of these. It is separate from your MMS score.</p>
        <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Month</th><th class="num">KPIs reported</th><th class="num">KPI score</th><th>Status</th></tr></thead><tbody>
        ${past.map(x => { const b = x.v == null ? ['Not reported', 'neutral'] : scoreBand(x.v); return `<tr><td>${esc(mLabel(x.m))}</td><td class="num">${x.done} of ${x.n}</td><td class="num">${x.v == null ? '—' : '<b>' + pctTxt(x.v) + '</b>'}</td><td>${badge(b[0], b[1])}${x.done && x.done < x.n ? ' ' + badge('Not complete', 'warning') : ''}</td></tr>`; }).join('')}
        </tbody></table></div></div>` : ''}
      <div class="callout mt-16">${icon('clipboard', 18)}<div>Months open for reporting: ${d.open.map(x => esc(mLabel(x))).join(' and ')}. A <b>Pending</b> KPI in an open month can still be reported with <b>Report now</b>. The Marketing Led Revenue KPI fills in by itself from the report sent in <b>Marketing Led Revenue</b>: at once when the CBDO is the supervisor (marked <b>Waiting to approve</b>), after approval for everyone else.</div></div>`;
  }

  /* ---------- admin: KPI Responses ---------- */
  function loadAdmin() {
    const a = K.adm;
    a.busy = true; a.err = ''; refresh('admin');
    call('responses').then(d => {
      a.rows = d.rows; a.kpis = d.kpis || []; a.open = d.open || []; a.checks = d.checks || []; a.waits = d.waits;
      const ms = admMonths();
      if (!a.month || (a.month !== 'all' && ms.indexOf(a.month) === -1)) a.month = ms[0] || 'all';
    }).catch(e => { a.err = e.message; }).finally(() => { a.busy = false; refresh('admin'); });
  }
  const mLabel = m => { if (!m || m === 'all') return 'All months'; const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); };
  function admMonths() { const a = K.adm; return [...new Set((a.rows || []).map(r => r.month).concat(a.open || []))].sort().reverse(); }
  /* submitted reports + (for one month) a pending line for every KPI nobody has reported */
  function admRows() {
    const a = K.adm, keyOf = r => String(r.enroll) + '|' + r.code;
    const keep = r => (!a.fn || r.func === a.fn) && (!a.emp || String(r.enroll) === a.emp);
    let sub = (a.rows || []).filter(r => (a.month === 'all' || r.month === a.month) && keep(r) && (!a.type || r.type === a.type));
    let pend = [];
    if (a.month !== 'all' && !a.type) pend = monthLines(a.rows || [], (a.kpis || []).filter(keep), a.month, keyOf, a.waits).pend;
    if (a.status === 'submitted') pend = [];
    if (a.status === 'pending') sub = [];
    return sub.concat(pend);
  }
  function renderAdmin() {
    if (!on()) return emptyState('shield', 'Sign in as the System Admin', 'KPI Responses reads the live KPI sheet, so it needs your MMS sign-in.');
    const a = K.adm;
    if (!a.rows && !a.busy && !a.err) loadAdmin();
    if (a.err) return errBox(a.err, 'kpim-adm-reload');
    if (!a.rows) return loadingBox('Loading KPI responses…');
    const months = admMonths();
    const fns = [...new Set(a.rows.map(r => r.func).concat(a.kpis.map(k => k.func)))].filter(Boolean).sort();
    const people = {}; a.kpis.concat(a.rows).forEach(r => { if (!a.fn || r.func === a.fn) people[String(r.enroll)] = r.emp; });
    const empOpts = Object.keys(people).map(e => ({ v: e, t: people[e] + ' (' + e + ')' })).sort((x, y) => x.t.localeCompare(y.t));
    const rows = admRows(), done = rows.filter(r => !r.pending), nPend = rows.length - done.length;
    const emps = {}; done.forEach(r => { (emps[r.enroll] = emps[r.enroll] || { wsc: 0 }).wsc += +r.wsc || 0; });
    const pcts = done.filter(r => r.cpct != null).map(r => +r.cpct);
    const avgPct = pcts.length ? pcts.reduce((x, y) => x + y, 0) / pcts.length : null;
    const scores = Object.keys(emps).map(k => emps[k].wsc);
    const avgScore = scores.length ? scores.reduce((x, y) => x + y, 0) / scores.length : null;
    const sel = (f, opts, cur, all) => `<select class="input filter-select" data-kpim-change="adm-${f}" aria-label="${esc(all)}">${all ? `<option value="">${esc(all)}</option>` : ''}${opts.map(o => `<option value="${esc(o.v)}"${o.v === cur ? ' selected' : ''}>${esc(o.t)}</option>`).join('')}</select>`;
    const trs = rows.map(r => {
      const s = (r.emp + ' ' + r.enroll + ' ' + r.code + ' ' + r.name + ' ' + r.func).toLowerCase();
      if (r.pending) return `<tr data-s="${esc(s)}" class="kpim-pend">
        <td><b>${esc(r.emp)}</b><br><small class="kpim-muted">${esc(r.enroll)} · ${esc(r.func)}</small></td>
        <td>${esc(r.code)}<br><small class="kpim-muted">${esc(r.name)}</small></td>
        <td class="num">${esc(r.target || '—')}${r.target ? unitTxt(r.uom) : ''}</td><td class="num">${waitTxt(r) ? `<small class="kpim-muted">${esc(waitTxt(r))}</small>` : '—'}</td><td class="num">—</td>
        <td class="num">${esc(pctTxt(r.wt))}</td><td class="num">—</td><td class="num">—</td><td></td><td>${statusBadgeOf(r)}</td>
        <td><small class="kpim-muted">${a.open.indexOf(r.month) !== -1 ? 'not reported yet' : 'not reported'}</small></td><td></td></tr>`;
      const tone = r.type === 'Auto' ? 'info' : r.type === 'Demo' ? 'purple' : 'success';
      const chk = r.check ? badge(r.check, r.check === 'Verified' ? 'success' : r.check === 'Rejected' ? 'danger' : 'warning') : '<span class="kpim-muted">—</span>';
      return `<tr data-s="${esc(s)}">
        <td><b>${esc(r.emp)}</b><br><small class="kpim-muted">${esc(r.enroll)} · ${esc(r.func)}</small></td>
        <td>${esc(r.code)}<br><small class="kpim-muted">${esc(r.name)}</small></td>
        <td class="num">${esc(r.target || '—')}${r.target ? unitTxt(r.uom) : ''}</td>
        <td class="num">${esc(r.ach || '—')}${r.ach ? unitTxt(r.uom) : ''}${openMark(r)}</td>
        <td class="num">${esc(pctTxt(r.cpct))}</td><td class="num">${esc(pctTxt(r.wt))}</td><td class="num">${esc(pctTxt(r.wsc))}</td>
        <td class="num">${r.nact == null ? '—' : esc(r.nact)}</td><td>${chk}</td><td>${badge(r.type, tone)}</td>
        <td><small>${esc(r.at)}</small></td>
        <td class="kpim-actions">${iconBtn('kpim-view', r.key, 'view', 'View')}${r.type === 'Auto' ? '' : iconBtn('kpim-edit', r.key, 'edit', 'Edit')}${iconBtn('kpim-delete', r.key, 'trash', 'Delete', 'danger-hover')}</td></tr>`;
    }).join('');
    return `${cfgCard()}${rvCard()}
      <div class="toolbar mt-16">
        ${sel('month', [{ v: 'all', t: 'All months' }].concat(months.map(m => ({ v: m, t: mLabel(m) }))), a.month)}
        ${sel('fn', fns.map(f => ({ v: f, t: f })), a.fn, 'All functions')}
        ${sel('emp', empOpts, a.emp, 'All employees')}
        ${sel('status', [{ v: 'submitted', t: 'Submitted' }, { v: 'pending', t: 'Pending' }], a.status, 'Submitted + pending')}
        ${sel('type', [{ v: 'Live', t: 'Live' }, { v: 'Demo', t: 'Demo' }, { v: 'Auto', t: 'Auto (revenue roll-up)' }], a.type, 'All types')}
        <div class="search-box">${icon('search', 16)}<input type="text" data-kpim-search value="${esc(a.q)}" placeholder="Search employee, enroll or KPI" autocomplete="off"></div>
        <div class="toolbar-spacer"></div>
        <button type="button" class="btn sm" data-action="kpim-adm-reload">${icon('activity', 14)}<span>Refresh</span></button>
        <button type="button" class="btn sm" data-action="kpim-csv">${icon('download', 14)}<span>Export CSV</span></button>
        ${window.KPISCORE ? window.KPISCORE.teamButton(a.month) : ''}
      </div>
      <div class="stat-grid">
        ${statCard('KPI reports', String(done.length), mLabel(a.month))}
        ${statCard('Pending KPIs', a.month === 'all' ? '—' : String(nPend), a.month === 'all' ? 'pick a month to see pending' : 'set but not reported yet', nPend ? 'danger' : '')}
        ${statCard('Employees reported', String(Object.keys(emps).length), 'with at least one KPI')}
        ${statCard('Avg achievement', avgPct == null ? '—' : pctTxt(avgPct), 'of target, each KPI up to 100%')}
        ${statCard('Avg KPI score', avgScore == null ? '—' : pctTxt(avgScore), 'achievement × weight, per employee', avgScore == null ? '' : avgScore >= 0.95 ? 'success' : avgScore >= 0.8 ? '' : 'danger')}
      </div>
      <div class="table-wrap mt-16"><table class="data-table kpim-adm">
        <thead><tr><th class="kpim-ecol">Employee</th><th class="kpim-kcol">KPI</th><th class="num">Target</th><th class="num">Achievement</th><th class="num">Ach %</th><th class="num">Weight</th><th class="num">Score</th><th class="num">Activities</th><th>Manager check</th><th>Type</th><th>Submitted</th><th></th></tr></thead>
        <tbody>${trs || `<tr><td colspan="12">${emptyState('target', 'No KPI reports', 'Nothing matches these filters yet.')}</td></tr>`}</tbody>
      </table></div>
      <div class="callout mt-16">${icon('clipboard', 18)}<div>KPI score of a person = the sum of (achievement %, never above 100% × weight) of their KPIs. It is separate from the MMS score. Achievements come from what each person reports; targets come from the target list. <b>Auto</b> rows are the Marketing-Led Revenue roll-up and change only when the brand inputter's report changes.</div></div>`;
  }
  function applySearch() {
    const q = K.adm.q.toLowerCase().trim();
    $$('.kpim-adm tbody tr[data-s]').forEach(tr => { tr.style.display = !q || tr.dataset.s.indexOf(q) !== -1 ? '' : 'none'; });
  }
  const rowOf = key => (K.adm.rows || []).find(r => r.key === key) || ((K.hist.data && K.hist.data.rows) || []).find(r => r.key === key);
  const adminRow = r => !!r && (K.adm.rows || []).indexOf(r) !== -1;
  function modal(title, sub, body, foot) {
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true">
      <div class="modal-head"><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body">${body}</div><div class="modal-foot">${foot}</div></div></div>`;
    document.body.classList.add('modal-open');
  }
  function viewRow(key) {
    const r = rowOf(key); if (!r) return;
    const u = unitTxt(r.uom), line = (l, v) => `<tr><th>${esc(l)}</th><td>${v}</td></tr>`;
    const pre = t => `<div class="kpim-pre">${linkify(t || '—')}</div>`;
    modal(r.emp + ' · ' + r.code, r.name + ' · ' + mLabel(r.month), `<div class="table-wrap flat"><table class="data-table kpim-kv"><tbody>
      ${line('Function / Enroll', esc(r.func) + ' · ' + esc(r.enroll))}${line('Target', esc(r.target || '—') + (r.target ? u : ''))}
      ${line('Achievement', esc(r.ach || '—') + (r.ach ? u : '') + ' · ' + esc(pctTxt(r.cpct)) + ' of target' + (+r.pct > 1 ? ' (counted up to 100%)' : '') + (unapproved(r) ? ' ' + badge('Waiting to approve', 'warning') : ''))}
      ${line('Weight · Score', esc(pctTxt(r.wt)) + ' · ' + esc(pctTxt(r.wsc)))}
      ${line('Activities', pre(r.act))}${line('Dates', pre(r.adate))}${line('Evidence', pre(r.evid))}
      ${line('Planned', [[r.p1m, r.p1], [r.p2m, r.p2], [r.p3m, r.p3]].filter(x => x[0]).map(x => esc(x[0]) + ': ' + esc(x[1] || '—')).join(' · ') || '—')}
      ${line('Manager check', esc(r.check || '—'))}${line('Remarks', esc(r.remark || '—'))}${r.review ? line('Revenue review', esc(r.review)) : ''}
      ${line('Type · Submitted', esc(r.type) + ' · ' + esc(r.at))}</tbody></table></div>`,
      `${r.type === 'Auto' || !adminRow(r) ? '' : `<button type="button" class="btn" data-action="kpim-edit" data-id="${esc(key)}">${icon('edit', 14)}<span>Edit</span></button>`}<button type="button" class="btn primary" data-action="close-modal">Close</button>`);
  }
  function editRow(key) {
    const r = rowOf(key); if (!r) return;
    const fld = (id, label, val, attrs, full) => `<div class="field${full ? ' full' : ''}"><label for="kpimE_${id}">${label}</label>${attrs === 'ta' ? `<textarea id="kpimE_${id}" class="input" rows="4">${esc(val)}</textarea>` : `<input id="kpimE_${id}" class="input" value="${esc(val)}"${attrs || ''}>`}</div>`;
    const chk = `<div class="field"><label for="kpimE_check">Manager check</label><select id="kpimE_check" class="input"><option value="">—</option>${K.adm.checks.map(c => `<option${c === r.check ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`;
    modal('Edit · ' + r.emp + ' · ' + r.code, r.name + ' · ' + mLabel(r.month), `
      <p class="kpim-note">Activities, dates and evidence are numbered lists: one line per activity, the same number of lines in all three. Dates: 10-Dec-2026, 10-Dec-2026 to 15-Dec-2026, or Full month. ${isPct(r.uom) ? 'This KPI is in %: type 10 or 10%.' : ''}</p>
      <div class="form-grid">
        ${fld('ach', 'Achievement (' + esc(r.uom || '') + ')', r.ach, ' inputmode="decimal"')}${chk}
        ${fld('act', 'Activities (what &amp; where)', r.act, 'ta', true)}${fld('adate', 'Activity dates', r.adate, 'ta', true)}${fld('evid', 'Evidence links', r.evid, 'ta', true)}
        ${fld('p1', 'Planned ' + esc(r.p1m || 'month 1'), r.p1, ' inputmode="decimal"')}${fld('p2', 'Planned ' + esc(r.p2m || 'month 2'), r.p2, ' inputmode="decimal"')}
        ${fld('p3', 'Planned ' + esc(r.p3m || 'month 3'), r.p3, ' inputmode="decimal"')}${fld('remark', 'Remarks', r.remark)}
      </div><div id="kpimEditErr"></div>`,
      `<button type="button" class="btn" data-action="close-modal">Cancel</button><button type="button" class="btn primary" data-action="kpim-edit-save" data-id="${esc(key)}">Save changes</button>`);
  }
  function saveEdit(key, btn) {
    const r = rowOf(key); if (!r) return;
    const g = id => ($('#kpimE_' + id) || {}).value || '';
    const fields = { ach: g('ach'), check: g('check'), act: g('act'), adate: g('adate'), evid: g('evid'), p1: g('p1'), p2: g('p2'), p3: g('p3'), remark: g('remark') };
    btn.disabled = true; btn.textContent = 'Saving…';
    call('edit', { key, ver: r.ver, fields }).then(() => { closeModal(); toast('KPI report updated.', 'success'); loadAdmin(); })
      .catch(e => { btn.disabled = false; btn.textContent = 'Save changes'; const box = $('#kpimEditErr'); if (box) box.innerHTML = errBox(e.message); });
  }
  function delRow(key) {
    const r = rowOf(key); if (!r) return;
    const auto = r.type === 'Auto' ? '\n\nThis is an automatic revenue row: it comes back while the brand inputter\'s report exists.' : '';
    if (!window.confirm('Delete ' + r.emp + '’s ' + r.code + ' report for ' + mLabel(r.month) + '? ' + (K.cfg.source === 'mms' ? '' : 'Its activities are removed from the calendar too. ') + 'This cannot be undone.' + auto)) return;
    call('delete', { key, ver: r.ver }).then(() => { toast('KPI report deleted.', 'success'); loadAdmin(); }).catch(e => toast(e.message, 'danger'));
  }
  function csv() {
    const cols = [['month', 'Month'], ['func', 'Function'], ['emp', 'Employee'], ['enroll', 'Enroll'], ['code', 'KPI Code'], ['name', 'KPI Name'], ['uom', 'UoM'], ['target', 'Target'], ['ach', 'Achievement'],
      ['cpct', 'Achievement % (max 100%)'], ['wt', 'Weight'], ['wsc', 'KPI Score'], ['act', 'Activities'], ['adate', 'Activity Dates'], ['evid', 'Evidence Links'], ['p1m', 'Plan Month 1'], ['p1', 'Planned 1'],
      ['p2m', 'Plan Month 2'], ['p2', 'Planned 2'], ['p3m', 'Plan Month 3'], ['p3', 'Planned 3'], ['check', 'Manager Check'], ['remark', 'Remarks'], ['review', 'Revenue Review'], ['type', 'Type'], ['at', 'Submitted At']];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const text = '\ufeff' + [cols.map(c => q(c[1])).join(',')].concat(admRows().map(r => cols.map(c => q(r[c[0]])).join(','))).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = 'KPI Responses ' + mLabel(K.adm.month) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- admin: Employee KPIs (set KPIs for new joiners, without opening the sheet) ---------- */
  K.set = { data: null, busy: false, err: '', enroll: '', draft: {}, meta: {}, saving: false, msg: null };
  const FN_WING = { brand: 'Brand/Portfolio Management', digital: 'Digital Management', creative: 'Creative', motion: 'Motion & Cinematography',
    pr: 'PR & Media Management', crm: 'CRM, E-Commerce & Contact Center', bd: 'Networking, Partnership & BD', ooh: 'OOH & Activation', sp: 'Strategic Planning & Analysis' };
  const UOMS = ['#', '%', 'BDT Crore', 'BDT Lakh', 'BDT'];
  function loadSet() {
    const S = K.set;
    S.busy = true; S.err = ''; refresh('admin');
    call('kpiSetup').then(d => { S.data = d; }).catch(e => { S.err = e.message; }).finally(() => { S.busy = false; refresh('admin'); });
  }
  function setPeople() {
    return (cloud.roster || []).filter(e => e.active !== false && String(e.enroll).indexOf('guest:') !== 0)
      .map(e => ({ enroll: String(e.enroll), name: e.name, fn: e.function_key, n: K.set.data.list.filter(k => k.enroll === String(e.enroll)).length }))
      .sort((a, b) => (a.n > 0) - (b.n > 0) || a.name.localeCompare(b.name));
  }
  function setCard(k, i, months) {
    k = k || {};
    const opt = (list, cur) => list.map(v => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const f = (s, label, val, extra) => `<div class="field"><label>${label}</label><input class="input" data-s="${s}" value="${esc(val == null ? '' : val)}"${extra || ''}></div>`;
    const ta = (s, label, val) => `<div class="field full"><label>${label}</label><textarea class="input" rows="2" data-s="${s}">${esc(val || '')}</textarea></div>`;
    return `<div class="card kpim-setcard" data-i="${i}">
      <div class="kpim-h"><h3>KPI ${i + 1}${k.code ? ' — ' + esc(k.code) : ''}</h3>${k.status ? `<small class="kpim-muted">${esc(k.status)}</small>` : ''}
        <span style="flex:1"></span><button type="button" class="btn sm danger-hover" data-action="kpim-set-del">${icon('trash', 13)}<span>Remove</span></button></div>
      <div class="form-grid mt-8">
        ${f('code', 'KPI code <span class="kpim-req">*</span>', k.code, ' placeholder="e.g. DG-I05"')}
        ${f('name', 'KPI name <span class="kpim-req">*</span>', k.name)}
        <div class="field"><label>Frequency</label><select class="input" data-s="freq">${opt(['Monthly', 'Quarterly', 'Half-yearly', 'Yearly'], k.freq || 'Monthly')}</select></div>
        ${f('wt', 'Weight (%) <span class="kpim-req">*</span>', k.wt, ' inputmode="decimal" placeholder="e.g. 20"')}
        <div class="field"><label>UoM</label><select class="input" data-s="uom">${opt(UOMS.indexOf(k.uom) === -1 && k.uom ? UOMS.concat([k.uom]) : UOMS, k.uom || '#')}</select></div>
        <div class="field"><label>Better when</label><select class="input" data-s="dir"><option value="Max"${k.dir !== 'Min' ? ' selected' : ''}>Higher (Max)</option><option value="Min"${k.dir === 'Min' ? ' selected' : ''}>Lower (Min)</option></select></div>
      </div>
      <div class="kpim-sec">Monthly targets <small class="kpim-muted">(% KPIs: type 10 or 10%)</small></div>
      <div class="kpim-tgrid">${months.map(m => `<div class="field"><label>${esc(mLabel(m))}</label><input class="input" data-t="${esc(m)}" inputmode="decimal" value="${esc((k.targets || {})[m] || '')}"></div>`).join('')}</div>
      <details class="kpim-det"${k.tdef || k.desc || k.measure || k.evreq ? ' open' : ''}><summary>Target definition, description, how measured, evidence</summary>
        <div class="form-grid mt-8">${ta('tdef', 'Target definition', k.tdef)}${ta('desc', 'KPI description', k.desc)}${ta('measure', 'How it is measured', k.measure)}${ta('evreq', 'Evidence required', k.evreq)}</div></details>
    </div>`;
  }
  function collectSet() {
    return $$('.kpim-setcard').map(c => {
      const k = { targets: {} };
      $$('[data-s]', c).forEach(x => { k[x.dataset.s] = x.value.trim(); });
      $$('[data-t]', c).forEach(x => { if (x.value.trim()) k.targets[x.dataset.t] = x.value.trim(); });
      return k;
    });
  }
  function captureSet() {
    /* only when the cards on screen belong to the person being kept: after a switch they still show the previous person */
    const S = K.set, box = $('#kpimSet'); if (!S.enroll || !box || box.dataset.enroll !== S.enroll) return;
    S.draft[S.enroll] = collectSet();
    S.meta[S.enroll] = { wing: ($('#kpimSetWing') || {}).value || '', sbu: ($('#kpimSetSbu') || {}).value || '' };
  }
  /* ---------- admin: Targets (every monthly target in one table) ---------- */
  K.tg = { who: 'rev', edits: {}, saving: false, msg: null };
  const tgKey = (e, c, m) => e + '|' + c + '|' + m, tgSame = (a, b) => String(a == null ? '' : a).trim() === String(b == null ? '' : b).trim();
  /* a brand's revenue target is the target of whoever enters its revenue. Only Brand and PR have their own target;
     everybody else's is the sum of their brands (supabase/targets_from_sbus.sql keeps it) */
  const tgAuto = (fn, enroll) => fn !== 'brand' && fn !== 'pr' && !!(K.set.data.cov[enroll] || []).length;
  function tgSbu(sbu, m) {
    const L = K.set.data, r = L.roles.filter(x => x.sbu === sbu).sort((a, b) => a.position - b.position || String(a.enroll).localeCompare(String(b.enroll)));
    let src = r.filter(x => x.role === 'enter'); if (r.some(x => x.role === 'pair')) src = r.filter(x => x.role === 'pair').slice(0, 1);
    const v = src.map(x => { const k = L.list.find(q => q.rev && q.enroll === x.enroll); if (!k) return null; const id = tgKey(k.enroll, k.code, m), t = id in K.tg.edits && !tgSame(K.tg.edits[id], k.targets[m]) ? K.tg.edits[id] : (L.raw[k.enroll + '|' + k.code] || {})[m]; return t == null || t === '' || isNaN(String(t).replace(/,/g, '')) ? null : +String(t).replace(/,/g, ''); });
    return v.length && v.every(x => x != null) ? v.reduce((a, b) => a + b, 0) : null;
  }
  function tgPart(k) {
    const L = K.set.data, mine = L.roles.filter(x => x.enroll === k.enroll), enter = mine.filter(x => x.role === 'enter' || x.role === 'pair').map(x => x.sbu);
    if (enter.length) return { sbus: enter, enter: true };
    const copy = mine.filter(x => x.role === 'copy').map(x => x.sbu), map = L.map.find(x => x.enroll === k.enroll);
    return { sbus: L.cov[k.enroll] || (copy.length ? copy : ((map && map.sbus) || []).filter(s => L.sbus.indexOf(s) !== -1)), enter: false };
  }
  const tgSum = (sbus, m) => { const v = sbus.map(s => tgSbu(s, m)); return v.length && v.every(x => x != null) ? Math.round(v.reduce((a, b) => a + b, 0) * 1e4) / 1e4 : null; };
  function tgChanges() {
    const L = K.set.data, out = [];
    Object.keys(K.tg.edits).forEach(id => { const p = id.split('|'), k = L.list.find(x => x.enroll === p[0] && x.code === p[1]); if (k && !tgSame(K.tg.edits[id], k.targets[p[2]])) out.push({ k, m: p[2], v: K.tg.edits[id] }); });
    return out;
  }
  function tgBar() {
    const n = tgChanges().length, b = $('#kpimTgSave'); if (!b) return;
    b.disabled = !n || K.tg.saving; b.querySelector('span').textContent = K.tg.saving ? 'Saving…' : n ? 'Save ' + n + (n === 1 ? ' change' : ' changes') : 'Nothing changed';
    const u = $('#kpimTgUndo'); if (u) u.hidden = !n;
    $$('[data-tg-sum]').forEach(x => { x.innerHTML = tgHint(x.dataset.tgSum.split(','), x.dataset.m, x.dataset.own, x.dataset.red); });
  }
  function tgHint(sbus, m, id, red) {
    const s = tgSum(sbus, m); if (s == null) return '';
    const inp = id ? document.querySelector(`[data-tg="${CSS.escape(id)}"]`) : null, own = inp ? inp.value : '';
    const off = red && own !== '' && Math.abs(+String(own).replace(/,/g, '') - s) > 0.0101;
    return `<small class="${off ? 'kpim-req' : 'kpim-muted'}">Brand sum ${esc(Math.round(s * 100) / 100)}</small>`;
  }
  function renderTargets() {
    const S = K.set, T = K.tg;
    if (K.cfg.source !== 'mms') return `<div class="callout mt-16">${icon('alert', 18)}<div>KPIs are still kept in the Google sheet, so targets are changed there.</div></div>`;
    const people = setPeople().filter(p => p.n), months = S.data.months, rev = T.who === 'rev';
    if (!rev && !people.some(p => p.enroll === T.who)) T.who = 'rev';
    const act = {}, fnOf = {}; people.forEach(p => { act[p.enroll] = p.name; fnOf[p.enroll] = p.fn; });
    const rows = S.data.list.filter(k => act[k.enroll] && (T.who === 'rev' ? k.rev : k.enroll === T.who)), info = {};
    if (T.who === 'rev') { rows.forEach(k => { info[k.enroll] = tgPart(k); }); rows.sort((a, b) => info[b.enroll].enter - info[a.enroll].enter || String(info[a.enroll].enter ? info[a.enroll].sbus[0] : fnOf[a.enroll]).localeCompare(String(info[b.enroll].enter ? info[b.enroll].sbus[0] : fnOf[b.enroll])) || act[a.enroll].localeCompare(act[b.enroll])); }
    const cell = (k, m) => {
      const id = tgKey(k.enroll, k.code, m), part = k.rev ? (info[k.enroll] || tgPart(k)) : null, v = id in T.edits ? T.edits[id] : k.targets[m];
      if (k.rev && tgAuto(fnOf[k.enroll], k.enroll)) { const s = tgSum(part.sbus, m); return `<td class="num">${s == null ? '—' : esc(Math.round(s * 100) / 100)}<div><small class="kpim-muted">sum of their brands</small></div></td>`; }
      if (!k.rev && fnOf[k.enroll] === 'crm' && /^customer acquisition$/i.test(String(k.name).trim())) return `<td class="num">${v == null || v === '' ? '—' : esc(v)}<div><small class="kpim-muted">sum of the brand targets</small></div></td>`;
      const hint = part && !part.enter && part.sbus.length ? `<div data-tg-sum="${esc(part.sbus.join(','))}" data-m="${esc(m)}" data-own="${esc(id)}" data-red="${fnOf[k.enroll] === 'brand' ? 1 : ''}"></div>` : '';
      return `<td class="num"><input class="input kpim-tgin${tgSame(v, k.targets[m]) ? '' : ' changed'}" data-tg="${esc(id)}" inputmode="decimal" value="${esc(v == null ? '' : v)}" aria-label="${esc((T.who === 'rev' ? act[k.enroll] : k.name) + ', ' + mLabel(m))}">${hint}</td>`;
    };
    const sub = k => { const p = info[k.enroll]; return !p.sbus.length ? 'No brand chosen' : (p.enter ? 'Enters ' : 'Follows ') + (p.sbus.length > 4 ? p.sbus.length + ' brands' : p.sbus.map(s => (S.data.sbuName || {})[s] || s).join(', ')); };
    setTimeout(tgBar, 0);
    return `<div class="toolbar mt-16"><select class="input filter-select" data-kpim-change="tg-who" aria-label="Which targets"><option value="rev"${T.who === 'rev' ? ' selected' : ''}>Marketing Led Revenue (everyone)</option>${people.map(p => `<option value="${esc(p.enroll)}"${p.enroll === T.who ? ' selected' : ''}>${esc(p.name)} (${esc(p.enroll)}) · all KPIs</option>`).join('')}</select><div class="toolbar-spacer"></div>
        <button type="button" class="btn sm" data-action="kpim-set-reload">${icon('activity', 14)}<span>Refresh</span></button></div>
      ${T.msg ? `<div class="callout kpim-${T.msg.tone}">${icon(T.msg.tone === 'ok' ? 'check' : 'alert', 18)}<div>${T.msg.html}</div></div>` : ''}
      <div class="card"><div class="kpim-h"><h3>${T.who === 'rev' ? 'Marketing Led Revenue targets, BDT Crore' : 'Targets of ' + esc(act[T.who])}</h3></div>
        <p class="kpim-note">${T.who === 'rev' ? 'Only the Brand and PR teams have their own target: type over a number and save. Everybody else’s target is the sum of their brands and fills in by itself. The change reaches My KPIs, Marketing Led Revenue and the Control Tower together. “Enters” means this person’s target is the brand’s target. A red brand sum means a Brand person’s target differs from the sum of their brands.' : 'Type over a number and save. For % KPIs type 10 or 10%.'}</p>
        <div class="table-wrap flat"><table class="data-table kpim-tg"><thead><tr><th scope="col">${T.who === 'rev' ? 'Employee' : 'KPI'}</th>${T.who === 'rev' ? '' : '<th scope="col">Unit</th>'}${months.map(m => `<th scope="col" class="num">${esc(mLabel(m))}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(k => `<tr><td>${T.who === 'rev' ? `<div class="cell-title">${esc(act[k.enroll])}</div><div class="cell-sub">${esc(sub(k))}</div>` : `<div class="cell-title">${esc(k.name)}</div><div class="cell-sub">${esc(k.code)}</div>`}</td>${T.who === 'rev' ? '' : `<td>${esc(k.uom)}</td>`}${months.map(m => cell(k, m)).join('')}</tr>`).join('') || `<tr><td colspan="${months.length + 2}">No KPIs here yet.</td></tr>`}</tbody></table></div></div>
      <div class="kpim-bar kpim-tgbar"><span class="kpim-muted">An empty box removes that month’s target.</span><span style="flex:1"></span><button type="button" class="btn" id="kpimTgUndo" data-action="kpim-tg-undo" hidden>Undo changes</button><button type="button" class="btn primary" id="kpimTgSave" data-action="kpim-tg-save" disabled>${icon('check', 15)}<span>Nothing changed</span></button></div>`;
  }
  function saveTargets() {
    const T = K.tg, ch = tgChanges(), errs = []; if (!ch.length || T.saving) return;
    const cells = ch.map(x => ({ enroll: x.k.enroll, code: x.k.code, month: x.m, target: M.read(x.v, x.k.uom, x.k.emp + ' ' + x.k.code + ' ' + M.label(x.m), errs) }));
    cells.forEach((c, i) => { if (c.target < 0) errs.push(ch[i].k.emp + ' ' + c.code + ': a target cannot be below zero'); });
    if (errs.length) { toast(errs[0], 'warning'); return; }
    const gone = cells.filter(c => c.target == null).length;
    if (gone && !window.confirm(gone + (gone === 1 ? ' target is' : ' targets are') + ' empty and will be removed. Save?')) return;
    T.saving = true; T.msg = null; tgBar();
    (async () => {
      const r = await cloud.sb.rpc('kpi_targets_admin_save', { p_cells: cells });
      if (r.error) throw new Error(/could not find|does not exist|schema cache/i.test(r.error.message || '') ? 'Target editing is not switched on yet: run supabase/targets_admin.sql in Supabase.' : r.error.message);
      T.edits = {}; K.adm.rows = null; K.hist.data = null; K.data = null; if (typeof HOME !== 'undefined') HOME.key = '';
      T.msg = { tone: 'ok', html: `<b>${r.data} target${r.data === 1 ? '' : 's'} saved.</b>` };
      K.set.data = await M.setup(); cells.forEach(c => { delete K.set.draft[c.enroll]; delete K.set.meta[c.enroll]; });
    })().catch(e => { T.msg = { tone: 'err', html: esc(e.message) }; }).finally(() => { T.saving = false; refresh('admin'); });
  }
  function renderKpiSetup() {
    if (!on()) return emptyState('shield', 'Sign in as the System Admin', 'Employee KPIs writes to the KPI sheet, so it needs your MMS sign-in.');
    const S = K.set;
    captureSet();
    if (!S.data && !S.busy && !S.err) loadSet();
    if (S.err) return errBox(S.err, 'kpim-set-reload');
    if (!S.data) return loadingBox('Loading employees and KPIs…');
    const mode = S.mode || (K.cfg.source === 'mms' ? 'targets' : 'kpis');
    const sw = `<div class="tabs subtabs mt-16">${[['targets', 'Targets'], ['kpis', 'KPIs and weights']].map(x => `<button type="button" class="tab${mode === x[0] ? ' active' : ''}" data-action="kpim-set-mode" data-mode="${x[0]}">${x[1]}</button>`).join('')}</div>`;
    if (mode === 'targets') return sw + renderTargets();
    const people = setPeople();
    if (!S.enroll || !people.some(p => p.enroll === S.enroll)) S.enroll = (people.find(p => !p.n) || people[0] || {}).enroll || '';
    const me = people.find(p => p.enroll === S.enroll);
    const noKpi = people.filter(p => !p.n);
    const pick = `<select class="input filter-select" data-kpim-change="set-emp" aria-label="Employee">${people.map(p => `<option value="${esc(p.enroll)}"${p.enroll === S.enroll ? ' selected' : ''}>${esc(p.name)} (${esc(p.enroll)}) · ${p.n ? p.n + ' KPIs' : 'no KPIs yet'}</option>`).join('')}</select>`;
    const head = sw + `<div class="toolbar mt-16">${pick}<div class="toolbar-spacer"></div>
      <button type="button" class="btn sm" data-action="kpim-set-reload">${icon('activity', 14)}<span>Refresh</span></button></div>
      <div class="callout">${icon('users', 18)}<div><b>New joiner?</b> First add them in <a class="link" href="#/users">Users &amp; Roles → Add person</a> (name, Employee ID, email, function). Then pick them here and enter their KPIs. ${noKpi.length ? `<b>${noKpi.length}</b> on the team list have no KPIs yet: ${noKpi.slice(0, 8).map(p => esc(p.name)).join(', ')}${noKpi.length > 8 ? '…' : ''}.` : 'Everyone on the team list has KPIs.'}</div></div>`;
    if (!me) return head;
    const local = S.data.local[me.enroll] || [], localCodes = local.map(k => k.code);
    const sheet = S.data.list.filter(k => k.enroll === me.enroll && localCodes.indexOf(k.code) === -1);
    let rows = S.draft[me.enroll] || local.map(k => Object.assign({}, k));
    if (!rows.length && !sheet.length) rows = [{}];
    const meta = S.meta[me.enroll] || {};
    const wing = meta.wing || (local[0] && local[0].wing) || (sheet[0] && sheet[0].func) || FN_WING[me.fn] || '';
    const sbu = meta.sbu != null ? meta.sbu : (local[0] && local[0].sbu) || '';
    const wtNum = v => { const n = parseFloat(String(v == null ? '' : v).replace('%', '')); return isNaN(n) ? 0 : n; };
    const total = sheet.reduce((a, k) => a + (k.wt || 0) * 100, 0) + rows.reduce((a, k) => a + wtNum(k.wt), 0);
    const msg = S.msg ? `<div class="callout kpim-${S.msg.tone}">${icon(S.msg.tone === 'ok' ? 'check' : 'alert', 18)}<div>${S.msg.html}</div></div>` : '';
    return head + msg + `
      <div class="card mt-16"><div class="kpim-h"><h3>${esc(me.name)}</h3><span class="kpim-muted">Enroll ${esc(me.enroll)} · ${esc(FN_KEYS[me.fn] || me.fn || '')}</span></div>
        <div class="form-grid mt-8">
          <div class="field"><label for="kpimSetWing">Wing / function in the KPI List <span class="kpim-req">*</span></label><select id="kpimSetWing" class="input">${S.data.wings.concat(S.data.wings.indexOf(wing) === -1 && wing ? [wing] : []).map(w => `<option${w === wing ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select></div>
          <div class="field"><label for="kpimSetSbu">Brand for Marketing-Led Revenue <small class="kpim-muted">(optional; for the achievement set the same brands in Marketing Led Revenue → Edit coverage. ${K.cfg.source === 'mms' && S.data.sbus && S.data.sbus.length ? 'All, All except …, or names from this list: ' + esc(S.data.sbus.join(', ')) : 'e.g. ACCL, AIL or All'})</small></label><input id="kpimSetSbu" class="input" value="${esc(sbu)}"></div>
        </div></div>
      ${sheet.length ? `<div class="card"><div class="kpim-sec" style="margin-top:0">From the KPI sheet (${sheet.length}) – change these in the KPI sheet</div>
        <div class="table-wrap flat"><table class="data-table kpim-adm"><thead><tr><th>Code</th><th class="kpim-kcol">KPI</th><th>UoM</th><th class="num">Weight</th>${S.data.months.map(m => `<th class="num">${esc(mLabel(m).replace(/ (\d{2})(\d{2})$/, ' $2'))}</th>`).join('')}</tr></thead><tbody>
        ${sheet.map(k => `<tr><td>${esc(k.code)}</td><td>${esc(k.name)}</td><td>${esc(k.uom)}</td><td class="num">${esc(pctTxt(k.wt))}</td>${S.data.months.map(m => `<td class="num">${esc(k.targets[m] || '—')}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div></div>` : ''}
      <div id="kpimSet" data-enroll="${esc(me.enroll)}">${rows.map((k, i) => setCard(k, i, S.data.months)).join('')}</div>
      <button type="button" class="btn" data-action="kpim-set-add">${icon('plus', 14)}<span>Add KPI</span></button>
      <div class="kpim-bar"><span class="${Math.round(total) === 100 ? 'kpim-muted' : 'kpim-req'}">Total weight: <b>${Math.round(total * 10) / 10}%</b>${Math.round(total) === 100 ? ' ✓' : ' – should add up to 100%'}</span>
        <button type="button" class="btn primary" data-action="kpim-set-save"${S.saving ? ' disabled' : ''}>${icon('check', 15)}<span>${S.saving ? (K.cfg.source === 'mms' ? 'Saving…' : 'Saving – about 30 seconds…') : (K.cfg.source === 'mms' ? 'Save KPIs' : 'Save and add to the app')}</span></button></div>`;
  }
  function saveSet() {
    const S = K.set, me = setPeople().find(p => p.enroll === S.enroll);
    if (!me) return;
    captureSet();
    const kpis = (S.draft[me.enroll] || []).filter(k => k.code || k.name || k.wt || Object.keys(k.targets).length);
    if (!kpis.length && !(S.data.local[me.enroll] || []).length) { toast('Add at least one KPI first.', 'warning'); return; }
    if (!kpis.length && !window.confirm('Remove all KPIs added here for ' + me.name + '?')) return;
    S.saving = true; S.msg = null; renderView();
    call('kpiSave', { enroll: me.enroll, name: me.name, wing: S.meta[me.enroll].wing, sbu: S.meta[me.enroll].sbu, kpis }).then(r => {
      S.data = r.setup; delete S.draft[me.enroll]; delete S.meta[me.enroll];
      K.adm.rows = null; K.hist.data = null; if (K.init && K.init.me && K.init.me.enroll === me.enroll) { K.init = null; K.data = null; }
      const st = (S.data.local[me.enroll] || []).map(k => esc(k.code) + ': ' + esc(k.status || 'saved')).join('<br>');
      S.msg = { tone: 'ok', html: `<b>${r.saved} KPI${r.saved === 1 ? '' : 's'} saved for ${esc(me.name)}.</b> They now see them in My KPIs.<br>${st}` };
      toast('KPIs saved for ' + me.name + '.', 'success');
    }).catch(e => { S.msg = { tone: 'err', html: esc(e.message) }; })
      .finally(() => { S.saving = false; refresh('admin'); window.scrollTo(0, 0); });
  }

  /* ---------- styles ---------- */
  const css = document.createElement('style');
  css.textContent = `
    .kpim-card{margin-bottom:14px}.kpim-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.kpim-h h3{margin:0;font-size:15px}
    .kpim-meta,.kpim-muted{color:var(--text-2);font-size:12.5px}.kpim-meta{margin:4px 0 10px}
    .kpim-pills{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}.kpim-pill{background:var(--warning-soft);border-radius:999px;padding:5px 12px;font-size:13px}
    .kpim-pill.wt{background:var(--success-soft)}.kpim-pill.dim{background:var(--neutral-soft)}
    .kpim-sec{font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--primary);margin:14px 0 6px}
    .kpim-note{font-size:12.5px;color:var(--text-2);margin:0 0 8px}.kpim-req{color:var(--danger)}
    .kpim-ach{display:flex;align-items:stretch;max-width:340px}.kpim-ach .input{flex:1;min-width:0}.kpim-unit{display:flex;align-items:center;padding:0 10px;font-size:12px;color:var(--text-2);background:var(--neutral-soft);border:1px solid var(--border);border-left:0;border-radius:0 var(--radius-sm) var(--radius-sm) 0}
    .kpim-ach .input:not(:last-child){border-top-right-radius:0;border-bottom-right-radius:0}
    .kpim-plans{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}@media(max-width:760px){.kpim-plans{grid-template-columns:1fr}}
    .kpim-acts{min-width:720px;table-layout:fixed}.kpim-acts td{padding:4px;vertical-align:top}
    .kpim-grp td{background:var(--surface-2,rgba(127,127,127,.08))}.kpim-grp .btn{margin-left:10px}@media(max-width:720px){.kpim-grp .btn{display:block;margin:6px 0 0}}.kpim-acts th,.kpim-sbt th{white-space:normal;text-transform:none;letter-spacing:0;font-size:12.5px;line-height:1.3}.kpim-acts th small{font-weight:400}.kpim-acts .input{width:100%}.kpim-acts textarea{resize:vertical;min-height:38px}
    .kpim-n{width:52px;text-align:center}.kpim-n span{display:block;font-size:12px;color:var(--text-2)}.kpim-del{border:0;background:none;color:var(--danger);font-size:16px;cursor:pointer;line-height:1}
    .kpim-det{font-size:13px;margin:6px 0 4px}.kpim-det summary{cursor:pointer;font-weight:600;color:var(--primary)}.kpim-det p{margin:6px 0}
    .kpim-auto{margin:8px 0}.kpim-bad{outline:2px solid var(--danger)!important;background:var(--danger-soft)!important}
    .kpim-line{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.kpim-line .kpim-ach{flex:1 1 220px}.kpim-pill.kpim-sc{background:var(--success-soft)}.kpim-sc small{color:var(--text-2)}.kpim-tot{line-height:1.35}.kpim-tot small{display:block;color:var(--text-2)}.kpim-total b{font-size:18px}@media(max-width:600px){#view .kpim-bar:has(.kpim-tot){flex-wrap:wrap;gap:8px}.kpim-tot{flex:1 1 100%}}
    .kpim-bar{position:sticky;bottom:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 104px 12px 16px;margin-top:8px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow)}
    .kpim-who{margin-bottom:14px}.kpim-err,.kpim-ok{margin-bottom:14px}.kpim-err{border-color:var(--danger);background:var(--danger-soft)}.kpim-ok{border-color:var(--success);background:var(--success-soft)}
    .kpim-wait{display:flex;align-items:center;gap:10px;color:var(--text-2)}.kpim-spin{width:16px;height:16px;border:2px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:kpimspin .8s linear infinite}
    @keyframes kpimspin{to{transform:rotate(360deg)}}.kpim-lock{display:flex;align-items:center;gap:6px;font-weight:400}.kpim-lock input{width:auto}
    .kpim-adm td{vertical-align:top}.kpim-adm{min-width:1100px}.kpim-adm td.num,.kpim-adm th.num{white-space:nowrap}.kpim-adm .kpim-kcol{min-width:300px;width:30%}.kpim-adm .kpim-ecol{min-width:200px}.kpim-adm td small{display:inline-block;line-height:1.35}.kpim-actions{white-space:nowrap}.kpim-pre{white-space:pre-wrap;word-break:break-word}.kpim-kv th{width:170px;text-align:left;vertical-align:top}
    .kpim-tgin{width:104px;text-align:right;display:inline-block}.kpim-tgin.changed{border-color:var(--warning);background:var(--warning-soft)}.kpim-tg td{vertical-align:top}#kpimTgUndo[hidden]{display:none}@media(max-width:760px){.kpim-tgbar{flex-wrap:wrap}.kpim-tgbar .kpim-muted{flex-basis:100%}}.kpim-tg td:first-child{min-width:190px}
    .mt-8{margin-top:8px}.kpim-setcard{margin:14px 0}.kpim-tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}`;
  document.head.appendChild(css);

  /* ---------- Monthly score (docs/EVALUATION_SPEC.md 9.3): KPI achievement 60 + task delivery 25 + supervisor assessment 15 ---------- */
  const MS_SHARE = { kpi: 60, task: 25, sup: 15 }, MS_SPLIT = { rep: 0.7, innov: 0.3 };
  const MS_POINTS = [['quality', 'Quality of work'], ['ownership', 'Ownership and reliability'], ['collaboration', 'Working with others'],
    ['communication', 'Communication'], ['initiative', 'Initiative and improvement']];
  const pc = v => Math.round(v * 100) + '%';
  function msMonths() {
    const t = todayDhaka(), out = [];
    let y = +t.slice(0, 4), m = +t.slice(5, 7);
    for (let i = 0; i < 6; i++) { out.push(y + '-' + String(m).padStart(2, '0')); m--; if (!m) { m = 12; y--; } }
    return out;
  }
  function loadMs(m) {
    const s = K.ms;
    if (!on()) return;
    s.month = m || s.month || msMonths()[0];
    s.busy = true; s.err = ''; s.loaded = false; refresh('kpi');
    const me = cloud.me.enroll, md = monthDate(s.month);
    const own = cloud.viewing === cloud.me.name;   /* the calendar on screen is this person's own */
    const missing = r => !!r.error && /kpi_assess|does not exist|schema cache|could not find/i.test(r.error.message || '');
    cfgReady().then(() => { const yr = periodAll(String(fyOf(s.month))), y0 = monthDate(yr[0]), y1 = monthDate(yr[11]); return Promise.all([
      cloud.sb.from('kpi_approvals').select('kpi_code,status').eq('enroll', me).eq('month', md),
      cloud.sb.from('kpi_assessments').select('*').eq('enroll', me).eq('month', md).limit(1),
      cloud.sb.rpc('kpi_assess_team', { p_month: md }),
      own ? Promise.resolve({ data: null }) : cloud.sb.from('employee_state').select('data').eq('enroll', me).limit(1),
      cloud.sb.from('kpi_approvals').select('kpi_code,status,month').eq('enroll', me).gte('month', y0).lte('month', y1).limit(1000),
      cloud.sb.from('kpi_assessments').select('score,month').eq('enroll', me).gte('month', y0).lte('month', y1).limit(100)
    ]); }).then(([a, one, team, c, ya, ys]) => {
      s.yAppr = ya.error ? [] : (ya.data || []); s.yAssess = ys.error ? [] : (ys.data || []);   /* the year so far, for the quarter and year roll-up */
      if (a.error) throw a.error;
      if (c.error) throw c.error;
      s.setup = missing(one) || missing(team);   /* kpi_assessments.sql has not been run yet */
      if (!s.setup) { if (one.error) throw one.error; if (team.error) throw team.error; }
      s.appr = a.data || [];
      s.assess = s.setup ? null : ((one.data || [])[0] || null);
      s.team = s.setup ? [] : (team.data || []);
      s.cal = own ? null : ((((c.data || [])[0] || {}).data || {}).calendar || []);
      s.loaded = true;
    }).catch(e => { s.err = e.message || 'Could not load the monthly score.'; })
      .finally(() => { s.busy = false; refresh('kpi'); });
  }
  /* the three parts, each 0–1 or null when it cannot be measured yet */
  function msCalc(o) {
    /* o: another person's data, for the team table ({ month, me, hist, hasKpis, appr, assess, setup, cal }); without it, the signed-in person's own */
    const s = o || K.ms, m = s.month, me = o ? o.me : cloud.me;
    /* 1. KPI achievement: the weighted score of the month's KPIs; once approvals are recorded, only approved KPIs count */
    let kpi = null, kpiNote = '';
    const h = o ? o.hist : K.hist.data, hasKpis = o ? o.hasKpis : !!K.init.kpis;
    if (!hasKpis) kpiNote = 'No KPIs are set for you, so this part is left out.';
    else if (!h) kpiNote = K.hist.err ? 'Your KPI reports could not be loaded.' : 'Loading your KPI reports…';
    /* a month with no target and no report is a month KPIs did not apply to (before they were set): left out, not 0 */
    else if (!h.rows.some(r => r.month === m) && !(o ? o.hasTarget : (h.kpis || []).some(x => x.targets && String(x.targets[m] == null ? '' : x.targets[m]) !== ''))) kpiNote = 'No KPI targets were set for this month, so this part is left out.';
    else {
      const rows = h.rows.filter(r => r.month === m), ok = {};
      s.appr.forEach(a => { if (a.status === 'approved' || a.status === 'locked') ok[a.kpi_code] = 1; });
      const tracked = s.appr.length > 0;
      const counted = tracked ? rows.filter(r => ok[r.code] || r.type === 'Auto') : rows;   /* automatic revenue rows are not sent for approval */
      kpi = Math.max(0, Math.min(1, counted.reduce((a, r) => a + (+r.wsc || 0), 0)));
      kpiNote = !rows.length ? 'No KPI reported for this month, so this part is 0.'
        : tracked ? counted.length + ' of ' + rows.length + ' reported KPIs approved. Only approved KPIs count.'
        : rows.length + ' KPIs reported. Approval was not recorded for this month, so all of them count.';
      if (rows.some(unapproved)) kpiNote += ' Marketing Led Revenue is counted and waiting to approve.';
    }
    /* 2. Task delivery: due work done on time, repetitive 70% and innovative 30% */
    let task = null, taskNote = 'Nothing was due in your calendar this month, so this part is left out.', miss = 0;
    if (typeof perfUnits === 'function' && typeof perfPeriod === 'function') {
      const p = perfPeriod(m);
      const start = me.joined_on || ((cloud.roster || []).find(e => e.enroll === me.enroll) || {}).joined_on || '';
      const off = typeof leaveSetOf === 'function' && typeof leave !== 'undefined' ? leaveSetOf(me.enroll, leave.list || []) : {};
      const units = perfUnits(s.cal || state.calendar || [], p.from, p.cutoff, me.name, start, off);
      const good = u => { if (!u.done) return false; const on = perfDoneOn(u.c, u.dsDone || u.ds); return !on || on <= u.ds; };
      const part = list => list.length ? list.filter(good).length / list.length : null;
      const inn = units.filter(u => u.c.category === 'Innovative'), rep = units.filter(u => u.c.category !== 'Innovative');
      const ri = part(inn), rr = part(rep);
      task = ri == null ? rr : rr == null ? ri : rr * MS_SPLIT.rep + ri * MS_SPLIT.innov;
      miss = units.filter(u => u.done && typeof evidOk === 'function' && !evidOk(u.c)).length;
      if (units.length) taskNote = 'Due work done on time. Repetitive: ' + (rr == null ? 'none due' : rep.filter(good).length + ' of ' + rep.length)
        + '. Innovative: ' + (ri == null ? 'none due' : inn.filter(good).length + ' of ' + inn.length) + '.'
        + (ri != null && rr != null ? ' Weighted 70% repetitive, 30% innovative.' : '');
    }
    /* 3. Supervisor assessment */
    const sup = s.assess ? +s.assess.score : null;
    const supNote = s.setup ? 'Not set up yet: run supabase/kpi_assessments.sql.' : s.assess ? 'Average rating ' + (sup * 5).toFixed(1) + ' of 5.' : 'Your supervisor has not rated this month yet, so this part is left out.';
    const parts = [{ k: 'kpi', label: 'KPI achievement', v: kpi, note: kpiNote }, { k: 'task', label: 'Task delivery', v: task, note: taskNote },
      { k: 'sup', label: 'Supervisor assessment', v: sup, note: supNote }];
    let got = 0, avail = 0;
    parts.forEach(p => { if (p.v != null) { got += p.v * MS_SHARE[p.k]; avail += MS_SHARE[p.k]; } });
    const raw = avail ? got / avail * 100 : null;
    const gateOn = typeof EVID_GATE_FROM !== 'undefined' && m >= EVID_GATE_FROM, cap = typeof EVID_GATE_CAP !== 'undefined' ? EVID_GATE_CAP : 80;
    const capped = raw != null && gateOn && miss > 0 && raw > cap;
    /* every undefended showcause sent in the month takes points off (showcause.js) */
    const base = capped ? cap : raw, marks = window.SHOWC ? window.SHOWC.marks(me.enroll, m).length : 0, cut = marks * (window.SHOWC ? window.SHOWC.points : 0);
    return { parts, raw, marks, cut, total: base == null ? null : Math.max(0, base - cut), provisional: avail < 100, avail, miss, gateOn, capped, cap };
  }
  /* ---------- Team scores: the monthly, quarterly or yearly score of everyone this person may see (Strategic Planning and admin) ---------- */
  const pad2 = n => String(n).padStart(2, '0');
  const ymAdd = (m, n) => { const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + n; return Math.floor(t / 12) + '-' + pad2(t % 12 + 1); };
  /* the evaluation year a month belongs to, named by the calendar year it starts in */
  const fyOf = m => +m.slice(0, 4) - (+m.slice(5, 7) < K.cfg.yearStart ? 1 : 0);
  const qOf = m => Math.floor(((+m.slice(5, 7) - K.cfg.yearStart + 12) % 12) / 3) + 1;
  const qKey = m => fyOf(m) + '-Q' + qOf(m);
  const mean = list => list.length ? list.reduce((a, v) => a + v, 0) / list.length : null;
  const isMonthKey = k => /^\d{4}-\d{2}$/.test(k);
  /* every month of a period. key: '2026-12', '2026-Q4' or '2026' (the year that starts in 2026) */
  function periodAll(key) {
    if (isMonthKey(key)) return [key];
    const first = key.slice(0, 4) + '-' + pad2(K.cfg.yearStart);
    if (/-Q[1-4]$/.test(key)) return [0, 1, 2].map(i => ymAdd(first, (+key.slice(-1) - 1) * 3 + i));
    return Array.from({ length: 12 }, (_, i) => ymAdd(first, i));
  }
  /* the months of a period up to the current month */
  function periodMonths(key) { const now = todayDhaka().slice(0, 7); return periodAll(key).filter(m => m <= now); }
  const yearName = y => K.cfg.yearStart === 1 ? String(y) : y + '-' + String(+y + 1).slice(-2);
  function periodLabel(key) {
    if (isMonthKey(key)) return mLabel(key);
    const y = key.slice(0, 4);
    if (!/-Q/.test(key)) return 'Year ' + yearName(y);
    const ms = periodAll(key), sh = m => MONTH_NAMES[+m.slice(5, 7) - 1].slice(0, 3);
    return 'Q' + key.slice(-1) + ' ' + yearName(y) + (K.cfg.yearStart === 1 ? '' : ' (' + sh(ms[0]) + '–' + sh(ms[2]) + ')');
  }
  function periodOptions(mode) {
    const ms = msMonths();
    if (mode === 'month') return ms;
    const y = fyOf(ms[0]), out = [];
    if (mode === 'year') return [String(y), String(y - 1)];
    let q = qOf(ms[0]), yy = y;
    for (let i = 0; i < 4; i++) { out.push(yy + '-Q' + q); q--; if (!q) { q = 4; yy--; } }
    return out;
  }
  /* roll-up (spec 9.4): a quarter is the mean of its scored months; a year is the mean of its scored quarters. list: [{ m, c }] */
  function rollUp(list) {
    const scored = list.filter(x => x.c.total != null), byQ = {}, quarters = {};
    scored.forEach(x => { const k = qKey(x.m); (byQ[k] = byQ[k] || []).push(x.c.total); });
    Object.keys(byQ).forEach(k => { quarters[k] = mean(byQ[k]); });
    const qs = Object.keys(quarters);
    return { quarters, months: scored.length, of: list.length, total: qs.length ? mean(qs.map(k => quarters[k])) : null,
      provisional: scored.some(x => x.c.provisional) || scored.length < list.length, capped: scored.some(x => x.c.capped),
      miss: list.reduce((a, x) => a + (x.c.miss || 0), 0) };
  }
  function loadTs(key) {
    const t = K.ts;
    if (!on()) return;
    t.busy = true; t.err = ''; t.rows = null; refresh('kpi');
    cfgReady().then(() => {
    const opts = periodOptions(t.mode);
    t.key = key || (opts.indexOf(t.key) !== -1 ? t.key : opts[0]);
    const months = periodMonths(t.key);
    const scope = typeof perfScope === 'function' ? perfScope() : null;
    const people = scope ? scope.people : [], ids = people.map(e => e.enroll);
    /* one request per month, so a year never runs into the row limit of a single request */
    Promise.all([
      K.adm.rows ? Promise.resolve() : call('responses').then(d => { K.adm.rows = d.rows; K.adm.kpis = d.kpis || []; K.adm.open = d.open || []; K.adm.checks = d.checks || []; }),
      ids.length ? cloud.sb.from('employee_state').select('enroll,data').in('enroll', ids) : Promise.resolve({ data: [] }),
      Promise.all(months.map(m => cloud.sb.from('kpi_approvals').select('enroll,kpi_code,status').eq('month', monthDate(m)).limit(5000))),
      Promise.all(months.map(m => cloud.sb.from('kpi_assessments').select('enroll,score').eq('month', monthDate(m)).limit(2000)))
    ]).then(([_, cs, aa, ss]) => {
      if (cs.error) throw cs.error;
      aa.forEach(a => { if (a.error) throw a.error; });
      const setup = ss.some(s => !!s.error);   /* kpi_assessments.sql has not been run yet */
      const group = list => { const g = {}; (list || []).forEach(x => { const k = String(x.enroll); (g[k] = g[k] || []).push(x); }); return g; };
      const calBy = {}, hasK = {}, tgt = {};
      (cs.data || []).forEach(x => { calBy[x.enroll] = (x.data && x.data.calendar) || []; });
      (K.adm.kpis || []).forEach(k => { hasK[String(k.enroll)] = 1; Object.keys(k.targets || {}).forEach(m => { if (String(k.targets[m]) !== '') tgt[k.enroll + '|' + m] = 1; }); });
      const per = months.map((m, i) => {
        const as = {};
        (setup ? [] : ss[i].data || []).forEach(x => { as[x.enroll] = x; });
        return { m, appr: group(aa[i].data), as, rows: group((K.adm.rows || []).filter(r => r.month === m)) };
      });
      t.months = months;
      t.rows = people.map(e => {
        const list = per.map(p => ({ m: p.m, c: msCalc({ month: p.m, me: e, hist: { rows: p.rows[e.enroll] || [] }, hasKpis: !!hasK[e.enroll], hasTarget: !!tgt[e.enroll + '|' + p.m],
          appr: p.appr[e.enroll] || [], assess: p.as[e.enroll] || null, setup, cal: calBy[e.enroll] || [] }) }));
        const ks = per.map(p => { const l = p.rows[e.enroll] || []; return l.length ? kpiScoreOf(l) : tgt[e.enroll + '|' + p.m] ? 0 : null; }).filter(v => v != null);
        return { e, list, r: rollUp(list), ks: mean(ks) };
      }).sort((x, y) => (y.r.total == null ? -1 : y.r.total) - (x.r.total == null ? -1 : x.r.total) || x.e.name.localeCompare(y.e.name));
    }).catch(e => { t.err = e.message || 'Could not load the team scores.'; })
      .finally(() => { t.busy = false; refresh('kpi'); });
    });
  }
  /* what the table shows, as plain values: used by the screen and by the file export */
  function tsData() {
    const t = K.ts;
    const fnName = k => (typeof FN_KEYS !== 'undefined' && FN_KEYS[k]) || k || '';
    const rows = t.rows.filter(x => !t.fn || x.e.function_key === t.fn);
    const p1 = v => v == null ? '' : Math.round(v * 1000) / 10;   /* a part, as a percent with one decimal */
    const sc = v => v == null ? '' : Math.round(v * 10) / 10;     /* a score out of 100, one decimal */
    let cols, line;
    if (t.mode === 'month') {
      cols = ['KPI achievement % (60)', 'Task delivery % (25)', 'Supervisor % (15)'];
      line = x => { const p = {}; ((x.list[0] || { c: { parts: [] } }).c.parts).forEach(q => { p[q.k] = q.v; }); return [p1(p.kpi), p1(p.task), p1(p.sup)]; };
    } else if (t.mode === 'quarter') {
      cols = t.months.map(mLabel);
      line = x => x.list.map(y => sc(y.c.total));
    } else {
      const qs = [1, 2, 3, 4].map(q => t.key + '-Q' + q).filter(k => periodMonths(k).length);
      cols = qs.map(periodLabel);
      line = x => qs.map(k => sc(x.r.quarters[k]));
    }
    const cap = x => (x.list[0] && x.list[0].c.cap) || 80;
    const status = x => x.r.total == null ? ['Not scored', 'neutral']
      : x.r.capped ? [t.mode === 'month' ? 'Capped at ' + cap(x) : 'Includes a capped month', 'danger']
      : x.r.provisional ? ['Provisional', 'warning'] : ['All parts counted', 'success'];
    return { rows, cols, line, status, sc, p1, fnName, period: t.mode !== 'month' };
  }
  function renderTeamScores() {
    const t = K.ts;
    if (!t.rows && !t.busy && !t.err) setTimeout(() => loadTs(t.key), 0);
    if (t.err) return errBox(t.err, 'kpim-ts-reload');
    if (t.busy || !t.rows) return loadingBox('Working out the team scores…');
    const d = tsData(), rows = d.rows;
    const fns = [...new Set(t.rows.map(x => x.e.function_key).filter(Boolean))].sort((a, b) => d.fnName(a).localeCompare(d.fnName(b)));
    const scored = rows.filter(x => x.r.total != null);
    const avg = mean(scored.map(x => x.r.total));
    const num = v => v === '' ? '<span class="kpim-muted">—</span>' : esc(v) + (t.mode === 'month' ? '%' : '');
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const tools = `<select class="input filter-select" data-kpim-change="ts-mode" aria-label="Period type">${opt('month', 'By month', t.mode)}${opt('quarter', 'By quarter', t.mode)}${opt('year', 'By year', t.mode)}</select>
      <select class="input filter-select" data-kpim-change="ts-key" aria-label="Period">${periodOptions(t.mode).map(k => opt(k, periodLabel(k), t.key)).join('')}</select>
      <select class="input filter-select" data-kpim-change="ts-fn" aria-label="Function"><option value="">All functions</option>${fns.map(f => opt(f, d.fnName(f), t.fn)).join('')}</select>
      <button type="button" class="btn" data-action="kpim-ts-reload">${icon('activity', 15)}<span>Refresh</span></button>
      <button type="button" class="btn" data-action="kpim-ts-csv">${icon('download', 15)}<span>Download CSV</span></button>`;
    return `<div class="toolbar">${tools}</div>
      <div class="stat-grid">
        ${statCard('People', String(rows.length), scored.length + ' scored')}
        ${statCard('Average KPI score', pctTxt(mean(rows.filter(x => x.ks != null).map(x => x.ks))), 'separate from the MMS score')}
        ${statCard('Average MMS score', avg == null ? '—' : avg.toFixed(1) + ' / 100', periodLabel(t.key), avg == null ? '' : avg >= 80 ? 'success' : avg >= 50 ? '' : 'danger')}
        ${statCard('Provisional', String(scored.filter(x => x.r.provisional).length), 'a part or a month is still missing')}
        ${statCard('Missing evidence', String(rows.filter(x => x.r.miss > 0).length), 'people with done work lacking a link')}
      </div>
      <div class="table-wrap flat mt-12"><table class="data-table"><thead><tr><th>Person</th><th>Function</th>${d.cols.map(c => `<th class="num">${esc(c)}</th>`).join('')}${d.period ? '<th class="num">Months scored</th>' : ''}<th class="num">${t.mode === 'month' ? 'MMS score' : t.mode === 'quarter' ? 'MMS quarter score' : 'MMS year score'}</th><th class="num">KPI score</th><th>Status</th></tr></thead><tbody>
        ${rows.map(x => { const st = d.status(x); return `<tr><td><b>${esc(x.e.name)}</b>${x.e.designation ? '<br><small class="kpim-muted">' + esc(x.e.designation) + '</small>' : ''}</td>
          <td>${esc(d.fnName(x.e.function_key))}</td>${d.line(x).map(v => `<td class="num">${num(v)}</td>`).join('')}${d.period ? `<td class="num">${x.r.months} of ${x.r.of}</td>` : ''}
          <td class="num">${x.r.total == null ? '—' : '<b>' + x.r.total.toFixed(1) + '</b>'}</td><td class="num">${x.ks == null ? '—' : '<b>' + pctTxt(x.ks) + '</b>'}</td><td>${badge(st[0], st[1])}${x.r.miss ? ' <small class="kpim-muted">' + x.r.miss + ' without evidence</small>' : ''}</td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="kpim-note">${t.mode === 'month' ? 'Same calculation as each person\'s own MMS score tab, with 5 points off for each undefended showcause. The KPI score is a separate number: every reported KPI, achievement up to 100% × weight. A part that cannot be measured yet is left out and the score is marked provisional.'
        : 'A quarter is the average of its scored months. A year is the average of its scored quarters, and starts in ' + MONTH_NAMES[K.cfg.yearStart - 1] + '. Months not scored are left out, and the result is marked provisional. The KPI score is the average of the months.'}</p>`;
  }
  function tsCsv() {
    const t = K.ts;
    if (!t.rows) return;
    const d = tsData();
    const head = ['Period', 'Enroll', 'Employee', 'Designation', 'Function'].concat(d.cols, d.period ? ['Months scored'] : [], ['MMS score', 'KPI score %', 'Status', 'Done items without evidence']);
    const lines = d.rows.map(x => [periodLabel(t.key), x.e.enroll, x.e.name, x.e.designation || '', d.fnName(x.e.function_key)]
      .concat(d.line(x), d.period ? [x.r.months + ' of ' + x.r.of] : [], [d.sc(x.r.total), d.p1(x.ks), d.status(x)[0], x.r.miss || 0]));
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const text = '\ufeff' + [head].concat(lines).map(r => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = 'Team scores ' + periodLabel(t.key) + (t.fn ? ' ' + d.fnName(t.fn) : '') + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  /* the signed-in person's own quarter and year, on the Monthly score tab */
  function msRollHtml() {
    const s = K.ms;
    if (!s.yAppr || !s.month) return '';
    const y = String(fyOf(s.month)), me = cloud.me;
    const at = (list, m) => list.filter(a => String(a.month).slice(0, 7) === m);
    const list = periodMonths(y).map(m => ({ m, c: msCalc({ month: m, me, hist: K.hist.data || { rows: [] }, hasKpis: !!K.init.kpis, hasTarget: ((K.hist.data || {}).kpis || []).some(x => x.targets && String(x.targets[m] == null ? '' : x.targets[m]) !== ''),
      appr: at(s.yAppr, m), assess: at(s.yAssess, m)[0] || null, setup: s.setup, cal: s.cal || state.calendar || [] }) }));
    const r = rollUp(list), qk = qKey(s.month), qList = list.filter(x => qKey(x.m) === qk);
    const qScored = qList.filter(x => x.c.total != null).length, qv = r.quarters[qk];
    return `<div class="card mt-16"><div class="kpim-h"><h3>MMS score: quarter and year</h3></div>
      <div class="stat-grid">
        ${statCard(periodLabel(qk), qv == null ? '—' : qv.toFixed(1) + ' / 100', qScored + ' of ' + qList.length + ' months scored')}
        ${statCard(periodLabel(y), r.total == null ? '—' : r.total.toFixed(1) + ' / 100', 'average of ' + Object.keys(r.quarters).length + ' scored quarter' + (Object.keys(r.quarters).length === 1 ? '' : 's'))}
      </div>
      <div class="table-wrap flat mt-12"><table class="data-table"><thead><tr><th>Month</th><th class="num">MMS score</th><th class="num">KPI score</th><th>Status</th></tr></thead><tbody>
        ${list.slice().reverse().map(x => `<tr><td>${esc(mLabel(x.m))}</td><td class="num">${x.c.total == null ? '—' : '<b>' + x.c.total.toFixed(1) + '</b>'}</td><td class="num">${pctTxt(kpiScoreOf(((K.hist.data || {}).rows || []).filter(r => r.month === x.m)))}</td>
          <td>${x.c.total == null ? badge('Not scored', 'neutral') : x.c.capped ? badge('Capped at ' + x.c.cap, 'danger') : x.c.provisional ? badge('Provisional', 'warning') : badge('All parts counted', 'success')}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="kpim-note">A quarter is the average of its scored months. The year is the average of its scored quarters, and starts in ${MONTH_NAMES[K.cfg.yearStart - 1]}.</p></div>`;
  }
  function rateHtml() {
    const s = K.ms;
    if (s.setup || !s.team.length) return '';
    const sel = (key, cur) => `<select class="input" data-r="${key}" aria-label="${esc(key)}"><option value="">–</option>${[1, 2, 3, 4, 5].map(n => `<option value="${n}"${+cur === n ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
    return `<div class="card mt-16"><div class="kpim-h"><h3>Rate your team – ${esc(mLabel(s.month))}</h3></div>
      <p class="kpim-note">Rate each person who reports to you, from 1 (weak) to 5 (excellent). This is 15% of their MMS score. You can change a rating until the month is locked.</p>
      <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>Person</th>${MS_POINTS.map(p => `<th>${esc(p[1])}</th>`).join('')}<th>Note</th><th></th></tr></thead><tbody>
      ${s.team.map(t => { const r = t.ratings || {}; return `<tr><td><b>${esc(t.name)}</b><br><small class="kpim-muted">${t.rated_at ? 'Rated ' + (+t.score * 5).toFixed(1) + ' of 5' : 'Not rated yet'}</small></td>
        ${MS_POINTS.map(p => `<td>${sel(p[0], r[p[0]])}</td>`).join('')}
        <td><input class="input" data-r="note" value="${esc(t.note || '')}" placeholder="Optional" aria-label="Note"></td>
        <td><button type="button" class="btn sm primary" data-action="kpim-ms-rate" data-enroll="${esc(t.enroll)}">Save</button></td></tr>`; }).join('')}
      </tbody></table></div></div>`;
  }
  function msRate(el) {
    const tr = el.closest('tr'), ratings = {};
    let blank = false;
    MS_POINTS.forEach(p => { const v = tr.querySelector('[data-r="' + p[0] + '"]').value; if (!v) blank = true; ratings[p[0]] = +v; });
    if (blank) { toast('Give all five ratings, from 1 to 5.', 'warning'); return; }
    el.disabled = true;
    cloud.sb.rpc('kpi_assessment_save', { p_enroll: el.dataset.enroll, p_month: monthDate(K.ms.month), p_ratings: ratings, p_note: tr.querySelector('[data-r="note"]').value.trim() || null })
      .then(r => {
        if (r.error) { el.disabled = false; toast(r.error.message || 'Could not save the rating.', 'danger'); return; }
        toast('Rating saved.', 'success'); loadMs(K.ms.month);
      });
  }
  function renderScore() {
    const s = K.ms;
    if (!s.loaded && !s.busy && !s.err) setTimeout(() => loadMs(s.month || msMonths()[0]), 0);
    if (K.init.kpis && !K.hist.data && !K.hist.busy && !K.hist.err) setTimeout(loadHist, 0);
    if (s.err) return errBox(s.err, 'kpim-ms-reload');
    /* wait for the KPI reports too, so the score is not shown without its largest part */
    if (s.busy || !s.loaded || (K.init.kpis && !K.hist.data && !K.hist.err)) return loadingBox('Working out your MMS score…');
    const c = msCalc();
    const pick = `<select class="input filter-select" data-kpim-change="ms-month" aria-label="Month">${msMonths().map(x => `<option value="${x}"${x === s.month ? ' selected' : ''}>${esc(mLabel(x))}</option>`).join('')}</select>`;
    const tone = c.total == null ? '' : c.total >= 80 ? 'success' : c.total >= 50 ? '' : 'danger';
    const mine = ((K.hist.data || {}).rows || []).filter(r => r.month === s.month), ks = kpiScoreOf(mine), nk = ((K.hist.data || {}).kpis || []).length;
    const gate = !c.miss ? '' : `<div class="callout mt-12">${icon('alert', 18)}<div><b>Evidence gate.</b> ${c.miss} done item${c.miss > 1 ? 's have' : ' has'} no evidence link. ${
      !c.gateOn ? 'From January 2027, that caps the monthly score at ' + c.cap + '.' : c.capped ? 'Your score is capped at ' + c.cap + ' (it would be ' + c.raw.toFixed(1) + ').' : 'Your score cannot go above ' + c.cap + ' until each one has a link, or is marked as needing no evidence.'}</div></div>`;
    return `<div class="toolbar">${pick}<button type="button" class="btn" data-action="kpim-ms-reload">${icon('activity', 15)}<span>Refresh</span></button></div>
      <div class="stat-grid">
        ${statCard('MMS score (monthly total)', c.total == null ? '—' : c.total.toFixed(1) + ' / 100', c.total == null ? 'Nothing to score yet' : c.provisional ? 'Provisional: scored on ' + c.avail + ' of 100 points' : 'All three parts counted', tone)}
        ${nk || ks != null ? statCard('KPI score', ks == null ? '—' : pctTxt(ks), 'Separate score · ' + mine.length + ' of ' + Math.max(nk, mine.length) + ' KPIs reported', ks == null ? '' : scoreBand(ks)[1]) : window.KPISCORE ? window.KPISCORE.cbdoCard(s.month) : ''}
        ${c.parts.map(p => statCard(p.label, p.v == null ? '—' : pc(p.v), MS_SHARE[p.k] + '% of the score')).join('')}
      </div>
      ${gate}
      ${c.marks ? `<div class="callout danger mt-12">${icon('alert', 18)}<div><b>Showcause: −${c.cut} points.</b> ${c.marks} showcause${c.marks > 1 ? 's' : ''} sent this month ${c.marks > 1 ? 'were' : 'was'} not defended. Open <b>Showcause</b> to see ${c.marks > 1 ? 'them' : 'it'}.</div></div>` : ''}
      <div class="table-wrap flat mt-12"><table class="data-table"><thead><tr><th>Part</th><th class="num">Share</th><th class="num">Result</th><th class="num">Points</th><th>How it was worked out</th></tr></thead><tbody>
        ${c.parts.map(p => `<tr><td><b>${esc(p.label)}</b></td><td class="num">${MS_SHARE[p.k]}</td><td class="num">${p.v == null ? '<span class="kpim-muted">left out</span>' : pc(p.v)}</td>
          <td class="num">${p.v == null ? '—' : '<b>' + (p.v * MS_SHARE[p.k]).toFixed(1) + '</b>'}</td><td><small>${esc(p.note)}</small></td></tr>`).join('')}
      </tbody></table></div>
      <p class="kpim-note">A part that cannot be measured yet is left out, and the score is worked out from the parts that can. It is final once all three parts are counted and the month is locked. The <b>KPI score</b> is a separate number: every KPI you reported, achievement up to 100% × weight.</p>
      ${msRollHtml()}
      ${rateHtml()}`;
  }

  /* ---------- draft email: opens a prefilled message in the person's own mail program; the app sends nothing ---------- */
  let emailMap = null;
  function emailOf(enroll) {
    if (emailMap) return Promise.resolve(emailMap[enroll] || '');
    return cloud.sb.from('employees').select('enroll,email,alt_email').eq('active', true).limit(2000).then(r => {
      if (r.error) throw r.error;
      emailMap = {};
      (r.data || []).forEach(x => { emailMap[x.enroll] = x.email || x.alt_email || ''; });
      return emailMap[enroll] || '';
    });
  }
  function revisionMailDraft(r) {
    const mon = mLabel(String(r.month).slice(0, 7));
    const due = r.revision_due_at ? new Date(r.revision_due_at).toLocaleDateString('en-GB') : 'the deadline';
    const subject = 'KPI report ' + r.kpi_code + ' for ' + mon + ': correction overdue';
    const body = 'Dear ' + (r.emp_name || 'colleague') + ',\n\n'
      + 'The KPI report ' + r.kpi_code + (r.kpi_name ? ' (' + r.kpi_name + ')' : '') + ' for ' + mon
      + ' was sent back for correction, and its deadline of ' + due + ' has passed.\n\n'
      + (r.decision_note ? 'What needs changing: ' + r.decision_note + '\n\n' : '')
      + 'Please correct the figures and send the report again in My KPIs.\n\nThank you,\n' + (cloud.me && cloud.me.name ? cloud.me.name : '');
    return { subject, body };
  }
  function draftMail(id) {
    const r = (K.team.watch || []).concat(NOTE.watch || []).find(x => x.id === id);
    if (!r) { toast('That report is no longer overdue.', 'warning'); return; }
    emailOf(r.enroll).then(to => {
      if (!to) { toast('No email address on file for ' + (r.emp_name || r.enroll) + '.', 'warning'); return; }
      const d = revisionMailDraft(r);
      window.location.href = 'mailto:' + to + '?subject=' + encodeURIComponent(d.subject) + '&body=' + encodeURIComponent(d.body);
    }).catch(e => toast(e.message || 'Could not find the email address.', 'danger'));
  }

  /* ---------- the bell: KPI notices (the app's notifications call these) ---------- */
  const NOTE = { mine: [], queue: [], watch: [], err: '', seen: null };
  function kpiLoad(notify) {
    if (!on() || isGuest()) return Promise.resolve();
    const me = cloud.me.enroll;
    return Promise.all([
      cloud.sb.from('kpi_approvals').select('*').eq('enroll', me).in('status', ['revision', 'approved']).is('owner_seen_at', null)
        .order('decided_at', { ascending: false }).limit(200),
      cloud.sb.rpc('kpi_queue'),
      cloud.sb.rpc('kpi_revision_watch')
    ]).then(([m, q, w]) => {
      if (m.error) throw m.error;
      if (q.error) throw q.error;
      if (w.error) throw w.error;
      NOTE.mine = m.data || [];
      NOTE.queue = (q.data || []).filter(x => x.enroll !== me);
      NOTE.watch = w.data || [];
      NOTE.err = '';
      const keys = NOTE.mine.map(r => 'm:' + r.id).concat(NOTE.queue.map(r => 'q:' + r.id));
      const fresh = NOTE.seen ? keys.filter(k => NOTE.seen.indexOf(k) === -1) : [];
      NOTE.seen = keys;
      if (notify && fresh.length) {
        const msg = fresh.length === 1 ? 'A KPI report needs your attention. Open the bell to see it.' : fresh.length + ' KPI reports need your attention. Open the bell to see them.';
        toast(msg, 'info');
        if (typeof desktopNotify === 'function') desktopNotify([msg]);
      }
    }).catch(e => {
      /* the approval tables may not exist yet (run the SQL files); the bell carries on without them */
      NOTE.mine = []; NOTE.queue = []; NOTE.watch = []; NOTE.err = e.message || 'Could not load KPI notices.';
    }).finally(() => {
      if (typeof renderOrdersBell === 'function') renderOrdersBell();
      if (typeof renderOrdersModal === 'function' && document.querySelector('[data-action="orders-tab"][data-tab="kpi"]')) renderOrdersModal();
    });
  }
  function kpiCount() { return on() && !isGuest() ? NOTE.mine.length + NOTE.queue.length + NOTE.watch.length : 0; }
  /* the bell's KPI tab: what this person reported on, what waits for them, and revisions overdue */
  function kpiTabHtml() {
    const row = (r, badgeHtml, sub, btn) => `<div class="kpim-note-row">${badgeHtml} <b>${esc(r.kpi_code)}</b>${r.kpi_name ? ' — ' + esc(r.kpi_name) : ''}
      <span class="kpim-muted">${esc(mLabel(String(r.month).slice(0, 7)))}</span>${sub ? '<div><small>' + sub + '</small></div>' : ''}${btn ? '<div>' + btn + '</div>' : ''}</div>`;
    const who = r => esc(r.emp_name || r.enroll);
    const dateOf = v => v ? esc(new Date(v).toLocaleDateString('en-GB')) : '—';
    let body = NOTE.err ? errBox(NOTE.err) : '';
    if (NOTE.mine.length) body += `<h3 class="kpim-sec">Your reports</h3>` + NOTE.mine.map(r => row(r,
      statusBadge(r.status),
      (r.decision_note ? esc(r.decision_note) + '. ' : '') + (r.status === 'revision' ? (monthClosed(String(r.month).slice(0, 7)) ? 'This month has ended. Add the correction to this month\'s report' : 'Send it again by ' + dateOf(r.revision_due_at)) : 'Approved by ' + esc(r.decided_by ? nameOfEnroll(r.decided_by) : 'your supervisor')),
      `<button type="button" class="btn sm" data-action="kpim-open" data-view="kpi/report">Open My KPIs</button>`)).join('');
    if (NOTE.queue.length) body += `<h3 class="kpim-sec">To decide</h3>` + NOTE.queue.map(r => row(
      { kpi_code: r.kpi_code, kpi_name: r.kpi_name, month: r.month },
      `${badge('Waiting', 'warning')} ${who(r)}`,
      'Decide by ' + dateOf(r.due_at) + (r.escalated_from ? ' · escalated to you' : ''),
      `<button type="button" class="btn sm primary" data-action="kpim-open" data-view="kpi/approvals">Open Team approvals</button>`)).join('');
    if (NOTE.watch.length) body += `<h3 class="kpim-sec">Revisions overdue</h3>` + NOTE.watch.map(r => row(
      { kpi_code: r.kpi_code, kpi_name: r.kpi_name, month: r.month },
      `${badge('Overdue', 'danger')} ${who(r)}`,
      'Due ' + dateOf(r.revision_due_at),
      `<button type="button" class="btn sm" data-action="kpim-draft-mail" data-id="${esc(r.id)}">Draft email</button> <button type="button" class="btn sm" data-action="kpim-open" data-view="kpi/approvals">Open Team approvals</button>`)).join('');
    if (NOTE.mine.length) body += `<div class="mt-12"><button type="button" class="btn sm" data-action="kpim-notes-seen">Mark my KPI notices as seen</button></div>`;
    if (!body) body = emptyState('check', 'No KPI notices', 'Reports you sent, decisions on them, and reports waiting for you appear here.');
    return { tools: '', body: `<div class="kpim-notes">${body}</div>` };
  }
  function kpiMarkSeen() {
    const months = [...new Set(NOTE.mine.map(r => String(r.month).slice(0, 7)))];
    Promise.all(months.map(m => cloud.sb.rpc('kpi_approval_seen', { p_month: monthDate(m) })))
      .then(() => { toast('KPI notices marked as seen.', 'success'); return kpiLoad(false); })
      .catch(e => toast(e.message || 'Could not mark them.', 'danger'));
  }
  window.kpiLoad = kpiLoad;
  window.kpiCount = kpiCount;
  window.kpiWaiting = () => NOTE.queue.length;
  window.kpiTabHtml = kpiTabHtml;

  /* ---------- wiring into the app ---------- */
  VIEWS.kpi = { title: 'My KPIs', render: () => { setTimeout(afterRender, 0); return renderPage(); } };
  const home = NAV.find(g => (g.items || []).some(i => i.view === 'tasks'));
  if (home && !home.items.some(i => i.view === 'kpi')) home.items.splice(home.items.findIndex(i => i.view === 'tasks'), 0, { view: 'kpi', label: 'My KPIs', icon: 'target' });

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="kpim-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    if (a === 'kpim-add-row') { const tb = el.closest('.kpim-card').querySelector('.kpim-acts tbody'); tb.insertAdjacentHTML('beforeend', actRow({})); renum(tb); tb.lastElementChild.querySelector('input').focus(); }
    else if (a === 'kpim-del-row') { const tr = el.closest('tr'), tb = tr.parentNode; if (tb.rows.length > 1) tr.remove(); else $$('[data-a]', tr).forEach(x => { x.value = ''; }); renum(tb); captureDraft(); }
    else if (a === 'kpim-save') save();
    else if (a === 'kpim-reload') { K.msg = null; if (K.init) loadMonth(K.month); else { K.initErr = ''; ensureInit(); } }
    else if (a === 'kpim-retry') { K.initErr = ''; K.init = null; renderView(); }
    else if (a === 'kpim-adm-reload') loadAdmin();
    else if (a === 'kpim-hist-reload') loadHist();
    else if (a === 'kpim-team-decide') teamDecide(el);
    else if (a === 'kpim-team-all') teamApproveAll(el.dataset.key);
    else if (a === 'kpim-team-reload') loadTeam();
    else if (a === 'kpim-open') { closeModal(); goto(el.dataset.view); }
    else if (a === 'kpim-notes-seen') kpiMarkSeen();
    else if (a === 'kpim-ms-reload') { K.hist.err = ''; loadMs(K.ms.month); }
    else if (a === 'kpim-ms-rate') msRate(el);
    else if (a === 'kpim-ts-reload') { K.adm.rows = null; loadTs(K.ts.key); }
    else if (a === 'kpim-ts-csv') tsCsv();
    else if (a === 'kpim-cfg-save') cfgSave();
    else if (a === 'kpim-rv-save') rvSave();
    else if (a === 'kpim-rv-add') rvAdd();
    else if (a === 'kpim-draft-mail') draftMail(el.dataset.id);
    else if (a === 'kpim-deleg-save') delegSave();
    else if (a === 'kpim-deleg-clear') delegClear();
    else if (a === 'kpim-deleg-reload') loadDeleg();
    else if (a === 'kpim-lock-month') lockAction();
    else if (a === 'kpim-reopen') reopenRow(el);
    else if (a === 'kpim-lock-reload') loadLock();
    else if (a === 'kpim-set-reload') { K.set.msg = null; loadSet(); }
    else if (a === 'kpim-set-add') { captureSet(); const S = K.set; (S.draft[S.enroll] = S.draft[S.enroll] || []).push({ targets: {} }); renderView(); }
    else if (a === 'kpim-set-del') { el.closest('.kpim-setcard').remove(); captureSet(); renderView(); }
    else if (a === 'kpim-set-save') saveSet();
    else if (a === 'kpim-set-mode') { captureSet(); K.set.mode = el.dataset.mode; K.tg.msg = null; renderView(); }
    else if (a === 'kpim-tg-save') saveTargets();
    else if (a === 'kpim-tg-undo') { K.tg.edits = {}; K.tg.msg = null; renderView(); }
    else if (a === 'kpim-report-month') {
      ui.tabs.kpi = 'report'; K.msg = null;
      if (el.dataset.month !== K.month || !K.data) loadMonth(el.dataset.month); else renderView();
      window.scrollTo(0, 0);
    }
    else if (a === 'kpim-csv') csv();
    else if (a === 'kpim-view') viewRow(el.dataset.id);
    else if (a === 'kpim-edit') editRow(el.dataset.id);
    else if (a === 'kpim-edit-save') saveEdit(el.dataset.id, el);
    else if (a === 'kpim-delete') delRow(el.dataset.id);
  }, true);
  document.addEventListener('change', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-kpim-change]') : null;
    if (!el) return;
    const f = el.dataset.kpimChange;
    if (f === 'month') { K.msg = null; loadMonth(el.value); }
    else if (f === 'hist-month') { K.hist.month = el.value; renderView(); }
    else if (f === 'lock-month') { K.lock.month = el.value; loadLock(); }
    else if (f === 'ms-month') loadMs(el.value);
    else if (f === 'ts-mode') { K.ts.mode = el.value; K.ts.key = ''; loadTs(); }
    else if (f === 'ts-key') loadTs(el.value);
    else if (f === 'ts-fn') { K.ts.fn = el.value; renderView(); }
    else if (f === 'tg-who') { K.tg.who = el.value; K.tg.msg = null; renderView(); }
    else if (f === 'set-emp') { captureSet(); K.set.enroll = el.value; K.set.msg = null; renderView(); }
    else if (f.indexOf('adm-') === 0) { K.adm[f.slice(4)] = el.value; if (f === 'adm-fn') K.adm.emp = ''; renderView(); }
  }, true);
  document.addEventListener('input', e => {
    if (e.target && e.target.dataset && e.target.dataset.tg) { const x = e.target, p = x.dataset.tg.split('|'), k = K.set.data.list.find(q => q.enroll === p[0] && q.code === p[1]); K.tg.edits[x.dataset.tg] = x.value; x.classList.toggle('changed', !tgSame(x.value, k && k.targets[p[2]])); tgBar(); }
    else if (e.target && e.target.matches && e.target.matches('[data-kpim-search]')) { K.adm.q = e.target.value; applySearch(); }
    else if (e.target && e.target.closest && e.target.closest('#kpimForm')) { captureDraft(); liveScore(); }   /* keep typing even if the person leaves the page */
    else if (e.target && e.target.closest && (e.target.closest('#kpimSet') || e.target.id === 'kpimSetSbu' || e.target.id === 'kpimSetWing')) captureSet();
  }, true);
  /* after any redraw of the admin tab, keep the search filter applied */
  const mo = new MutationObserver(() => { if (K.adm.q && $('.kpim-adm')) applySearch(); });
  if (document.getElementById('view')) mo.observe(document.getElementById('view'), { childList: true });

  Object.assign(K, { renderPage, renderAdmin, renderKpiSetup, call, loadAdmin, M, cfgReady, pctTxt, mLabel, loadingBox, errBox, kpiScoreOf, scoreBand, openMonth, monthClosed, unitTxt, today: () => todayDhaka() });
  if (typeof buildNav === 'function' && document.getElementById('nav') && document.getElementById('nav').children.length) buildNav();
})();
