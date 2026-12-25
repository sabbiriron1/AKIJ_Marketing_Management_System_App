/* =========================================================================
   Marketing Led Revenue (ROMI) — loaded after the main app script.
   A brand's Marketing Led Revenue = Brand (Brand Custodians: offline and
   digital together) + PR, reported per SBU each month on the 1st–5th and signed
   off by the submitter's supervisor. Database rules: supabase/mlr.sql.
   ========================================================================= */
(function () {
  'use strict';
  const GATES = {
    offline: { label: 'Brand (offline + digital)', fn: 'brand', team: 'Brand Custodians' },   /* 'offline' is only the stored key */
    pr: { label: 'PR', fn: 'pr', team: 'PR & Media' }
  };
  const GATE_OF_FN = { brand: 'offline', pr: 'pr' };
  const CHANNELS = ['Dealer / retailer meet', 'Trade promotion', 'Activation / BTL / health camp', 'Events & activations',
    'OOH (billboard, signage)', 'ATL (TV, print, radio)', 'CRM / SMS / WhatsApp / email', 'PR & media coverage', 'Partnership / corporate tie-up',
    'Networking / referral programme', 'Outlet / branch launch (marketing part)', 'Other'];
  const TRACE_WAYS = ['Dealer / retailer order list', 'Coupon or promo code', 'Hotline or toll-free number', 'Tracked link (UTM) or pixel',
    'MoU or corporate deal', 'CRM or customer list', 'Media monitoring or enquiry log', 'Other'];
  const ROMI_SHEET = 'https://docs.google.com/spreadsheets/d/12sGMJBre6zgjreVTylu3NLmBmmPDBSCLs14-e1rzZkk/edit';
  const WINDOW_DAYS = 5;
  const M = window.MLR = { sbus: [], cover: [], status: [], kpi: [], month: '', loadedFor: '', busy: false, shownPopup: false, tab: 'status' };
  M.kinds = []; M.channels = [];

  /* ---------- small helpers ---------- */
  const fmtBDT = n => n == null || n === '' || isNaN(+n) ? '—' : Math.round(+n).toLocaleString('en-IN');
  const fmtCr = n => n == null || isNaN(+n) ? '—' : (+n / 1e7).toFixed(2) + ' Cr';
  const pad = n => String(n).padStart(2, '0');
  function dhakaToday() {
    const d = new Date(Date.now() + (6 * 60 + new Date().getTimezoneOffset()) * 60000);
    return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
  }
  function reportMonth() { const t = dhakaToday(); const d = new Date(t.y, t.m - 1, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-01'; }
  function monthLabel(iso) { const [y, m] = String(iso).split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
  /* November 2026 was the first month, opened after its 1st–5th window: it is never marked late */
  const LATE_FROM = '2026-12-01';
  function lateExempt(month) { return String(month) < LATE_FROM; }
  function inWindow() { return dhakaToday().d <= WINDOW_DAYS; }
  function deadlineLabel(month) { const [y, m] = month.split('-').map(Number); return '5 ' + new Date(y, m, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
  function on() { return typeof cloudSignedIn === 'function' && cloudSignedIn() && cloud.sb; }
  function myGate() { return on() && !isGuest() ? GATE_OF_FN[cloud.me.function_key] || '' : ''; }
  function sbuLabel(s) { const x = M.sbus.find(o => o.sbu === s); return x ? x.label : s; }
  function mySbus() {
    const g = myGate();
    if (!g) return [];
    if (g === 'pr') return M.sbus.filter(s => s.active !== false).map(s => s.sbu);
    return M.cover.filter(c => c.enroll === cloud.me.enroll).map(c => c.sbu)
      .sort((a, b) => (M.sbus.find(s => s.sbu === a) || {}).sort - (M.sbus.find(s => s.sbu === b) || {}).sort);
  }
  function approverOf(en) {
    const me = cloud.roster.find(e => e.enroll === en);
    if (!me) return null;
    const act = cloud.roster.filter(e => e.active !== false && e.enroll !== en);
    return act.find(e => normName(me.supervisor) && normName(e.name) === normName(me.supervisor))
      || act.find(e => e.role === 'lead' && e.function_key === me.function_key)
      || act.find(e => e.role === 'admin') || null;
  }
  const statusBadge = st => st === 'missing' ? badge('Not sent', 'neutral')
    : badge((DECISIONS[st] || { label: st }).label, (DECISIONS[st] || {}).tone || 'neutral');
  function errMsg(e) { return String((e && (e.message || e.error_description)) || e || 'Unknown error').replace(/^.*?ERROR:\s*/, ''); }

  /* ---------- data ---------- */
  async function loadBase() {
    if (M.sbus.length) return;
    const [s, c] = await Promise.all([cloud.sb.from('mlr_sbus').select('*').order('sort'), cloud.sb.from('mlr_cover').select('*')]);
    if (s.error) throw s.error;
    M.sbus = s.data || [];
    M.cover = (c && c.data) || [];
  }
  async function loadMonth(month) {
    const [st, k] = await Promise.all([cloud.sb.rpc('mlr_status', { p_month: month }), cloud.sb.rpc('mlr_kpi', { p_month: month })]);
    if (st.error) throw st.error;
    M.month = month;
    M.status = st.data || [];
    M.kpi = (k && k.data) || [];
    try { await loadCalc(month); } catch (e) { M.calc = []; }
    M.loadedFor = month;
  }
  /* Calculation settings and the Brand ROMI rows (with campaigns still running) for a month */
  async function loadCalc(month) {
    const [st, c] = await Promise.all([cloud.sb.from('mlr_settings').select('*').eq('id', 1), cloud.sb.rpc('mlr_offline_calc', { p_month: month })]);
    M.settings = (st && st.data && st.data[0]) || M.settings || { credit_pct: 60, profit_bar_pct: 20 };
    M.calc = (c && !c.error && c.data) || [];
    M.calcFor = month;
  }
  /* SBUs of my gate this month that still need a report (not sent, or rejected) */
  function openSbus() {
    const g = myGate();
    return mySbus().filter(s => {
      const r = M.status.find(x => x.sbu === s && x.gate === g);
      return !r || r.status === 'missing' || r.status === 'rejected';
    });
  }
  function myRevisionItems() {
    return (orders.so || []).filter(x => x.owner_enroll === cloud.me.enroll && x.kind === 'done' && x.decision === 'revision'
      && String(x.cal_id || '').indexOf('mlr:') === 0 && !soResubOf(x));
  }

  /* ---------- the monthly activity in the person's own calendar ---------- */
  const CAL_ID = 'cal-mlr-monthly';
  function ensureCalendarTask() {
    if (!myGate() || cloud.viewing !== cloud.me.name || !Array.isArray(state.calendar)) return null;
    let c = state.calendar.find(a => a.mlr || a.id === CAL_ID);
    const ap = approverOf(cloud.me.enroll);
    if (!c) {
      const t = dhakaToday();
      c = {
        id: CAL_ID, mlr: true, activity: 'Marketing Led Revenue', owner: cloud.me.name, signoff: ap ? ap.name : '',
        status: 'not_started', date: t.y + '-' + pad(t.m + 1) + '-01', timeline: 'single', frequency: 'monthly',
        monthlyMode: 'first_days', lastDays: WINDOW_DAYS, weekdays: [], hours: 1, category: 'Repetitive', objective: 'Revenue',
        details: 'Report last month\'s marketing-led revenue (' + GATES[myGate()].label + ') for each SBU you cover, with evidence, by the 5th.',
        evidence: '', statusOverrides: {}
      };
      state.calendar.push(c);
      save();
    } else if (ap && c.signoff !== ap.name) { c.signoff = ap.name; save(); }
    return c;
  }
  /* Digital no longer reports: take the old monthly report activity out of their own calendar */
  function dropOldCalendarTask() {
    if (!on() || isGuest() || cloud.me.function_key !== 'digital' || cloud.viewing !== cloud.me.name || !Array.isArray(state.calendar)) return;
    const n = state.calendar.length;
    state.calendar = state.calendar.filter(a => !(a.mlr && a.id === CAL_ID));
    if (state.calendar.length !== n) { save(); if (ui.view === 'calendar' || ui.view === 'tasks') renderView(); }
  }
  /* once every SBU of mine is sent for the month, the activity's days this month are done */
  function syncCalendarDone() {
    const c = ensureCalendarTask();
    if (!c || M.loadedFor !== reportMonth() || !mySbus().length) return;
    const done = !openSbus().length;
    const t = dhakaToday();
    let changed = false;
    for (let d = 1; d <= 10; d++) {
      const ds = t.y + '-' + pad(t.m + 1) + '-' + pad(d);
      if (!calOccursOn(c, ds)) continue;
      const cur = (c.statusOverrides && c.statusOverrides[ds]) || c.status || 'not_started';
      if (done && cur !== 'done') { calSetStatus(c, ds, 'done'); changed = true; }
    }
    if (changed) { save(); if (ui.view === 'calendar' || ui.view === 'tasks') renderView(); }
  }

  /* ---------- the form ---------- */
  /* Brand Custodians report offline and digital campaigns; [name, months it keeps working] as in the Google ROMI system */
  const OFF_CHANNELS = [['Dealer / retailer meet', 1], ['Trade promotion', 1], ['Activation / BTL / health camp', 1], ['Events & activations', 3],
    ['OOH (billboard, signage)', 1], ['ATL (TV, print, radio)', 3], ['Gift & printing / POSM', 2], ['Partnership / corporate tie-up', 6],
    ['Networking / referral programme', 3], ['Outlet / branch launch (marketing part)', 12], ['CRM / SMS / WhatsApp / email', 1],
    ['Research & consultancy', 6], ['Digital campaigns (brand-run)', 1],
    ['Digital paid ads / boosting', 1], ['Social media organic content', 1], ['Influencer', 1], ['Website, SEO & e-commerce', 1], ['Other', 1]];
  const KINDS = ['Campaign', 'Always-on (every month)', 'Event & networking', 'Partnership', 'Trade promotion', 'Brand asset / launch', 'Other'];
  const METHODS = {
    zones: { label: 'Zone-wise sales: the MMS compares zones that had marketing activity with zones that had none (recommended)', value: '' },
    source: { label: 'We record where each customer came from (offline and digital marketing)', value: 'Sales from customers brought by marketing, without PR (BDT)' },
    share: { label: 'Strategic Planning gave us the marketing share %', value: 'Marketing share of sales (%)' },
    baseline: { label: 'We estimate what sales would have been without marketing', value: 'Expected sales without marketing (BDT)' },
    traced: { label: 'Only the revenue traced to our campaigns', value: '' }
  };
  M.channels = OFF_CHANNELS.map(c => c[0]); M.kinds = KINDS;
  const chMonths = ch => { const x = OFF_CHANNELS.find(c => c[0] === ch); return x ? x[1] : 1; };
  const num = v => (v === '' || v == null || isNaN(+v)) ? 0 : +v;
  /* ACCL profile: fixed zones, same-month-last-year (SPLY) baseline, activity list from the marketing budget, zones per campaign */
  const hasAccl = sbu => sbu === 'ACCL' && !!window.ACCL_DATA;
  /* ACCL compares with the same month last year (SPLY); other brands with the average of the last 6 months */
  const splyOn = sbu => sbu === 'ACCL';
  const acclCat = name => ((window.ACCL_DATA || {}).catalog || []).find(c => c.name === name) || null;
  function acclZoneRows(month) {
    const D = window.ACCL_DATA, got = (D.zones || {})[month];
    return got ? got.map(z => ({ zone: z.zone, base: z.sply, actual: z.actual, active: false })) : D.zoneNames.map(n => ({ zone: n, base: '', actual: '', active: false }));
  }
  /* The registers (Demarcation, Campaign, Commission / Trade Offer / Offer) feed this form: the employee only enters expenses */
  const regOn = sbu => !!(window.MLR_REG && window.MLR_REG.hasDemarc(sbu));
  function regLines(sbu, month) { return regOn(sbu) ? window.MLR_REG.linesFor(sbu, month).map(l => Object.assign(emptyLine(), l)) : []; }
  const splitZ = v => String(v || '').split(';').map(x => x.trim()).filter(Boolean);
  function namedZones(lines, sbu) {
    const set = new Set(), add = v => splitZ(v).forEach(x => set.add(x.toLowerCase()));
    (lines || []).forEach(l => add(l.zones));
    ((calcRow(sbu) || {}).running || []).forEach(c => add(c.zones));
    return set;
  }
  function draftKey(month) { return 'mms_mlr_draft:' + cloud.me.enroll + ':' + month; }
  function emptyLine() { return { activity: '', kind: '', channel: '', spend: '', effort: '', months: '', revenue: '', how: '', evidence: '', zones: '', ref: '', reg: '', note: '', budget: '', spentBefore: '' }; }
  const opt = (list, v, ph) => `<option value="">${esc(ph)}</option>` + list.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
  /* PR: one table row per activity */
  function lineRow(sbuIdx, i, l) {
    return `<tr data-line="${i}">
      <td><input type="text" class="mlr-in" data-k="activity" value="${esc(l.activity)}" placeholder="e.g. Newspaper feature on the new product" maxlength="200"></td>
      <td><select class="mlr-in" data-k="channel">${opt(CHANNELS, l.channel, 'Channel…')}</select></td>
      <td><input type="number" class="mlr-in num" data-k="spend" value="${esc(l.spend)}" min="0" step="1" placeholder="0"></td>
      <td><input type="number" class="mlr-in num" data-k="revenue" value="${esc(l.revenue)}" min="0" step="1" placeholder="0"></td>
      <td><select class="mlr-in" data-k="how">${opt(TRACE_WAYS, l.how, 'How traced…')}</select></td>
      <td><input type="url" class="mlr-in" data-k="evidence" value="${esc(l.evidence)}" placeholder="https://…"></td>
      <td><button type="button" class="icon-btn mlr-del" title="Remove this activity" aria-label="Remove">${icon('trash', 15)}</button></td>
    </tr>`;
  }
  /* Brand Custodian: one card per campaign */
  function campCard(i, l, accl) {
    const f = (k, label, input) => `<div class="field" style="margin:0"><label style="font-size:12px">${label}</label>${input}</div>`;
    const n = (k, ph, extra) => `<input type="number" class="mlr-in num" data-k="${k}" value="${esc(l[k] == null ? '' : l[k])}" min="0" step="1" placeholder="${ph}"${extra || ''}>`;
    const groups = accl ? [...new Set(window.ACCL_DATA.catalog.map(c => c.group))] : [];
    const pick = !accl ? '' : `<div class="field" style="margin:0 0 8px"><label style="font-size:12px">Pick from the ACCL marketing budget 2026-27 (fills type, channel and months)</label>
        <select class="mlr-cat"><option value="">Choose an activity from the budget, or fill it in below…</option>${groups.map(g => `<optgroup label="${esc(g)}">${window.ACCL_DATA.catalog.map((c, k) => c.group === g ? `<option value="${k}"${l.ref === c.name ? ' selected' : ''}>${esc(c.name)}${c.budget ? ' — budget ' + fmtBDT(c.budget) : ''}</option>` : '').join('')}</optgroup>`).join('')}</select>
        <input type="hidden" class="mlr-in" data-k="ref" value="${esc(l.ref || '')}"></div>`;
    const where = !accl ? '' : `<div class="field" style="margin:8px 0 0"><label style="font-size:12px">Where did it run? <span class="muted">Tick the zones. Tick none for a national activity (counted as cost; it affects every zone alike, so it creates no zone lift).</span></label>
        <div class="mlr-zchips" data-sig=""></div><input type="hidden" class="mlr-in" data-k="zones" value="${esc(l.zones || '')}"></div>`;
    return `<div class="mlr-camp" data-line="${i}" style="border:1px solid var(--line, #e5e7eb);border-radius:10px;padding:10px;margin-top:8px">
      ${pick}
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr)) auto;gap:8px;align-items:end">
        ${f('activity', 'Campaign / activity', `<input type="text" class="mlr-in" data-k="activity" value="${esc(l.activity)}" placeholder="e.g. Dealer meet, Chattogram" maxlength="200">`)}
        ${f('kind', 'Type', `<select class="mlr-in" data-k="kind">${opt(KINDS, l.kind, 'Type…')}</select>`)}
        ${f('channel', 'Channel', `<select class="mlr-in" data-k="channel">${opt(OFF_CHANNELS.map(c => c[0]), l.channel, 'Channel…')}</select>`)}
        <button type="button" class="icon-btn mlr-del" title="Remove this campaign" aria-label="Remove">${icon('trash', 15)}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px">
        ${f('spend', 'Amount spent (BDT)', n('spend', '0'))}
        ${f('effort', 'Staff effort value (BDT, optional)', n('effort', '0'))}
        ${f('months', 'Months it keeps working', n('months', String(chMonths(l.channel)), ' max="60"'))}
        ${f('revenue', 'Revenue traced to it (BDT)', n('revenue', '0'))}
      </div>
      ${where}
      <div class="mlr-trace" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-top:8px">
        ${f('how', 'How the revenue is traced', `<select class="mlr-in" data-k="how">${opt(TRACE_WAYS, l.how, 'How traced…')}</select>`)}
        ${f('evidence', 'Evidence link', `<input type="url" class="mlr-in" data-k="evidence" value="${esc(l.evidence)}" placeholder="https://… (order list, coupon sheet, MoU)">`)}
      </div>
      <div class="small muted mlr-camp-calc" style="margin-top:6px"></div>
    </div>`;
  }
  /* A line that comes from the registers: it cannot be changed, only its expense for the month is entered */
  function regRow(i, l) {
    const hid = (k, v) => `<input type="hidden" class="mlr-in" data-k="${k}" value="${esc(v == null ? '' : v)}">`;
    const where = splitZ(l.zones).length > 4 ? splitZ(l.zones).length + ' zones' : (splitZ(l.zones).join(', ') || 'all zones');
    const bud = num(l.budget), sp = num(l.spentBefore);
    return `<div class="mlr-camp mlr-reg" data-line="${i}" style="border:1px solid var(--line, #e5e7eb);border-radius:10px;padding:8px 10px;margin-top:6px">
      <div style="display:grid;grid-template-columns:minmax(240px,2fr) minmax(160px,1fr);gap:10px;align-items:end">
        <div><div style="font-weight:600">${esc(l.activity)}</div>
          <div class="small muted">${esc(l.note || '')} · ${esc(where)}</div>
          <div class="small muted">Budget ${fmtBDT(bud)} BDT · reported in earlier months ${fmtBDT(sp)} BDT · left ${fmtBDT(Math.max(bud - sp, 0))} BDT</div>
          ${['activity', 'kind', 'channel', 'months', 'zones', 'ref', 'reg', 'effort'].map(k => hid(k, l[k])).join('')}</div>
        <div class="field" style="margin:0"><label style="font-size:12px">Expense this month (BDT) *</label><input type="number" class="mlr-in num" data-k="spend" value="${esc(l.spend)}" min="0" step="1" placeholder="0 if none"></div>
      </div>
      <div class="mlr-over field" style="margin:6px 0 0;display:none"><label style="font-size:12px;color:#b45309">This is over its budget. Why? (required)</label><input type="text" class="mlr-in" data-k="over_note" maxlength="300" value="${esc(l.over_note || '')}" placeholder="e.g. extra dealers added, price rise, approved by …"></div>
      <div class="small muted mlr-camp-calc" style="margin-top:4px" data-bud="${esc(bud)}" data-sp="${esc(sp)}"></div>
    </div>`;
  }
  function calcRow(sbu) { return (M.calcFor === M.formMonth ? M.calc : []).find(x => x.sbu === sbu) || null; }
  function offlineSection(it, idx) {
    const regMode = regOn(it.sbu), accl = regMode;
    const lines = it.lines || [];
    const m = it.method || '';
    const run = (calcRow(it.sbu) || {}).running || [];
    const v = k => esc(it[k] == null ? '' : it[k]);
    return `<div class="card mlr-sbu" data-sbu="${esc(it.sbu)}" data-gate="offline" style="padding:14px;margin-bottom:12px">
      <h3 style="margin:0">${esc(sbuLabel(it.sbu))}</h3>
      <label class="check-field" style="margin-top:8px"><input type="checkbox" class="mlr-direct-on"${m === 'direct' ? ' checked' : ''}><span><b>Direct entry</b> — only give the Marketing Led Revenue in BDT, an evidence file link and a note (no campaign details)</span></label>
      <label class="check-field" style="margin-top:8px"><input type="checkbox" class="mlr-recruit-on"${m === 'recruit' ? ' checked' : ''}><span><b>Recruitment</b> — report from a customer sales table: the MMS finds the new and won-back customers of the month</span></label>
      <div class="mlr-recruit" style="margin-top:10px;${m === 'recruit' ? '' : 'display:none'}">
        ${(() => { const mm = rcMonths(M.formMonth || reportMonth()), bx = 'border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:10px 12px;margin:0 0 10px;background:var(--surface,#fff)', hd = 'margin:0 0 4px;font-size:14px';
          return `<div style="${bx}"><h4 style="${hd}">Step 1. Get your sales data</h4>
            <p class="small muted" style="margin:0 0 6px"><b>A. If you have the workbook from the database</b> (one sheet for each month, named like "November 26", with the columns <i>Customer Code</i> and <i>Amount</i>): use it as it is. You need the 4 months up to ${esc(monthLabel(M.formMonth || reportMonth()))} and the same 4 months of last year, 8 sheets in all. Go to step 3.</p>
            <p class="small muted" style="margin:0 0 6px"><b>B. If you do not have it</b>, download a blank table and fill it in step 2.</p>
            <button type="button" class="btn sm mlr-rctemplate">Download the blank table (CSV)</button></div>
          <div style="${bx}"><h4 style="${hd}">Step 2. Only for option B: fill the blank table in Excel</h4>
            <table class="small" style="border-collapse:collapse;margin:4px 0"><tr style="background:var(--surface-2,#f1f5f9)"><th style="padding:3px 8px;text-align:left">customer_code</th>${mm.map((x, i) => `<th style="padding:3px 8px;text-align:right">${esc(x)}${i === 0 ? '<br>(this month)' : i === 4 ? '<br>(last year)' : ''}</th>`).join('')}</tr>
              <tr><td style="padding:3px 8px">C1001</td><td style="padding:3px 8px;text-align:right">1200</td><td style="padding:3px 8px;text-align:right">0</td><td style="padding:3px 8px;text-align:right">0</td><td style="padding:3px 8px;text-align:right">0</td><td style="padding:3px 8px;text-align:right">800</td><td style="padding:3px 8px;text-align:right">500</td><td style="padding:3px 8px;text-align:right">0</td><td style="padding:3px 8px;text-align:right">0</td></tr></table>
            <ul class="small muted" style="margin:4px 0 0 18px;padding:0"><li>One row for each customer who bought in any of these 8 months.</li><li>Type the <b>quantity</b> (bags, CFT or tons). Type <b>0</b> for a month with no purchase.</li><li>Use the <b>customer code</b>, never the name.</li><li>The example row is a customer who bought 1200 this month and nothing in the 3 months before: the MMS counts that customer as <b>recruited</b>.</li></ul></div>
          <div style="${bx}"><h4 style="${hd}">Step 3. Give the file to the MMS</h4>
            <div class="field" style="margin:0 0 8px"><label>Choose the database workbook (.xlsx) or your filled table (.csv)</label><input type="file" class="mlr-rcfile" accept=".xlsx,.csv,.txt"><div class="mlr-rcmsg small" style="margin-top:4px"></div></div>
            <div class="field" style="margin:0"><label>Or paste the rows from Excel here (rows from the file also appear here)</label><textarea class="mlr-rtop" data-k="rc_data" rows="4" placeholder="C1001,1200,0,0,0,800,500,0,0">${m === 'recruit' ? esc(it.rc_data || '') : ''}</textarea></div>
            <div class="mlr-rcprev small" style="margin:8px 0 0;padding:8px 10px;background:var(--surface-2,#f1f5f9);border-radius:8px"></div></div>
          <div style="${bx}"><h4 style="${hd}">Step 4. Price of one unit (Tk)</h4>
            <p class="small muted" style="margin:0 0 6px"><b>Amount in taka (the database workbook): the MMS fills 1 and locks the box. Do not change it.</b> Only a table of <b>quantities</b> needs a price (for example, ARMCL Tk 370 for one CFT): the MMS multiplies each quantity by it to get taka.</p>
            <div class="field" style="margin:0;max-width:260px"><input type="number" class="mlr-rtop" data-k="rc_price" min="0" step="any" value="${m === 'recruit' ? v('rc_price') : ''}" placeholder="1"></div></div>
          <div style="${bx}"><h4 style="${hd}">Step 5. Sales from marketing leads (optional)</h4>
            <p class="small muted" style="margin:0 0 6px">Fill this only if you can <b>prove</b> that some sales came from a marketing lead: an app order, a referral, an event enquiry, a coupon. Type the total taka of those sales. <b>Do not include customers who are already in your recruited customers</b>, or they would be counted twice. Example: orders through the IHB app, Tk 12,58,400. If you have no lead record, leave it blank.</p>
            <div class="field" style="margin:0;max-width:260px"><input type="number" class="mlr-rtop" data-k="rc_traced" min="0" step="1" value="${m === 'recruit' ? v('rc_traced') : ''}" placeholder="0"></div></div>
          <div style="${bx}"><h4 style="${hd}">Step 6. Evidence and note</h4>
            <div class="field" style="margin:0 0 8px"><label>Link to your files (the customer table and any lead record)</label><input type="url" class="mlr-rtop" data-k="rc_evidence" value="${m === 'recruit' ? v('romi_link') : ''}" placeholder="https://drive.google.com/…"></div>
            <div class="field" style="margin:0"><label>Note: where the table comes from and anything unusual</label><textarea class="mlr-rtop" data-k="rc_note" rows="2" maxlength="1000">${m === 'recruit' ? esc(it.notes || '') : ''}</textarea></div></div>`; })()}
        <p class="small muted" style="margin:0">Recruited sales are reported as <b>attributed</b> (a count, not proof). The part above last year's pattern is shown as <b>proven</b>. No ROMI is worked out.</p>
      </div>
      <div class="mlr-direct" style="margin-top:10px;${m === 'direct' ? '' : 'display:none'}">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px">
          <div class="field" style="margin:0"><label>Marketing Led Revenue (BDT)</label><input type="number" class="mlr-dtop" data-k="direct_revenue" min="0" step="1" value="${m === 'direct' ? v('method_value') : ''}"></div>
          <div class="field" style="margin:0"><label>Evidence file link</label><input type="url" class="mlr-dtop" data-k="direct_evidence" value="${m === 'direct' ? v('romi_link') : ''}" placeholder="https://drive.google.com/…"></div>
        </div>
        <div class="field" style="margin:10px 0 0"><label>Note: how this revenue was found</label><textarea class="mlr-dtop" data-k="direct_note" rows="3" maxlength="1000">${m === 'direct' ? esc(it.notes || '') : ''}</textarea></div>
        <p class="small muted" style="margin:6px 0 0">The approver sees these three things. No ROMI is worked out for a direct entry.</p>
      </div>
      <div class="mlr-full"${m === 'direct' || m === 'recruit' ? ' style="display:none"' : ''}>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:10px">
        <div class="field" style="margin:0"><label>SBU total sales for the month (BDT)</label><input type="number" class="mlr-top" data-k="total_sales" min="0" step="1" value="${v('total_sales')}"></div>
        <div class="field" style="margin:0"><label>Gross profit %</label><input type="number" class="mlr-top" data-k="gp_pct" min="0" max="100" step="0.1" value="${v('gp_pct')}"></div>
        <div class="field" style="margin:0"><label>New customers (optional)</label><input type="number" class="mlr-top" data-k="new_customers" min="0" step="1" value="${v('new_customers')}"></div>
      </div>
      ${regMode ? '' : `<div class="callout warning" style="margin-top:10px">${icon('alert', 18)}<div><b>${esc(sbuLabel(it.sbu))} has no Demarcation Register yet.</b> Set it up first (Brand → Demarcation Register), then register your campaigns and offers. They come into this form by themselves.</div></div>`}
      <div class="field" style="margin-top:10px;${regMode ? '' : 'display:none'}"><label>How marketing's part of the sales is found</label>
        ${accl ? `<input type="radio" class="mlr-method" name="mlrm_${idx}" value="zones" checked style="display:none"><div class="small muted">Zone comparison: the zones come from your Demarcation Register. Zones with a campaign or offer are compared with zones without.</div>`
          : Object.keys(METHODS).map(k => `<label class="check-field" style="display:flex;margin:4px 0"><input type="radio" class="mlr-method" name="mlrm_${idx}" value="${k}"${m === k ? ' checked' : ''}><span>${esc(METHODS[k].label)}</span></label>`).join('')}
        ${accl ? `<div class="small mlr-zhead" style="margin-top:6px"></div><details class="mlr-zdet" style="margin-top:4px"><summary class="small" style="cursor:pointer">Zone sales: open to check</summary>${zoneBlock(it)}</details>` : zoneBlock(it)}
        <div class="mlr-mval" style="margin:6px 0 0 26px;max-width:340px${m && m !== 'traced' && m !== 'zones' ? '' : ';display:none'}"><label class="small mlr-mval-label">${esc(m && METHODS[m] ? METHODS[m].value : '')}</label>
          <input type="number" class="mlr-top" data-k="method_value" min="0" step="0.01" value="${v('method_value')}"></div>
      </div>
      <h4 style="margin:14px 0 0;${regMode ? '' : 'display:none'}">Campaigns, commissions and offers valid this month</h4>
      <p class="small muted" style="margin:2px 0 0;${regMode ? '' : 'display:none'}">${regMode ? 'These come from your Campaign Register and your Commission / Trade Offer / Offer register. They cannot be changed here: enter the expense of each one for the month (0 if none). Something missing? Register it there first.' : 'Your offline and digital work. Leave PR out: PR reports its own. Cost (spend + staff effort) is spread over the months it keeps working.'}</p>
      <div class="mlr-camps">${lines.map((l, i) => l.reg ? regRow(i, l) : campCard(i, l, accl)).join('')}</div>
      ${regMode && !lines.length ? '<p class="small muted">Nothing is valid this month. Marketing Led Revenue will be worked out from zone sales alone.</p>' : ''}
      ${run.length ? `<div class="small" style="margin-top:10px"><b>Still running from earlier months</b> (their monthly cost counts this month):
        <ul style="margin:4px 0 0 18px">${run.map(c => `<li>${esc(c.activity)} — ${esc(c.channel || '')}, started ${esc(monthLabel(c.started))}, ${fmtBDT(c.per_month)} BDT a month for ${c.months} months</li>`).join('')}</ul></div>` : ''}
      <div class="mlr-calc" style="margin-top:12px;background:var(--surface-2, #f1f5f9);border-radius:10px;padding:10px 12px"></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:10px">
        <div class="field" style="margin:0"><label>Detailed ROMI sheet link (optional — can be added later)</label><input type="url" class="mlr-top" data-k="romi_link" value="${v('romi_link')}" placeholder="https://docs.google.com/…"></div>
        <div class="field" style="margin:0"><label>Notes (optional)</label><textarea class="mlr-top" data-k="notes" rows="2" maxlength="1000">${esc(it.notes || '')}</textarea></div>
      </div>
      </div>
    </div>`;
  }
  function sbuSection(it, idx, gate) {
    if (gate === 'offline') return offlineSection(it, idx);
    const lines = it.lines && it.lines.length ? it.lines : [emptyLine()];
    return `<div class="card mlr-sbu" data-sbu="${esc(it.sbu)}" data-gate="${esc(gate)}" style="padding:14px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <h3 style="margin:0">${esc(sbuLabel(it.sbu))}</h3>
        <label class="check-field"><input type="checkbox" class="mlr-none"${it.no_revenue ? ' checked' : ''}><span>No marketing-led revenue this month</span></label>
      </div>
      <div class="table-wrap flat mt-12"><table class="data-table mlr-lines">
        <thead><tr><th>Activity</th><th>Channel</th><th class="num">Spend (BDT)</th><th class="num">Revenue it brought (BDT)</th><th>How traced</th><th>Evidence link</th><th></th></tr></thead>
        <tbody>${lines.map((l, i) => lineRow(idx, i, l)).join('')}</tbody>
      </table></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;flex-wrap:wrap;gap:8px">
        <button type="button" class="btn sm mlr-add">${icon('plus', 14)}<span>Add activity</span></button>
        <span class="muted small mlr-sum"></span>
      </div>
      <div class="field" style="margin-top:8px"><label>Notes (optional)</label><textarea class="mlr-top" data-k="notes" rows="2" maxlength="1000">${esc(it.notes || '')}</textarea></div>
    </div>`;
  }
  function readForm(box) { return $$('.mlr-sbu', box).map(readSection); }
  function readSection(sec) {
    {
      const off = sec.dataset.gate === 'offline';
      const it = { sbu: sec.dataset.sbu, lines: [] };
      if (!off) it.no_revenue = sec.querySelector('.mlr-none').checked;
      $$('.mlr-top', sec).forEach(el => { it[el.dataset.k] = el.value.trim(); });
      if (off) { const m = sec.querySelector('.mlr-method:checked'); it.method = m ? m.value : ''; if (it.method === 'traced' || it.method === 'zones') it.method_value = ''; }
      if (off && sec.querySelector('.mlr-direct-on') && sec.querySelector('.mlr-direct-on').checked) {   /* direct entry: revenue, evidence link and note only */
        const dv = k => (sec.querySelector('[data-k=' + k + ']') || { value: '' }).value.trim();
        it.method = 'direct'; it.method_value = dv('direct_revenue'); it.romi_link = dv('direct_evidence'); it.notes = dv('direct_note');
        it.total_sales = ''; it.gp_pct = ''; it.new_customers = ''; it.zones = []; it.season_idx = ''; it.lines = [];
        return it;
      }
      if (off && sec.querySelector('.mlr-recruit-on') && sec.querySelector('.mlr-recruit-on').checked) {   /* recruitment: customer sales file */
        const rv = k => (sec.querySelector('[data-k=' + k + ']') || { value: '' }).value.trim();
        it.method = 'recruit'; it.rc_price = rv('rc_price'); it.rc_data = (sec.querySelector('[data-k=rc_data]') || { value: '' }).value; it.rc_traced = rv('rc_traced');
        it.romi_link = rv('rc_evidence'); it.notes = rv('rc_note'); it.recruit = recruitCalc(it.rc_data, it.rc_price);
        it.method_value = ''; it.total_sales = it.recruit.s; it.gp_pct = ''; it.new_customers = ''; it.zones = []; it.season_idx = ''; it.lines = [];
        return it;
      }
      if (off) {
        it.zones = $$('.mlr-zone', sec).map(tr => { const z = {}; $$('.mlr-zin', tr).forEach(el => { z[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value.trim(); }); return z; })
          .filter(z => z.zone !== '' || z.base !== '' || z.actual !== '');
        if (it.method !== 'zones') { it.zones = []; it.season_idx = ''; }
      }
      $$('[data-line]', sec).forEach(tr => {
        const l = {};
        $$('.mlr-in', tr).forEach(el => { l[el.dataset.k] = el.value.trim(); });
        if (off && !l.months) l.months = String(chMonths(l.channel));
        if (['activity', 'channel', 'spend', 'effort', 'revenue', 'evidence'].some(k => (l[k] || '') !== '')) it.lines.push(l);
      });
      if (off && it.method === 'zones') {   /* a zone named by any campaign (new, or still working from an earlier month) counts as having activity */
        const named = namedZones(it.lines, it.sbu);
        it.zones.forEach(z => { if (named.has(String(z.zone || '').toLowerCase())) z.active = true; });
      }
      return it;
    }
  }
  /* Zone sales by CSV: columns zone, sales_last_year_same_month, sales_this_month. The template lists the brand's zones. */
  function zoneCsvTemplate(sec, month) {
    const rows = $$('.mlr-zone', sec).map(tr => { const g = k => tr.querySelector('[data-k=' + k + ']').value.trim(); return [g('zone'), g('base'), g('actual')]; });
    const q = v => /[",\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v;
    const csv = [(window.MLR_REG ? MLR_REG.unit(sec.dataset.sbu).one : 'zone') + ',sales_last_year_same_month,sales_this_month'].concat(rows.map(r => r.map(q).join(','))).join('\n') + '\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'zone_sales_template_' + sec.dataset.sbu + '_' + month.slice(0, 7) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function zoneCsvLoad(sec, text) {
    const rows = window.MLR_REG.parseCsv(text);
    if (rows.length < 2) { toast('The file has no rows.', 'warning'); return; }
    const head = rows[0].map(h => h.trim().toLowerCase());
    const ci = head.findIndex(h => /zone|territory|name/.test(h)), bi = head.findIndex(h => /last|sply|base/.test(h)), ai = head.findIndex(h => /this|actual|current/.test(h) || (/sales/.test(h) && !/last|sply|base/.test(h)));
    if (ci < 0 || bi < 0 || ai < 0) { toast('The first row must be: zone, sales_last_year_same_month, sales_this_month. Download the template.', 'warning'); return; }
    const val = v => { const n = String(v == null ? '' : v).replace(/[,\s]/g, ''); return n === '' || isNaN(+n) || +n < 0 ? null : n; };
    const map = {}; let bad = 0;
    rows.slice(1).forEach(r => { const z = (r[ci] || '').trim().toLowerCase(), b = val(r[bi]), a = val(r[ai]); if (!z) return; if (b === null || a === null) { bad++; return; } map[z] = [b, a]; });
    let hit = 0; const seen = {};
    $$('.mlr-zone', sec).forEach(tr => { const z = tr.querySelector('[data-k=zone]').value.trim().toLowerCase(); if (map[z]) { tr.querySelector('[data-k=base]').value = map[z][0]; tr.querySelector('[data-k=actual]').value = map[z][1]; hit++; seen[z] = 1; } });
    const unknown = Object.keys(map).filter(z => !seen[z]);
    const tot = $$('.mlr-zone [data-k=actual]', sec).reduce((a, el) => a + num(el.value), 0);
    if (tot > 0) { const t = sec.querySelector('[data-k=total_sales]'); if (!t.value) t.value = String(tot); }
    toast('Zone sales loaded for ' + hit + ' zone(s).' + (unknown.length ? ' Not in your Demarcation Register: ' + unknown.slice(0, 4).join(', ') + (unknown.length > 4 ? '…' : '') + '.' : '') + (bad ? ' ' + bad + ' row(s) skipped (a figure was missing or not a number).' : ''), unknown.length || bad ? 'warning' : 'success');
  }
  /* ---------- zone comparison ----------
     Zones the Brand Custodian defines once a year (any unit: division, district, one central zone). Zones with marketing activity
     (new or still working from earlier months) are compared with zones without: the untouched zones' growth is the "expected" growth. */
  function emptyZone() { return { zone: '', base: '', actual: '', active: false }; }
  function zoneCalc(it) {
    const zs = (it.zones || []).filter(z => (z.zone || '') !== '' || (z.base !== '' && z.base != null) || (z.actual !== '' && z.actual != null))
      .map(z => ({ zone: String(z.zone || '').trim(), base: num(z.base), actual: num(z.actual), active: z.active === true || z.active === 'true' }));
    const act = zs.filter(z => z.active), ctl = zs.filter(z => !z.active && z.base > 0);
    const cb = ctl.reduce((a, z) => a + z.base, 0), ca = ctl.reduce((a, z) => a + z.actual, 0);
    const sIdx = it.season_idx !== '' && it.season_idx != null && num(it.season_idx) > 0 ? num(it.season_idx) : 1;
    let mode, growth, grade, measured;
    if (act.length && ctl.length && cb > 0) { mode = 'zones'; growth = ca / cb; grade = zs.length >= 4 ? 'B' : 'B-'; measured = act; }
    else { mode = 'baseline'; growth = sIdx; grade = 'C'; measured = zs; }
    const rows = measured.map(z => ({ zone: z.zone, base: z.base, actual: z.actual, active: z.active, expected: z.base * growth, lift: z.actual - z.base * growth }));
    const lift = rows.reduce((a, r) => a + r.lift, 0);
    return { zs, mode, growth, grade, rows, lift, est: Math.max(lift, 0), controls: ctl.length, actives: act.length,
      zoneSales: zs.reduce((a, z) => a + z.actual, 0), expected: rows.reduce((a, r) => a + r.expected, 0), measuredActual: rows.reduce((a, r) => a + r.actual, 0) };
  }
  function zoneRow(z, ro) {
    return `<tr class="mlr-zone">
      <td><input type="text" class="mlr-zin" data-k="zone" value="${esc(z.zone)}" placeholder="e.g. Chattogram" maxlength="80"${ro ? ' readonly' : ''}></td>
      <td><input type="number" class="mlr-zin num" data-k="base" value="${esc(z.base == null ? '' : z.base)}" min="0" step="1" placeholder="0"></td>
      <td><input type="number" class="mlr-zin num" data-k="actual" value="${esc(z.actual == null ? '' : z.actual)}" min="0" step="1" placeholder="0"></td>
      <td style="text-align:center"><input type="checkbox" class="mlr-zin" data-k="active"${z.active ? ' checked' : ''} aria-label="Marketing activity in this zone"></td>
      <td class="num small mlr-zlift">—</td>
      <td>${ro ? '' : `<button type="button" class="icon-btn mlr-zdel" title="Remove this zone" aria-label="Remove zone">${icon('trash', 15)}</button>`}</td>
    </tr>`;
  }
  function zoneBlock(it) {
    const ac = splyOn(it.sbu), ro = regOn(it.sbu);
    const zs = it.zones && it.zones.length ? it.zones : (ro ? [] : [emptyZone()]);
    const intro = ro ? `Zones are the lowest level of your Demarcation Register. A zone counts as having activity when a campaign or offer valid this month (or still working) is registered for it: it is ticked for you. The MMS compares zones with activity against zones without.` + (ac ? ' Type or upload (CSV) each zone\'s sales this month and its sales in the same month last year (SPLY).' : ' Enter the sales of each zone and its baseline (the same month last year, or the average of the last 6 months).') : ac ? `ACCL zones are the sales areas, with the two trade-offer territory groups kept apart. The baseline is the <b>same month last year (SPLY)</b>. A zone counts as having activity when a campaign below is ticked for it (this month or still working from an earlier month): you do not tick it here. The MMS compares zones with activity against zones without; you do not estimate anything.
        <button type="button" class="btn sm mlr-zload" style="margin-left:6px">Load ACCL sales for ${esc(monthLabel(M.formMonth || reportMonth()))}</button>`
      : `List your zones (the same zones all year; together they must add up to the SBU's total sales). Tick <b>Activity here</b> for a zone with any campaign this month <i>or still working from an earlier month</i>. Leave it unticked for zones with none. The MMS compares the two groups; you do not estimate anything.`;
    return `<div class="mlr-zones" style="margin:8px 0 0 26px;${it.method === 'zones' ? '' : 'display:none'}">
      <p class="small muted" style="margin:0 0 6px">${intro}</p>
      ${ro ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px"><label class="btn sm" style="cursor:pointer">${icon('plus', 14)}<span>Upload zone sales (CSV)</span><input type="file" class="mlr-zcsv" accept=".csv,text/csv" style="display:none"></label><button type="button" class="btn sm mlr-zcsvt">${icon('download', 14)}<span>Download CSV template</span></button></div>` : ''}

      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Zone</th><th class="num">${ac ? 'Same month last year, SPLY (BDT)' : 'Average monthly sales, last 6 months (BDT)'}</th><th class="num">Sales this month (BDT)</th><th>${ac ? 'Activity (from campaigns)' : 'Activity here'}</th><th class="num">Lift (BDT)</th><th></th></tr></thead>
      <tbody>${zs.map(z => zoneRow(z, ro)).join('')}</tbody></table></div>
      <div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin-top:6px">
        ${ro ? '' : `<button type="button" class="btn sm mlr-zadd">${icon('plus', 14)}<span>Add zone</span></button>`}
        <div class="field" style="margin:0;max-width:260px"><label class="small">${ac ? 'Growth vs last year to assume if every zone has activity (1.00 = same as last year)' : 'Seasonality index (optional, only used if no zone is free of activity)'}</label>
          <input type="number" class="mlr-top" data-k="season_idx" min="0.5" max="2" step="0.01" value="${esc(it.season_idx == null ? '' : it.season_idx)}" placeholder="1.00"></div>
      </div>
      <div class="small mlr-zsum" style="margin-top:6px"></div></div>`;
  }
  /* the eight month names of the customer sales table, for the report month */
  /* Read an .xlsx file in the browser (no library): zip -> sheets -> rows of cells */
  async function xlsxRead(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf), td = new TextDecoder();
    let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not an Excel (.xlsx) file.');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      files[td.decode(u8.subarray(p + 46, p + 46 + nl))] = { method, csz, off }; p += 46 + nl + el + cl;
    }
    const get = async name => {
      const f = files[name]; if (!f) return null;
      const ds = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), raw = u8.subarray(ds, ds + f.csz);
      if (f.method === 0) return td.decode(raw);
      if (f.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open the Excel file. Save it as CSV instead.');
      const st = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return td.decode(await new Response(st).arrayBuffer());
    };
    const xml = t => new DOMParser().parseFromString(t, 'application/xml');
    const wb = xml(await get('xl/workbook.xml')), rels = xml(await get('xl/_rels/workbook.xml.rels')), target = {};
    [...rels.getElementsByTagName('Relationship')].forEach(r => { target[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const sst = [], sx = await get('xl/sharedStrings.xml');
    if (sx) [...xml(sx).getElementsByTagName('si')].forEach(si => sst.push([...si.getElementsByTagName('t')].map(t => t.textContent).join('')));
    const col = ref => { let c = 0; for (const ch of ref.replace(/[0-9]/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
    const out = [];
    for (const sh of [...wb.getElementsByTagName('sheet')]) {
      let t = target[sh.getAttribute('r:id')] || target[sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')];
      if (!t) continue; t = t.replace(/^\//, ''); if (!/^xl\//.test(t)) t = 'xl/' + t;
      const tx = await get(t); if (!tx) continue; const rows = [];
      [...xml(tx).getElementsByTagName('row')].forEach(r => {
        const row = [];
        [...r.getElementsByTagName('c')].forEach(c => {
          const v = c.getElementsByTagName('v')[0], ty = c.getAttribute('t'); let val = '';
          if (ty === 'inlineStr') val = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
          else if (v) val = ty === 's' ? (sst[+v.textContent] || '') : v.textContent;
          row[col(c.getAttribute('r') || 'A1')] = val;
        });
        rows.push(row);
      });
      out.push({ name: sh.getAttribute('name'), rows });
    }
    return out;
  }
  /* The database workbook (one sheet per month: Customer Code + Amount) -> the 9-column customer table */
  function workbookToTable(sheets, month) {
    const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], by = {};
    sheets.forEach(sh => {
      const m = String(sh.name).toLowerCase().match(/([a-z]{3})[a-z]*\.?[\s\-_']*(\d{2,4})/); if (!m || MON.indexOf(m[1]) < 0) return;
      let y = +m[2]; if (y < 100) y += 2000; by[y + '-' + MON.indexOf(m[1])] = sh;
    });
    const [y, mo] = String(month).split('-').map(Number), need = [];
    [y, y - 1].forEach(yr => [0, 1, 2, 3].forEach(k => { const d = new Date(yr, mo - 1 - k, 1); need.push({ key: d.getFullYear() + '-' + d.getMonth(), label: d.toLocaleString('en-GB', { month: 'long', year: 'numeric' }) }); }));
    const miss = need.filter(x => !by[x.key]).map(x => x.label);
    if (miss.length) return { error: 'The workbook has no sheet for: ' + miss.join(', ') + '. It needs one sheet for each of the 8 months, named like "November 26".' };
    const data = [], used = [];
    for (const x of need) {
      const rows = by[x.key].rows; let h = -1, cc = -1, ac = -1;
      for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
        const hd = (rows[i] || []).map(z => String(z == null ? '' : z).toLowerCase());
        const c = hd.findIndex(z => /customer\s*code|party\s*code|ship.?to/.test(z)); if (c < 0) continue;
        let a = hd.findIndex(z => /^amount|taka|value/.test(z)), isAmt = a >= 0; if (a < 0) a = hd.findIndex(z => /quantity/.test(z));
        if (a >= 0) { h = i; cc = c; ac = a; used.push(isAmt ? 'amount' : 'quantity'); }
      }
      if (h < 0) return { error: 'Sheet "' + by[x.key].name + '" has no "Customer Code" column and no "Amount" (or "Quantity") column.' };
      const mp = new Map();
      rows.slice(h + 1).forEach(r => { const k = String(r[cc] == null ? '' : r[cc]).trim(); if (!k) return; const val = parseFloat(String(r[ac] == null ? '' : r[ac]).replace(/,/g, '')); mp.set(k, (mp.get(k) || 0) + (isFinite(val) ? val : 0)); });
      data.push(mp);
    }
    const codes = new Set(); data.forEach(mp => mp.forEach((_, k) => codes.add(k)));
    const lines = []; codes.forEach(k => lines.push([k].concat(data.map(mp => Math.round((mp.get(k) || 0) * 100) / 100)).join(',')));
    const amt = used.every(z => z === 'amount');
    return { csv: lines.join('\n'), customers: codes.size, amount: amt, sheets: need.map(x => by[x.key].name) };
  }
  /* The sales the MMS already holds for this SBU and month (ACCL sales file). 0 when there is none. */
  function refSales(sbu, month) {
    try { return (window.MLR_REG.zoneRows(sbu, month) || []).reduce((a, z) => a + num(z.actual), 0); } catch (e) { return 0; }
  }
  /* '' when the table's total is in line with the MMS figure; otherwise a message */
  function rcSizeCheck(sbu, month, s) {
    const ref = refSales(sbu, month); if (!(ref > 0) || !(s > 0)) return '';
    const r = s / ref; if (r >= 0.75 && r <= 1.33) return '';
    return 'The customer table adds up to ' + fmtBDT(s) + ' BDT, but the MMS holds ' + fmtBDT(ref) + ' BDT of sales for this month (' + (Math.round(r * 100) / 100) + ' times). Check the price of one unit: type 1 when the table shows Amount in taka. Do not multiply taka again.';
  }
  function rcMonths(month) {
    const [y, m] = String(month).split('-').map(Number), out = [];
    [y, y - 1].forEach(yr => [0, 1, 2, 3].forEach(k => { out.push(new Date(yr, m - 1 - k, 1).toLocaleString('en-GB', { month: 'short', year: 'numeric' })); }));
    return out;
  }
  function rcTemplate(sbu, month) {
    const mm = rcMonths(month), head = ['customer_code'].concat(mm.map((x, i) => x + (i === 0 ? ' this month' : i === 4 ? ' same month last year' : '')));
    const csv = head.join(',') + '\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'customer_sales_template_' + sbu + '_' + String(month).slice(0, 7) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  /* Recruitment: customers who bought this month and nothing in the 3 months before. Text rows: code, m0, m1, m2, m3, ly0, ly1, ly2, ly3 (quantities) */
  function recruitCalc(text, price) {
    const P = num(price) > 0 ? num(price) : 1, cur = new Map(), ly = new Map();
    let rows = 0, short = 0;
    String(text || '').split(/\r?\n/).forEach(line => {
      const c = line.split(/[,\t;]/).map(x => x.trim().replace(/^"|"$/g, ''));
      if (c.length < 5) return;
      const n = k => { const x = parseFloat(String(c[k] == null ? '' : c[k]).replace(/,/g, '')); return isFinite(x) ? x : 0; };
      if (!c[0] || isNaN(parseFloat(String(c[1]).replace(/,/g, '')))) return;   /* header or blank row */
      rows++; if (c.length < 9) short++;
      const a = cur.get(c[0]) || [0, 0, 0, 0]; for (let i = 0; i < 4; i++) a[i] += n(1 + i); cur.set(c[0], a);
      if (c.length >= 9) { const b = ly.get(c[0]) || [0, 0, 0, 0]; for (let i = 0; i < 4; i++) b[i] += n(5 + i); ly.set(c[0], b); }
    });
    const agg = m => { let s0 = 0, r0 = 0, nr = 0, nc = 0; m.forEach(a => { if (a[0] > 0) { s0 += a[0]; nc++; if (a[1] <= 0 && a[2] <= 0 && a[3] <= 0) { r0 += a[0]; nr++; } } }); return { s: s0 * P, r: r0 * P, nr, nc }; };
    const c = agg(cur), l = agg(ly);
    const expected = l.s > 0 ? l.r * c.s / l.s : 0;
    return { rows, short, s: Math.round(c.s), r: Math.round(c.r), n_cust: c.nc, n_rec: c.nr, s_ly: Math.round(l.s), r_ly: Math.round(l.r), n_cust_ly: l.nc, n_rec_ly: l.nr, expected: Math.round(expected), proven: l.s > 0 ? Math.max(Math.round(c.r - expected), 0) : 0 };
  }
  function recruitHtml(rc, traced) {
    const t = num(traced), pc = x => rc.s > 0 ? ' (' + (Math.round(x / rc.s * 1000) / 10) + '% of sales)' : '';
    return `<div class="small"><b>A. Recruited sales (attributed):</b> ${fmtBDT(rc.r)} BDT${pc(rc.r)} — ${fmtBDT(rc.n_rec)} of ${fmtBDT(rc.n_cust)} customers had no purchase in the 3 months before.<br>
      <b>Same month last year:</b> ${fmtBDT(rc.r_ly)} BDT of ${fmtBDT(rc.s_ly)} sales → expected this year ${fmtBDT(rc.expected)} BDT.<br>
      <b>Of which proven</b> (above the usual pattern): ${fmtBDT(rc.proven)} BDT — shown inside A, never added again.<br>
      <b>B. Traced leads not in A:</b> ${fmtBDT(t)} BDT<br>
      <b>Marketing Led Revenue = A + B = ${fmtBDT(num(rc.r) + t)} BDT</b></div>`;
  }
  /* The Brand calculation (the database repeats it on submit) */
  function calcOffline(it) {
    const sales = num(it.total_sales), gp = num(it.gp_pct) / 100, mv = num(it.method_value), credit = num((M.settings || {}).credit_pct || 60);
    const traced = it.lines.reduce((a, l) => a + num(l.revenue), 0);
    const zc = it.method === 'zones' ? zoneCalc(it) : null;
    const est = it.method === 'direct' ? mv : it.method === 'recruit' ? num((it.recruit || {}).r) : zc ? zc.est : it.method === 'source' ? mv * credit / 100 : it.method === 'share' ? sales * mv / 100 : it.method === 'baseline' ? Math.max(sales - mv, 0) : 0;
    const revenue = it.method === 'recruit' ? est + num(it.rc_traced) : Math.max(est, traced);
    const costNew = it.lines.reduce((a, l) => a + (num(l.spend) + num(l.effort)) / Math.max(1, Math.round(num(l.months) || 1)), 0);
    const carried = it.method === 'direct' || it.method === 'recruit' ? 0 : num((calcRow(it.sbu) || {}).cost_carried);
    const cost = costNew + carried, profit = revenue * gp;
    const romi = cost > 0 ? (profit - cost) / cost * 100 : null;
    const bar = num((M.settings || {}).profit_bar_pct == null ? 20 : M.settings.profit_bar_pct);
    const verdict = cost === 0 ? 'No marketing cost' : romi >= bar ? 'Profitable' : profit >= cost ? 'Break-even' : revenue > 0 ? 'Sales up, profit down' : 'Value lost';
    return { sales, gp, credit, est, traced, revenue, costNew, carried, cost, profit, romi, verdict, zc };
  }
  const pctS = x => x == null || !isFinite(x) ? '—' : (Math.round(x * 10) / 10) + '%';
  function calcHtml(it, c) {
    const m = it.method;
    const zc = c.zc;
    const zoneLine = !zc ? '' : !zc.zs.length ? 'Add your zones and their sales.'
      : zc.mode === 'zones' ? `Zone comparison (reliability ${zc.grade}): zones with no activity grew <b>${pctS((zc.growth - 1) * 100)}</b>, so the ${zc.actives} active zone(s) were expected to sell ${fmtBDT(zc.expected)}; they sold ${fmtBDT(zc.measuredActual)}. Lift = <b>${fmtBDT(zc.lift)}</b>${zc.lift < 0 ? ' (negative: counted as 0)' : ''}`
      : `No zone free of activity to compare with, so ${splyOn(it.sbu) ? 'the same month last year' : 'the earlier 6-month run-rate'} × ${zc.growth.toFixed(2)} is used (reliability C): expected ${fmtBDT(zc.expected)}, sold ${fmtBDT(zc.measuredActual)}. Lift = <b>${fmtBDT(zc.lift)}</b>${zc.lift < 0 ? ' (negative: counted as 0)' : ''}`;
    const estLine = !m ? 'Choose how you know marketing\'s part of the sales.'
      : m === 'zones' ? zoneLine
      : m === 'source' ? `Estimate: ${fmtBDT(num(it.method_value))} × ${c.credit}% credit = <b>${fmtBDT(c.est)}</b>`
      : m === 'share' ? `Estimate: ${fmtBDT(c.sales)} × ${num(it.method_value)}% = <b>${fmtBDT(c.est)}</b>`
      : m === 'baseline' ? `Estimate: ${fmtBDT(c.sales)} − ${fmtBDT(num(it.method_value))} = <b>${fmtBDT(c.est)}</b>`
      : 'Estimate: not used (only traced revenue counts)';
    const tone = c.verdict === 'Profitable' ? 'success' : c.verdict === 'Break-even' || c.verdict === 'No marketing cost' ? 'neutral' : 'warning';
    return `<div class="small" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:4px 18px">
      <div>${estLine}</div><div>Revenue traced to campaigns: <b>${fmtBDT(c.traced)}</b></div>
      <div style="font-size:14px">Brand Marketing Led Revenue (the larger): <b>${fmtBDT(c.revenue)} BDT</b></div>
      <div>Share of total sales: <b>${c.sales > 0 ? pctS(c.revenue / c.sales * 100) : '—'}</b></div>
      <div>Cost this month: ${fmtBDT(c.costNew)} new${c.carried ? ' + ' + fmtBDT(c.carried) + ' still running' : ''} = <b>${fmtBDT(c.cost)}</b></div>
      <div>Gross profit from it: ${fmtBDT(c.revenue)} × ${pctS(c.gp * 100)} = <b>${fmtBDT(c.profit)}</b></div>
      <div style="font-size:14px">ROMI = (gross profit − cost) ÷ cost = <b>${pctS(c.romi)}</b> ${badge(c.verdict, tone)}</div>
    </div>`;
  }
  /* true when this month's expense takes a registered item over its budget */
  function isOver(l) {
    if (!l.reg || !window.MLR_REG) return false;
    const i = window.MLR_REG.budgetInfo(l.reg, M.formMonth);
    return !!(i && i.budget > 0 && i.spent + num(l.spend) + num(l.effort) > i.budget);
  }
  function campCalcText(l, gp) {
    const cost = num(l.spend) + num(l.effort), mo = Math.max(1, Math.round(num(l.months) || chMonths(l.channel))), rev = num(l.revenue);
    if (!cost && !rev) return '';
    const info = l.reg && window.MLR_REG ? window.MLR_REG.budgetInfo(l.reg, M.formMonth) : null;
    const bud = info && info.budget ? ' · with this month ' + fmtBDT(info.spent + cost) + ' of the ' + fmtBDT(info.budget) + ' budget (' + Math.round((info.spent + cost) / info.budget * 100) + '%)' + (info.spent + cost > info.budget ? ' — OVER BUDGET' : '') : '';
    return 'Cost ' + fmtBDT(cost) + (mo > 1 ? ' → ' + fmtBDT(cost / mo) + ' a month for ' + mo + ' months' : ' this month') +
      (rev > 0 && cost > 0 ? ' · campaign ROMI ' + pctS((rev * gp - cost) / cost * 100) + ' (traced revenue × GP% vs cost)' : '') + bud;
  }
  /* A brand without "zones" must not see the word: the form says territory, area or region, whatever its lowest demarcation level is */
  function swUnit(s, u) {
    if (!u || u.one === 'zone') return s;
    const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
    return String(s).replace(/zone\(s\)/g, u.one === 'territory' ? 'territory(ies)' : u.one + '(s)').replace(/Zones/g, cap(u.many)).replace(/zones/g, u.many).replace(/Zone/g, cap(u.one)).replace(/zone/g, u.one);
  }
  function relabel(box) {
    if (!window.MLR_REG || !MLR_REG.unit) return;
    $$('.mlr-sbu', box).forEach(sec => {
      const u = MLR_REG.unit(sec.dataset.sbu); if (u.one === 'zone') return;
      const w = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) { if (/zone/i.test(n.nodeValue)) n.nodeValue = swUnit(n.nodeValue, u); }
      $$('[title],[aria-label],[placeholder]', sec).forEach(el => ['title', 'aria-label', 'placeholder'].forEach(a => { const v = el.getAttribute(a); if (v && /zone/i.test(v)) el.setAttribute(a, swUnit(v, u)); }));
    });
  }
  function updateSums(box) {
    let tr = 0, ts = 0;
    $$('.mlr-sbu', box).forEach(sec => {
      const dOn = sec.querySelector('.mlr-direct-on'), rOn = sec.querySelector('.mlr-recruit-on');
      if (dOn && rOn) {
        sec.querySelector('.mlr-direct').style.display = dOn.checked ? '' : 'none';
        sec.querySelector('.mlr-recruit').style.display = rOn.checked ? '' : 'none';
        sec.querySelector('.mlr-full').style.display = dOn.checked || rOn.checked ? 'none' : '';
        if (dOn.checked) { tr += num(sec.querySelector('[data-k=direct_revenue]').value); return; }
        if (rOn.checked) {
          const ri = readSection(sec); sec.querySelector('.mlr-rcprev').innerHTML = ri.recruit.rows ? '<b>' + fmtBDT(ri.recruit.rows) + ' customer rows read.</b>' + (ri.recruit.short ? ' <span style="color:#b45309">' + ri.recruit.short + ' rows have fewer than 9 columns, so last year\'s figures are incomplete for them.</span>' : '') + '<br>' + (ri.recruit.s > 0 && num(ri.rc_traced) > ri.recruit.s * 0.10 ? '<div style="color:#b45309;font-weight:600;margin:4px 0">Warning: the traced leads you typed (' + fmtBDT(num(ri.rc_traced)) + ' BDT) are more than 10% of this month\'s sales (' + fmtBDT(ri.recruit.s) + ' BDT). Keep this figure only if the lead record in your evidence link proves it, and none of these customers are among the recruits.</div>' : '') + (rcSizeCheck(sec.dataset.sbu, M.formMonth || reportMonth(), ri.recruit.s) ? '<div style="color:#b91c1c;font-weight:600;margin:4px 0">' + rcSizeCheck(sec.dataset.sbu, M.formMonth || reportMonth(), ri.recruit.s) + '</div>' : '') + recruitHtml(ri.recruit, ri.rc_traced) : '<span class="muted">Nothing read yet. Choose the file or paste the rows.</span>';
          tr += num(ri.recruit.r) + num(ri.rc_traced); return;
        }
      }
      if (sec.dataset.gate === 'offline') {
        let it = readSection(sec);
        if (it.method === 'zones' && regOn(it.sbu)) {
          const named = namedZones(it.lines, it.sbu);
          let changed = false;
          $$('.mlr-zone', sec).forEach(trz => {
            const cb = trz.querySelector('[data-k=active]'), nm = trz.querySelector('[data-k=zone]').value.trim().toLowerCase();
            /* the register decides which zones have activity: nobody can tick or untick a zone by hand */
            const want = !!(nm && named.has(nm));
            if (cb.checked !== want || !cb.disabled) { cb.checked = want; cb.disabled = true; trz.dataset.auto = '1'; changed = true; }
          });
          if (changed) it = readSection(sec);
          const names = $$('.mlr-zone', sec).map(trz => trz.querySelector('[data-k=zone]').value.trim()).filter(Boolean);
          $$('.mlr-camp', sec).forEach(card => {
            const host = card.querySelector('.mlr-zchips'), hid = card.querySelector('[data-k=zones]');
            if (!host) return;
            const sel = splitZ(hid.value), sig = names.join('|') + '#' + sel.join('|');
            if (host.dataset.sig === sig) return;
            host.dataset.sig = sig;
            host.innerHTML = names.map(n => `<label class="check-field" style="display:inline-flex;margin:2px 12px 2px 0"><input type="checkbox" class="mlr-zchip" value="${esc(n)}"${sel.indexOf(n) !== -1 ? ' checked' : ''}><span class="small">${esc(n)}</span></label>`).join('') || '<span class="small muted">Add the zones above first.</span>';
          });
        }
        const c = calcOffline(it);
        sec.querySelector('.mlr-calc').innerHTML = calcHtml(it, c);
        const mv = sec.querySelector('.mlr-mval'), m = it.method;
        mv.style.display = m && m !== 'traced' && m !== 'zones' ? '' : 'none';
        const zb = sec.querySelector('.mlr-zones'); zb.style.display = m === 'zones' ? '' : 'none';
        if (m === 'zones' && c.zc) {
          const lifts = {}; c.zc.rows.forEach(r => { lifts[r.zone + '|' + r.base + '|' + r.actual] = r.lift; });
          $$('.mlr-zone', sec).forEach(tr => {
            const g = k => tr.querySelector('[data-k=' + k + ']').value.trim();
            const key = g('zone') + '|' + num(g('base')) + '|' + num(g('actual'));
            tr.querySelector('.mlr-zlift').textContent = key in lifts ? fmtBDT(lifts[key]) : '—';
          });
          const zsum = sec.querySelector('.mlr-zsum');
          const diff = c.zc.zoneSales - c.sales, tol = Math.max(c.sales * 0.01, 1);
          const zh = sec.querySelector('.mlr-zhead');
          zsum.innerHTML = `Zones add up to <b>${fmtBDT(c.zc.zoneSales)}</b> BDT vs SBU total sales ${fmtBDT(c.sales)} · ` + (Math.abs(diff) <= tol ? '<span style="color:#15803d">matches</span>' : '<span style="color:#b45309">does not match (difference ' + fmtBDT(diff) + ')</span>') +
            ` · reliability <b>${c.zc.grade}</b> (${c.zc.mode === 'zones' ? c.zc.actives + ' active vs ' + c.zc.controls + ' untouched zone(s)' : 'no untouched zone, run-rate method'})`;
          if (zh) zh.innerHTML = zsum.innerHTML;
        }
        mv.querySelector('.mlr-mval-label').textContent = m && METHODS[m] ? METHODS[m].value : '';
        $$('.mlr-camp', sec).forEach(card => {
          const l = {}; $$('.mlr-in', card).forEach(el => { l[el.dataset.k] = el.value.trim(); });
          card.querySelector('.mlr-camp-calc').textContent = campCalcText(l, c.gp);
          const ov = card.querySelector('.mlr-over'); if (ov) ov.style.display = isOver(l) ? '' : 'none';
          const mo = card.querySelector('[data-k=months]'); if (mo && !card.classList.contains('mlr-reg')) mo.placeholder = String(chMonths(l.channel));
        });
        tr += c.revenue; ts += c.cost;
        return;
      }
      let r = 0, s = 0;
      $$('tr[data-line]', sec).forEach(t => { r += num(t.querySelector('[data-k=revenue]').value); s += num(t.querySelector('[data-k=spend]').value); });
      tr += r; ts += s;
      sec.querySelector('.mlr-sum').textContent = 'Revenue ' + fmtBDT(r) + ' BDT · spend ' + fmtBDT(s) + ' BDT' + (s > 0 ? ' · ' + (r / s).toFixed(1) + '× return' : '');
    });
    const tot = box.querySelector('#mlrTotal');
    if (tot) tot.textContent = 'Total: revenue ' + fmtBDT(tr) + ' BDT · cost ' + fmtBDT(ts) + ' BDT';
    relabel(box);
  }
  function checkLocal(items, gate) {
    if (!items.length) return 'Choose at least one SBU.';
    for (const it of items) {
      const nm = sbuLabel(it.sbu);
      if (gate === 'offline' && it.method !== 'direct' && it.method !== 'recruit' && !regOn(it.sbu)) return nm + ': set up the Demarcation Register first (Brand → Demarcation Register).';
      let rev = 0;
      for (const l of it.lines) {
        if (!l.activity) return nm + ': every ' + (gate === 'offline' ? 'campaign' : 'activity') + ' needs a name.';
        const r = num(l.revenue); rev += r;
        if (gate === 'offline') {
          if (l.reg) {
            if (l.spend === '' || num(l.spend) < 0) return nm + ': enter the expense of “' + l.activity + '” for the month (0 if none).';
            if (isOver(l) && !(l.over_note || '').trim()) return nm + ': “' + l.activity + '” is over its budget. Write why in the note under it.';
            continue;
          }
          if (!l.channel) return nm + ': choose the channel for “' + l.activity + '”.';
          if (num(l.spend) + num(l.effort) <= 0) return nm + ': enter the amount spent, or the staff effort value, for “' + l.activity + '”.';
          const mo = num(l.months); if (mo < 1 || mo > 60) return nm + ': months “' + l.activity + '” keeps working must be 1 to 60.';
        }
        if (r > 0 && !l.how) return nm + ': say how the revenue of “' + l.activity + '” is traced.';
        if (r > 0 && !/^https?:\/\//i.test(l.evidence)) return nm + ': add an evidence link (starting http) for “' + l.activity + '”.';
        if (it.no_revenue && r > 0) return nm + ': you ticked “no marketing-led revenue” but an activity has revenue.';
      }
      if (gate !== 'offline') {
        if (!it.no_revenue && rev <= 0) return nm + ': add the activities that brought revenue, or tick “No marketing-led revenue this month”.';
        continue;
      }
      if (it.method === 'recruit') {
        const rc = it.recruit || {};
        if (!rc.rows) return nm + ': paste or load the customer sales rows.';
        if (!(rc.s > 0)) return nm + ': no customer bought this month in the rows given.';
        { const sz = rcSizeCheck(it.sbu, M.formMonth || reportMonth(), rc.s); if (sz) return nm + ': ' + sz; }
        if (it.rc_traced !== '' && (isNaN(+it.rc_traced) || num(it.rc_traced) < 0)) return nm + ': traced leads must be a number, 0 or more.';
        if (!/^https?:\/\//i.test(it.romi_link || '')) return nm + ': add the evidence file link (it must start with http).';
        if (!(it.notes || '').trim()) return nm + ': write a note to say which file and months were used.';
        continue;
      }
      if (it.method === 'direct') {
        if (it.method_value === '' || isNaN(+it.method_value) || num(it.method_value) < 0) return nm + ': enter the Marketing Led Revenue in BDT (0 or more).';
        if (!/^https?:\/\//i.test(it.romi_link || '')) return nm + ': add the evidence file link (it must start with http).';
        if (!(it.notes || '').trim()) return nm + ': write a note to explain how the revenue was found.';
        continue;
      }
      if (it.total_sales === '' || num(it.total_sales) < 0) return nm + ': enter the SBU’s total sales for the month.';
      if (it.gp_pct === '' || num(it.gp_pct) < 0 || num(it.gp_pct) > 100) return nm + ': enter gross profit % (0–100).';
      if (it.new_customers !== '' && it.new_customers != null && (num(it.new_customers) < 0 || num(it.new_customers) !== Math.round(num(it.new_customers)))) return nm + ': new customers must be a whole number, 0 or more.';
      if (!it.method) return nm + ': choose how you know marketing’s part of the sales.';
      if (it.method === 'zones') {
        const zc = zoneCalc(it), names = zc.zs.map(z => z.zone.toLowerCase());
        if (!zc.zs.length) return nm + ': add your zones and their sales.';
        if (zc.zs.some(z => !z.zone)) return nm + ': every zone needs a name.';
        if (new Set(names).size !== names.length) return nm + ': a zone name is used twice.';
        const ac = splyOn(it.sbu), baseTxt = ac ? 'sales of the same month last year (SPLY)' : 'average monthly sales of the last 6 months';
        if (zc.zs.every(z => z.base <= 0)) return nm + ': enter the ' + baseTxt + ' for your zones.';
        if (zc.zs.some(z => z.active && z.base <= 0)) return nm + ': a zone with activity needs its ' + (ac ? 'same-month-last-year sales' : '6-month average sales') + '.';
        if (ac || regOn(it.sbu)) {
          if (zc.zs.some(z => z.zone.indexOf(';') !== -1)) return nm + ': a zone name cannot contain a semicolon.';
          for (const l of it.lines) { const bad = splitZ(l.zones).find(x => names.indexOf(x.toLowerCase()) === -1); if (bad) return nm + ': “' + l.activity + '” is set to run in zone “' + bad + '”, which is not in your zone list.'; }
        }
        if (Math.abs(zc.zoneSales - num(it.total_sales)) > Math.max(num(it.total_sales) * 0.01, 1)) return nm + ': the zones add up to ' + fmtBDT(zc.zoneSales) + ' but the SBU total sales is ' + fmtBDT(num(it.total_sales)) + ' (must match within 1%).';
        if (it.season_idx !== '' && it.season_idx != null && (num(it.season_idx) < 0.5 || num(it.season_idx) > 2)) return nm + ': the seasonality index must be between 0.5 and 2.';
      } else if (it.method !== 'traced' && it.method_value === '') return nm + ': enter ' + METHODS[it.method].value.toLowerCase() + '.';
      if (it.method === 'source' && num(it.method_value) > num(it.total_sales)) return nm + ': sales from marketing customers cannot be more than total sales.';
      if (it.method === 'share' && num(it.method_value) > 100) return nm + ': the marketing share must be 0–100%.';
      if (rev > num(it.total_sales)) return nm + ': revenue traced to the campaigns cannot be more than total sales.';
      if (it.romi_link && !/^https?:\/\//i.test(it.romi_link)) return nm + ': the ROMI sheet link must start with http.';
    }
    return '';
  }

  /* opts: { prev: sign-off item sent back for revision } */
  async function openForm(opts) {
    opts = opts || {};
    if (!on() || isGuest()) return;
    const gate = myGate();
    if (!gate) { toast('Only Brand and PR submit Marketing Led Revenue. Your figure is the sum of your SBUs.', 'warning'); return; }
    try { await loadBase(); } catch (e) { toast('Could not load Marketing Led Revenue: ' + errMsg(e), 'danger'); return; }
    let month = reportMonth(), items = [], prev = opts.prev || null;
    if (prev) {
      const r = await cloud.sb.from('mlr_reports').select('*').eq('batch_id', String(prev.cal_id).slice(4)).order('sbu');
      if (r.error || !(r.data || []).length) { toast('Could not open the report that was sent back.', 'danger'); return; }
      month = r.data[0].month;
      items = r.data.map(x => ({ sbu: x.sbu, no_revenue: x.no_revenue, total_sales: x.total_sales, gp_pct: x.gp_pct, notes: x.notes || '',
        method: x.method || '', method_value: x.method_value, new_customers: x.new_customers, romi_link: x.romi_link || '', zones: x.zones || [], season_idx: x.season_idx,
        lines: (x.lines || []).map(l => Object.assign(emptyLine(), l)) }));
    } else {
      try { await loadMonth(month); } catch (e) { toast('Could not load Marketing Led Revenue: ' + errMsg(e), 'danger'); return; }
      const open = openSbus();
      if (!open.length) {
        const rev = myRevisionItems();
        if (rev.length) { openForm({ prev: rev[0] }); return; }
        toast('Every SBU you cover is already sent for ' + monthLabel(month) + '.', 'success');
        return;
      }
      let draft = {};
      try { draft = JSON.parse(localStorage.getItem(draftKey(month)) || '{}'); } catch (e) { draft = {}; }
      const pick = gate === 'pr' ? (draft.picked || []) : open;
      items = open.filter(s => pick.indexOf(s) !== -1).map(s => (draft.items || []).find(x => x.sbu === s) || { sbu: s, lines: [] });
    }
    M.formMonth = month;
    if (gate === 'offline') { await loadCalc(month); try { await window.MLR_REG.load(true); } catch (e) { toast('Could not load the registers: ' + errMsg(e), 'danger'); return; } }
    if (gate === 'offline' && prev) {   /* a report sent back: show each line's register details (budget, earlier spend) again */
      items.forEach(it => { const fresh = regLines(it.sbu, month); (it.lines || []).forEach(l => { const f = l.reg ? fresh.find(x => x.reg === l.reg) : null; if (f) { l.note = f.note; l.budget = f.budget; l.spentBefore = f.spentBefore; } }); });
    }
    if (gate === 'offline' && !prev) {
      items.forEach(it => {   /* everything comes from the registers; the draft only keeps expenses already typed */
        if (!regOn(it.sbu)) return;
        const fresh = regLines(it.sbu, month), old = it.lines || [];
        it.lines = fresh.map(l => { const o = old.find(x => x.reg === l.reg); if (o && o.spend !== '' && o.spend != null) l.spend = o.spend; return l; });
        if (!(it.zones || []).length) it.zones = window.MLR_REG.zoneRows(it.sbu, month);
        if (it.method !== 'direct' && it.method !== 'recruit') it.method = 'zones';
        const tot = (it.zones || []).reduce((a, z) => a + num(z.actual), 0);
        if ((it.total_sales === '' || it.total_sales == null) && tot > 0) it.total_sales = tot;
      });
    }
    if (gate === 'offline' && !prev) {
      try {   /* the same zones every month: start from the last report's zone names */
        const old = await cloud.sb.from('mlr_reports').select('*').eq('gate', 'offline');
        items.forEach(it => {
          if ((it.zones || []).length) return;
          const last = ((old && old.data) || []).filter(r => r.sbu === it.sbu && r.month < month && (r.zones || []).length).sort((a, b) => b.month.localeCompare(a.month))[0];
          if (last) it.zones = last.zones.map(z => ({ zone: z.zone, base: '', actual: '', active: false }));
        });
      } catch (e) { /* no earlier report */ }
    }
    const ap = prev ? (cloud.roster.find(e => e.enroll === prev.signoff_enroll) || null) : approverOf(cloud.me.enroll);
    const done = prev ? [] : M.status.filter(x => x.gate === gate && x.covered_by_me && ['pending', 'approved', 'revision'].indexOf(x.status) !== -1);
    const openAll = prev ? items.map(i => i.sbu) : openSbus();
    const late = !prev && !inWindow() && !lateExempt(month);
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true" id="mlrModal" style="width:min(1100px,100%)">
      <div class="modal-head"><div>
        <h2>Marketing Led Revenue — ${esc(monthLabel(month))}</h2>
        <p>${esc(GATES[gate].label)} · ${prev ? 'Resubmit after revision' : lateExempt(month) ? 'first month — not marked late' : 'due by ' + esc(deadlineLabel(month))} · signed off by ${esc(ap ? ap.name : 'your supervisor')}</p>
      </div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body" style="overflow:auto;max-height:calc(92vh - 150px)">
        ${prev && prev.decision_note ? `<div class="callout warning mb-12">${icon('alert', 18)}<div><b>${esc(nameOfEnroll(prev.signoff_enroll))} asked:</b> ${esc(prev.decision_note)}</div></div>` : ''}
        ${late ? `<div class="callout warning mb-12">${icon('clock', 18)}<div>The window was the 1st–5th. You can still send it; it will be marked late.</div></div>` : ''}
        ${gate === 'offline' ? `<p class="muted small">For each SBU enter the month's <b>total sales</b>, <b>gross profit %</b> and, if you have it, <b>new customers</b>. Your registered campaigns, commissions, trade offers and offers that are valid this month are listed for you: you cannot change them here, only enter what each one cost this month. Digital campaigns belong here too; only PR is reported separately. The MMS works out the Brand Marketing Led Revenue and the ROMI as you type. Your supervisor approves it; only approved figures count in the KPI.</p>` :
        `<p class="muted small">List each marketing activity of ${esc(monthLabel(month))} with what it cost and the sales it brought, how you traced those sales and a link to the evidence. Only sales traced to PR work. Your supervisor approves it; only approved figures count in the KPI.</p>`}
        ${done.length ? `<p class="small">${icon('check', 14)} Already sent: ${done.map(x => esc(sbuLabel(x.sbu)) + ' (' + esc(x.submitter || '') + ', ' + esc((DECISIONS[x.status] || {}).label || x.status) + ')').join(' · ')}</p>` : ''}
        ${gate === 'pr' && !prev ? `<div class="field"><label>SBUs in this submission</label><div class="check-grid" id="mlrPick">${openAll.map(s => `<label class="check-field"><input type="checkbox" value="${esc(s)}"${items.some(i => i.sbu === s) ? ' checked' : ''}><span>${esc(sbuLabel(s))}</span></label>`).join('')}</div>
          <small class="hint">Tick each SBU you report now. Every SBU needs a PR report each month — tick “No marketing-led revenue” where there was none.</small></div>` : ''}
        <div id="mlrSbus">${items.map((it, i) => sbuSection(it, i, gate)).join('')}</div>
        ${gate === 'pr' && !prev && !items.length ? '<p class="muted" id="mlrNone">Tick the SBUs above to fill them in.</p>' : ''}
      </div>
      <div class="modal-foot" style="justify-content:space-between">
        <span class="small" id="mlrTotal"></span>
        <div style="display:flex;gap:8px"><button type="button" class="btn" data-action="close-modal">Later</button>
        <button type="button" class="btn primary" id="mlrSend">${prev ? 'Resubmit' : 'Submit'} to ${esc(ap ? ap.name : 'supervisor')}</button></div>
      </div></div></div>`;
    document.body.classList.add('modal-open');
    modalState = { fields: [], onCancel: null };
    const box = $('#mlrModal');
    const saveDraft = () => { if (prev) return; try { localStorage.setItem(draftKey(month), JSON.stringify({ picked: $$('#mlrPick input:checked', box).map(x => x.value), items: readForm(box) })); } catch (e) { /* ignore */ } };
    const wire = () => updateSums(box);
    box.addEventListener('input', () => { wire(); saveDraft(); });
    box.addEventListener('change', e => {
      if (e.target.classList && (e.target.classList.contains('mlr-direct-on') || e.target.classList.contains('mlr-recruit-on')) && e.target.checked) {
        const o = e.target.closest('.mlr-sbu').querySelector(e.target.classList.contains('mlr-direct-on') ? '.mlr-recruit-on' : '.mlr-direct-on'); if (o) o.checked = false; wire();
      }
      if (e.target.classList && e.target.classList.contains('mlr-rcfile') && e.target.files && e.target.files[0]) {
        const sec = e.target.closest('.mlr-sbu'), f = e.target.files[0], rd = new FileReader(), msg = sec.querySelector('.mlr-rcmsg'), say = (t, bad) => { if (msg) { msg.textContent = t; msg.style.color = bad ? '#b91c1c' : '#15803d'; } };
        if (/\.xlsx$/i.test(f.name)) {
          rd.onload = async () => {
            try {
              const r = workbookToTable(await xlsxRead(rd.result), M.formMonth || reportMonth());
              if (r.error) { say(r.error, true); return; }
              sec.querySelector('[data-k=rc_data]').value = r.csv;
              { const pr = sec.querySelector('[data-k=rc_price]'); if (r.amount) { pr.value = '1'; pr.readOnly = true; pr.style.background = '#f1f5f9'; } else { pr.readOnly = false; pr.style.background = ''; } }
              say('Workbook read: ' + r.customers + ' customers from the sheets ' + r.sheets.join(', ') + '. ' + (r.amount ? 'The Amount column (taka) was used, so the price of one unit is set to 1.' : 'The Quantity column was used: type the price of one unit in step 4.'));
              wire(); saveDraft();
            } catch (err) { say(String(err.message || err), true); }
          };
          rd.readAsArrayBuffer(f); e.target.value = ''; return;
        }
        rd.onload = () => { sec.querySelector('[data-k=rc_data]').value = rd.result; { const pr = sec.querySelector('[data-k=rc_price]'); pr.readOnly = false; pr.style.background = ''; } if (msg) msg.textContent = ''; wire(); saveDraft(); };
        rd.readAsText(f); e.target.value = ''; return;
      }
      if (e.target.classList && e.target.classList.contains('mlr-zcsv') && e.target.files && e.target.files[0]) {
        const sec = e.target.closest('.mlr-sbu'), rd = new FileReader();
        rd.onload = () => { zoneCsvLoad(sec, rd.result); wire(); saveDraft(); };
        rd.readAsText(e.target.files[0]); e.target.value = ''; return;
      }
      if (e.target.classList && e.target.classList.contains('mlr-zchip')) {
        const card = e.target.closest('.mlr-camp');
        card.querySelector('[data-k=zones]').value = $$('.mlr-zchip', card).filter(x => x.checked).map(x => x.value).join(';');
      }
      if (e.target.classList && e.target.classList.contains('mlr-cat')) {
        const card = e.target.closest('.mlr-camp'), c = e.target.value === '' ? null : window.ACCL_DATA.catalog[+e.target.value];
        const setv = (k, v) => { const el = card.querySelector('[data-k=' + k + ']'); if (el) el.value = v; };
        if (c) {
          if (!card.querySelector('[data-k=activity]').value.trim()) setv('activity', c.name);
          setv('kind', c.kind); setv('channel', c.channel); setv('months', String(c.months)); setv('ref', c.name);
          setv('zones', c.zones.join(';'));
          const host = card.querySelector('.mlr-zchips'); if (host) host.dataset.sig = '';
          if (c.note) toast(c.note, 'info');
        } else setv('ref', '');
      }
      if (e.target.closest('#mlrPick')) {
        const cur = readForm(box), picked = $$('#mlrPick input:checked', box).map(x => x.value);
        let draft = {}; try { draft = JSON.parse(localStorage.getItem(draftKey(month)) || '{}'); } catch (er) { /* ignore */ }
        const keep = picked.map(s => cur.find(x => x.sbu === s) || (draft.items || []).find(x => x.sbu === s) || { sbu: s, lines: [] });
        $('#mlrSbus', box).innerHTML = keep.map((it, i) => sbuSection(it, i, gate)).join('');
        const none = $('#mlrNone', box); if (none) none.remove();
      }
      wire(); saveDraft();
    });
    box.addEventListener('click', e => {
      if (e.target.closest('.mlr-rctemplate')) { rcTemplate(e.target.closest('.mlr-sbu').dataset.sbu, M.formMonth || reportMonth()); return; }
      const zt = e.target.closest('.mlr-zcsvt');
      if (zt) { zoneCsvTemplate(zt.closest('.mlr-sbu'), month); return; }
      const zload = e.target.closest('.mlr-zload');
      if (zload) {
        const sec = zload.closest('.mlr-sbu'), had = {};
        $$('.mlr-zone', sec).forEach(trz => { had[trz.querySelector('[data-k=zone]').value.trim().toLowerCase()] = trz.querySelector('[data-k=active]').checked; });
        const rows = acclZoneRows(month);
        sec.querySelector('.mlr-zones tbody').innerHTML = rows.map(z => zoneRow(Object.assign(z, { active: !!had[z.zone.toLowerCase()] }))).join('');
        const tot = rows.reduce((a, z) => a + num(z.actual), 0);
        if (tot > 0) sec.querySelector('[data-k=total_sales]').value = String(tot); else toast('No ACCL sales file is loaded for ' + monthLabel(month) + '. Type the zone sales from the ERP report.', 'warning');
        wire(); saveDraft(); return;
      }
      const zadd = e.target.closest('.mlr-zadd'), zdel = e.target.closest('.mlr-zdel');
      if (zadd) { const tb = zadd.closest('.mlr-zones').querySelector('tbody'); tb.insertAdjacentHTML('beforeend', zoneRow(emptyZone())); tb.lastElementChild.querySelector('input').focus(); wire(); saveDraft(); return; }
      if (zdel) { const tb = zdel.closest('tbody'); if (tb.children.length > 1) zdel.closest('tr').remove(); else $$('input', zdel.closest('tr')).forEach(x => { if (x.type === 'checkbox') x.checked = false; else x.value = ''; }); wire(); saveDraft(); return; }
      const add = e.target.closest('.mlr-add'), del = e.target.closest('.mlr-del');
      if (add && add.closest('.mlr-sbu').dataset.gate === 'offline') {
        const wrap = add.closest('.mlr-sbu').querySelector('.mlr-camps');
        wrap.insertAdjacentHTML('beforeend', campCard(wrap.children.length, emptyLine(), hasAccl(add.closest('.mlr-sbu').dataset.sbu)));
        wrap.lastElementChild.querySelector('input').focus();
        wire(); saveDraft();
      } else if (add) {
        const tb = add.closest('.mlr-sbu').querySelector('tbody');
        tb.insertAdjacentHTML('beforeend', lineRow(0, tb.children.length, emptyLine()));
        tb.lastElementChild.querySelector('input').focus();
      }
      if (del && del.closest('.mlr-camps')) {
        const wrap = del.closest('.mlr-camps');
        if (wrap.children.length > 1 || del.closest('.mlr-camp').classList.contains('mlr-reg')) del.closest('.mlr-camp').remove();
        else $$('input,select', del.closest('.mlr-camp')).forEach(x => { x.value = ''; });
        wire(); saveDraft();
      } else if (del) {
        const tb = del.closest('tbody');
        if (tb.children.length > 1) del.closest('tr').remove();
        else $$('input,select', del.closest('tr')).forEach(x => { x.value = ''; });
        wire(); saveDraft();
      }
    });
    wire();
    $('#mlrSend', box).addEventListener('click', async () => {
      const items2 = readForm(box);
      const bad = checkLocal(items2, gate);
      if (bad) { const it0 = items2.find(i => bad.indexOf(sbuLabel(i.sbu)) === 0) || items2[0]; toast(window.MLR_REG && it0 ? swUnit(bad, MLR_REG.unit(it0.sbu)) : bad, 'warning'); return; }
      const btn = $('#mlrSend', box);
      btn.disabled = true;
      const r = await cloud.sb.rpc('mlr_submit', { p_month: month, p_items: items2.map(i => { const o = Object.assign({}, i); delete o.rc_data; return o; }), p_prev: prev ? prev.id : null });
      btn.disabled = false;
      if (r.error) { toast(errMsg(r.error), 'danger'); return; }
      try { localStorage.removeItem(draftKey(month)); } catch (e) { /* ignore */ }
      closeModal();
      toast('Sent to ' + (ap ? ap.name : 'your supervisor') + ' for sign-off' + (r.data && r.data.late ? ' (marked late)' : '') + '.', 'success');
      try { await loadMonth(reportMonth()); } catch (e) { /* ignore */ }
      if (typeof ordersLoad === 'function') ordersLoad(false);
      syncCalendarDone();
      if (ui.view === 'mlr') renderView();
    });
  }

  /* The Brand calculation as saved, for the report view */
  function offlineView(x) {
    if (x.method === 'recruit') {
      const z = (x.zones || [])[0] || {};
      const rc = { r: num(x.est_revenue), s: num(x.total_sales), n_rec: z.n_rec, n_cust: z.n_cust, r_ly: z.r_ly, s_ly: z.s_ly, expected: z.expected, proven: z.proven };
      return `<p class="small muted">Recruitment: customers who bought this month and nothing in the 3 months before. Attributed (a count, not proof). No ROMI is worked out.</p>
        <div style="background:var(--surface-2, #f1f5f9);border-radius:10px;padding:10px 12px;margin:6px 0">${recruitHtml(rc, x.traced_revenue)}</div>
        <p class="small mt-8">Evidence file: ${x.romi_link ? linkify(x.romi_link) : '<span class="muted">none</span>'}</p>`;
    }
    if (x.method === 'direct') return `<p class="small muted">Direct entry: only the revenue, an evidence link and a note were given. No ROMI is worked out.</p>
      <p class="mt-8"><b>Marketing Led Revenue:</b> ${fmtBDT(x.revenue)} BDT</p>
      <p class="small mt-8">Evidence file: ${x.romi_link ? linkify(x.romi_link) : '<span class="muted">none</span>'}</p>`;
    const it = { sbu: x.sbu, total_sales: x.total_sales, gp_pct: x.gp_pct, method: x.method, method_value: x.method_value, lines: x.lines || [], zones: x.zones || [], season_idx: x.season_idx };
    const c = calcOffline(it);
    if (x.credit_pct != null) c.credit = +x.credit_pct;
    c.est = num(x.est_revenue); c.traced = num(x.traced_revenue); c.revenue = num(x.revenue); c.profit = c.revenue * c.gp;
    c.romi = c.cost > 0 ? (c.profit - c.cost) / c.cost * 100 : null;
    const run = (calcRow(x.sbu) || {}).running || [];
    return `<p class="small muted">Total sales ${fmtBDT(x.total_sales)} BDT · gross profit ${x.gp_pct == null ? '—' : esc(x.gp_pct) + '%'}${x.new_customers != null ? ' · ' + fmtBDT(x.new_customers) + ' new customers' : ''} · method: ${esc(x.method && METHODS[x.method] ? METHODS[x.method].label : '—')}</p>
      <div style="background:var(--surface-2, #f1f5f9);border-radius:10px;padding:10px 12px;margin:6px 0">${calcHtml(it, c)}</div>
      ${(x.lines || []).length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>Campaign</th><th>Type</th><th>Channel</th><th class="num">Spent</th><th class="num">Staff effort</th><th class="num">Months</th><th class="num">Cost this month</th><th class="num">Traced revenue</th><th class="num">ROMI</th><th>How traced</th><th>Evidence</th></tr></thead><tbody>
        ${x.lines.map(l => { const cost = num(l.spend) + num(l.effort), mo = Math.max(1, num(l.months) || 1); return `<tr><td>${esc(l.activity)}</td><td>${esc(l.kind || '')}</td><td>${esc(l.channel || '')}</td><td class="num">${fmtBDT(l.spend)}</td><td class="num">${fmtBDT(l.effort || 0)}</td><td class="num">${mo}</td><td class="num">${fmtBDT(cost / mo)}</td><td class="num">${fmtBDT(l.revenue)}</td><td class="num">${num(l.revenue) > 0 && cost > 0 ? pctS((num(l.revenue) * c.gp - cost) / cost * 100) : '—'}</td><td>${esc(l.how || '')}</td><td>${l.evidence ? linkify(l.evidence) : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : ''}
      ${run.length ? `<p class="small mt-8"><b>Still running from earlier months:</b> ${run.map(r => esc(r.activity) + ' (' + fmtBDT(r.per_month) + ' a month)').join(' · ')}</p>` : ''}
      <p class="small mt-8">Detailed ROMI sheet: ${x.romi_link ? linkify(x.romi_link) : '<span class="muted">not attached yet</span>'}</p>`;
  }

  /* ---------- one submission, for the sign-off person and the submitter ---------- */
  async function viewBatch(batchId, so) {
    const r = await cloud.sb.from('mlr_reports').select('*').eq('batch_id', batchId).order('sbu');
    if (r.error) { toast('Could not open the report: ' + errMsg(r.error), 'danger'); return; }
    const rows = r.data || [];
    if (!rows.length) { toast('You cannot see this report, or it no longer exists.', 'warning'); return; }
    if (!M.sbus.length) { try { await loadBase(); } catch (e) { /* labels only */ } }
    const f = rows[0];
    so = so || (orders.so || []).find(x => x.id === f.signoff_id) || null;
    if (f.gate === 'offline') { try { await loadCalc(f.month); } catch (e) { M.calc = []; } }
    M.formMonth = f.month;
    const mine = f.submitted_by === cloud.me.enroll && f.status !== 'rejected';
    const canDecide = so && so.signoff_enroll === cloud.me.enroll && so.decision === 'pending';
    const tot = rows.reduce((a, x) => a + +x.revenue, 0), sp = rows.reduce((a, x) => a + +x.spend, 0);
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true" style="width:min(1100px,100%)">
      <div class="modal-head"><div><h2>Marketing Led Revenue — ${esc(monthLabel(f.month))}</h2>
        <p>${esc(GATES[f.gate].label)} · sent by ${esc(nameOfEnroll(f.submitted_by))} ${esc(fmtStamp(f.submitted_at))}${f.late ? ' · late' : ''}${f.round ? ' · resubmission ' + f.round : ''} · ${esc((DECISIONS[f.status] || {}).label || f.status)}</p></div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body" style="overflow:auto;max-height:calc(92vh - 150px)">
        <div class="stat-grid">${f.gate === 'offline' ? (() => {
          const cs = rows.map(x => { const c = calcOffline({ sbu: x.sbu, total_sales: x.total_sales, gp_pct: x.gp_pct, method: x.method, method_value: x.method_value, lines: x.lines || [], zones: x.zones || [], season_idx: x.season_idx }); return { cost: c.cost, profit: num(x.revenue) * c.gp }; });
          const cost = cs.reduce((a, c) => a + c.cost, 0), profit = cs.reduce((a, c) => a + c.profit, 0);
          return statCard('Brand revenue', fmtBDT(tot) + ' BDT', rows.length + ' SBU(s), calculated') + statCard('Cost this month', fmtBDT(cost) + ' BDT', 'campaign cost spread over the months it works')
            + statCard('ROMI', cost > 0 ? pctS((profit - cost) / cost * 100) : '—', 'gross profit vs this month\'s cost');
        })() : statCard('Revenue', fmtBDT(tot) + ' BDT', rows.length + ' SBU(s)') + statCard('Activity spend', fmtBDT(sp) + ' BDT', sp > 0 ? (tot / sp).toFixed(1) + '× revenue per taka' : '')}</div>
        ${f.decision_note ? `<p class="small mt-12"><b>Comment:</b> ${esc(f.decision_note)}</p>` : ''}
        ${rows.map(x => `<div class="card mt-12" style="padding:14px"><h3 style="margin:0 0 6px">${esc(sbuLabel(x.sbu))} — ${fmtBDT(x.revenue)} BDT</h3>
          ${x.gate === 'offline' ? offlineView(x) : `
          ${x.no_revenue ? '<p class="small">No marketing-led revenue this month.</p>' : ''}
          ${(x.lines || []).length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>Activity</th><th>Channel</th><th class="num">Spend</th><th class="num">Revenue</th><th>How traced</th><th>Evidence</th></tr></thead><tbody>
            ${x.lines.map(l => `<tr><td>${esc(l.activity)}</td><td>${esc(l.channel || '')}</td><td class="num">${fmtBDT(l.spend)}</td><td class="num">${fmtBDT(l.revenue)}</td><td>${esc(l.how || '')}</td><td>${l.evidence ? linkify(l.evidence) : ''}</td></tr>`).join('')}
          </tbody></table></div>` : ''}`}
          ${x.notes ? `<p class="small mt-8">Notes: ${esc(x.notes)}</p>` : ''}</div>`).join('')}
      </div>
      <div class="modal-foot">${canDecide ? `<button type="button" class="btn sm danger-hover" data-action="mlr-decide" data-decision="rejected" data-id="${esc(so.id)}">Reject</button>
        <button type="button" class="btn sm" data-action="mlr-decide" data-decision="revision" data-id="${esc(so.id)}">Revision</button>
        <button type="button" class="btn primary sm" data-action="mlr-decide" data-decision="approved" data-id="${esc(so.id)}">Approve</button>`
        : (mine && f.gate === 'offline' ? `<button type="button" class="btn sm" data-action="mlr-link" data-batch="${esc(f.batch_id)}">${f.romi_link ? 'Change' : 'Add'} ROMI sheet link</button>` : '') + '<button type="button" class="btn" data-action="close-modal">Close</button>'}</div>
    </div></div>`;
    document.body.classList.add('modal-open');
    modalState = { fields: [], onCancel: null };
  }

  /* ---------- the page ---------- */
  function monthOptions() {
    const out = [], t = dhakaToday();
    for (let i = 1; i <= 13; i++) { const d = new Date(t.y, t.m - i, 1); const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-01'; if (iso >= '2026-11-01') out.push(iso); }
    return out;
  }
  function renderPage() {
    if (!on()) return pageHead('Performance', 'Marketing Led Revenue', '', '') + emptyState('chart', 'Sign in to see Marketing Led Revenue', 'This page works with the shared database.');
    if (M.loadedFor !== (M.month || reportMonth())) {
      if (!M.busy) {
        M.busy = true;
        loadBase().then(() => loadMonth(M.month || reportMonth())).catch(e => { M.err = errMsg(e); })
          .finally(() => { M.busy = false; if (ui.view === 'mlr') renderView(); });
      }
      return pageHead('Performance', 'Marketing Led Revenue', '', '') + (M.err ? emptyState('alert', 'Could not load', M.err) : '<p class="muted">Loading…</p>');
    }
    const month = M.month, gate = myGate(), rm = reportMonth();
    const canSeeFigures = M.status.some(x => x.revenue != null);
    const head = pageHead('Performance', 'Marketing Led Revenue',
      'Each brand\'s marketing-led revenue = Brand (offline and digital together, by the Brand Custodians) + PR, reported per SBU by the 5th of the next month and signed off by the supervisor. Every employee\'s Marketing-Led Revenue KPI comes from these approved figures.',
      `<select id="mlrMonth" class="btn">${monthOptions().map(m => `<option value="${m}"${m === month ? ' selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}</select>
       ${gate && month === rm ? `<button type="button" class="btn primary" data-action="mlr-open">${icon('send', 15)}<span>Submit ${esc(GATES[gate].label)}</span></button>` : ''}
       <a class="btn" href="${ROMI_SHEET}" target="_blank" rel="noopener">${icon('external', 15)}<span>Detailed ROMI sheet</span></a>`);
    /* SBU × gate grid */
    const sbus = M.sbus.filter(s => M.status.some(x => x.sbu === s.sbu));
    const cell = (s, g) => {
      const x = M.status.find(r => r.sbu === s && r.gate === g);
      if (!x) return '<td class="muted small">n/a</td>';
      const fig = x.revenue != null ? `<div class="cell-sub">${fmtBDT(x.revenue)} BDT</div>` : '';
      const who = x.submitter ? `<div class="cell-sub">${esc(x.submitter)}${x.late ? ' · late' : ''}</div>` : '';
      const open = x.batch_id && x.revenue != null ? ` data-action="mlr-view" data-id="${esc(x.batch_id)}" style="cursor:pointer"` : '';
      return `<td${open}>${statusBadge(x.status)}${fig}${who}</td>`;
    };
    const sbuTotal = s => M.status.filter(x => x.sbu === s && x.status === 'approved' && x.revenue != null).reduce((a, x) => a + +x.revenue, 0);
    const all = M.status.filter(x => x.status !== 'missing').length, need = M.status.length, appr = M.status.filter(x => x.status === 'approved').length;
    const grand = M.status.filter(x => x.status === 'approved' && x.revenue != null).reduce((a, x) => a + +x.revenue, 0);
    const grid = `<div class="card mt-16"><div class="card-head"><div><h3>Who has reported — ${esc(monthLabel(month))}</h3>
        <p class="card-sub">${all} of ${need} reports sent, ${appr} approved. ${lateExempt(month) ? 'First month: reports are not marked late.' : 'Due ' + esc(deadlineLabel(month)) + '.'} ${canSeeFigures ? 'Click a report to see its activities and evidence.' : 'Figures are shown to the reporting team, approvers, Strategic Planning and management.'}</p></div></div>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>SBU</th><th>Brand (offline + digital)</th><th>PR</th>${canSeeFigures ? '<th class="num">Approved total</th>' : ''}</tr></thead>
      <tbody>${sbus.map(s => `<tr><td><b>${esc(s.label)}</b></td>${cell(s.sbu, 'offline')}${cell(s.sbu, 'pr')}${canSeeFigures ? `<td class="num">${fmtBDT(sbuTotal(s.sbu))}</td>` : ''}</tr>`).join('')}
      ${canSeeFigures ? `<tr><td><b>All SBUs</b></td><td colspan="2"></td><td class="num"><b>${fmtBDT(grand)}</b></td></tr>` : ''}</tbody></table></div></div>`;
    /* KPI */
    const mineK = M.kpi.find(k => k.enroll === cloud.me.enroll);
    const kpiRows = M.kpi.map(k => `<tr><td><div class="cell-title">${esc(k.name)}</div><div class="cell-sub">${esc(FN_KEYS[k.function_key] || k.function_key)}</div></td>
      <td class="small">${esc(k.basis)}<div class="cell-sub">${esc((k.sbus || []).map(sbuLabel).join(', ') || 'No SBU mapped')}</div></td>
      <td class="num">${fmtBDT(k.actual)}<div class="cell-sub">${fmtCr(k.actual)}</div></td><td class="num">${+k.waiting ? fmtBDT(k.waiting) : '—'}</td>
      <td class="num">${k.target_crore != null ? (+k.target_crore).toFixed(2) + ' Cr' : '—'}</td>
      <td class="num">${k.achievement != null ? badge(k.achievement + '%', k.achievement >= 80 ? 'success' : k.achievement >= 50 ? 'warning' : 'danger') : '—'}</td></tr>`).join('');
    const kpi = `<div class="card mt-16"><div class="card-head"><div><h3>Marketing-Led Revenue KPI — ${esc(monthLabel(month))}</h3>
        <p class="card-sub">Brand: the full total of their brands (Brand + PR). PR: only the PR revenue of their SBUs. Digital and every other function: the full total of the SBUs they are responsible for. Approved figures only; “waiting” is sent but not yet approved.</p></div></div>
      ${M.kpi.length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>Person</th><th>Counts</th><th class="num">Achieved (BDT)</th><th class="num">Waiting</th><th class="num">Target</th><th class="num">Achievement</th></tr></thead><tbody>${kpiRows}</tbody></table></div>`
        : emptyState('target', 'No KPI to show', 'You have no Marketing-Led Revenue KPI, or no SBU is mapped to you yet.')}</div>`;
    const stats = mineK ? `<div class="stat-grid mt-16">${statCard('My Marketing-Led Revenue', fmtBDT(mineK.actual) + ' BDT', mineK.basis)}${statCard('Target', mineK.target_crore != null ? (+mineK.target_crore).toFixed(2) + ' Cr' : '—', monthLabel(month))}${statCard('Achievement', mineK.achievement != null ? mineK.achievement + '%' : '—', +mineK.waiting ? fmtBDT(mineK.waiting) + ' BDT waiting for sign-off' : 'approved figures', mineK.achievement >= 80 ? 'success' : mineK.achievement >= 50 ? 'warning' : 'danger')}</div>` : '';
    /* Brand ROMI (cost spread over the months each campaign keeps working) */
    const calc = M.calcFor === month ? M.calc : [];
    const tone = v => v === 'Profitable' ? 'success' : v === 'Break-even' || v === 'No marketing cost' || v === 'No report yet' ? 'neutral' : 'warning';
    const methodShort = { zones: 'Zone comparison', source: 'Customer source', share: 'Share from SP', baseline: 'Without marketing', traced: 'Traced only', direct: 'Direct entry', recruit: 'Recruitment' };
    const romiCard = calc.length ? `<div class="card mt-16"><div class="card-head"><div><h3>Brand ROMI — ${esc(monthLabel(month))}</h3>
        <p class="card-sub">Worked out from the Brand Custodians' inputs: revenue = the larger of the method's estimate and the revenue traced to campaigns; cost = this month's share of every campaign still running (spend + staff effort ÷ months it keeps working); ROMI = (revenue × gross profit % − cost) ÷ cost. “Profitable” needs ${fmtBDT((M.settings || {}).profit_bar_pct == null ? 20 : M.settings.profit_bar_pct)}% or more.</p></div></div>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>SBU</th><th>Method</th><th class="num">Total sales</th><th class="num">Estimate</th><th class="num">Traced</th><th class="num">Brand revenue</th><th class="num">Cost this month</th><th class="num">Gross profit</th><th class="num">ROMI</th><th>Verdict</th><th>ROMI sheet</th></tr></thead><tbody>
      ${calc.map(c => `<tr${c.report_id ? '' : ' class="muted"'}><td><b>${esc(c.label)}</b><div class="cell-sub">${c.status ? esc((DECISIONS[c.status] || {}).label || c.status) + (c.submitter ? ' · ' + esc(c.submitter) : '') : 'not reported'}</div></td>
        <td class="small">${esc(methodShort[c.method] || '—')}${c.zone_grade ? ' (' + esc(c.zone_grade) + ')' : ''}</td><td class="num">${fmtBDT(c.total_sales)}</td><td class="num">${fmtBDT(c.est_revenue)}</td><td class="num">${fmtBDT(c.traced_revenue)}</td>
        <td class="num"><b>${fmtBDT(c.revenue)}</b></td><td class="num">${fmtBDT(c.cost_month)}${+c.cost_carried ? `<div class="cell-sub">${fmtBDT(c.cost_carried)} from earlier campaigns</div>` : ''}</td>
        <td class="num">${fmtBDT(c.profit)}</td><td class="num">${c.romi == null ? '—' : esc(c.romi) + '%'}</td><td>${badge(c.verdict, tone(c.verdict))}</td>
        <td>${c.romi_link ? `<a href="${esc(c.romi_link)}" target="_blank" rel="noopener">Open</a>` : '<span class="muted small">—</span>'}</td></tr>`).join('')}
      </tbody></table></div></div>` : '';
    /* admin: coverage + export key */
    const admin = myRole() === 'admin' ? `<div class="card mt-16"><div class="card-head"><div><h3>Set-up (System Admin)</h3>
        <p class="card-sub">Who covers which SBU decides who may submit and what each person's KPI adds up. It was loaded from the KPI sheet's SBU Mapping tab.</p></div>
        <div style="display:flex;gap:8px"><button type="button" class="btn sm" data-action="mlr-cover">${icon('edit', 14)}<span>Edit coverage</span></button>
        <button type="button" class="btn sm" data-action="mlr-settings">${icon('settings', 14)}<span>Calculation settings</span></button>
        <button type="button" class="btn sm" data-action="mlr-key">${icon('shield', 14)}<span>Key for the Google ROMI sheet</span></button></div></div></div>` : '';
    return head + stats + grid + romiCard + kpi + admin;
  }

  async function editCoverage() {
    const people = cloud.roster.filter(e => e.active !== false).sort((a, b) => (a.function_key || '').localeCompare(b.function_key || '') || a.name.localeCompare(b.name));
    openFormModal({
      title: 'Who covers which SBU', subtitle: 'Pick a person, then tick their SBUs. Brand Custodians report only the SBUs ticked here; PR reports every SBU. Everyone else, Digital included, gets the sum of their SBUs.',
      fields: [{ name: 'enroll', label: 'Person', type: 'select', full: true, required: true, options: [{ value: '', label: 'Choose…' }].concat(people.map(e => ({ value: e.enroll, label: e.name + ' — ' + (FN_KEYS[e.function_key] || '') }))) },
        { name: 'sbus', label: 'SBUs', type: 'checks', full: true, options: M.sbus.map(s => ({ name: s.sbu, label: s.label })) }],
      values: {}, submitLabel: 'Save coverage',
      onSubmit(v) {
        const want = Object.keys(v.sbus || {}).filter(k => v.sbus[k]);
        (async () => {
          const d = await cloud.sb.from('mlr_cover').delete().eq('enroll', v.enroll);
          if (d.error) { toast(errMsg(d.error), 'danger'); return; }
          if (want.length) { const ins = await cloud.sb.from('mlr_cover').insert(want.map(s => ({ enroll: v.enroll, sbu: s }))); if (ins.error) { toast(errMsg(ins.error), 'danger'); return; } }
          M.sbus = []; await loadBase(); await loadMonth(M.month || reportMonth());
          toast('Coverage saved for ' + nameOfEnroll(v.enroll) + '.', 'success'); renderView();
        })();
      }
    });
    const sel = $('#modalForm select[name=enroll]');
    if (sel) sel.addEventListener('change', () => {
      const have = M.cover.filter(c => c.enroll === sel.value).map(c => c.sbu);
      M.sbus.forEach(s => { const b = $('#modalForm input[name="sbus__' + s.sbu + '"]'); if (b) b.checked = have.indexOf(s.sbu) !== -1; });
    });
  }
  function editSettings() {
    const st = M.settings || { credit_pct: 60, profit_bar_pct: 20 };
    openFormModal({
      title: 'Calculation settings', subtitle: 'Used for the Brand report (Brand Custodians), the same as the Google ROMI system\'s Settings tab.',
      fields: [{ name: 'credit_pct', label: 'Credit for sales from marketing customers (%) — “customer source” method', type: 'number', required: true, full: true },
        { name: 'profit_bar_pct', label: 'ROMI needed to call a result “Profitable” (%)', type: 'number', required: true, full: true }],
      values: { credit_pct: st.credit_pct, profit_bar_pct: st.profit_bar_pct }, submitLabel: 'Save settings',
      onSubmit(v) {
        (async () => {
          const r = await cloud.sb.from('mlr_settings').update({ credit_pct: +v.credit_pct, profit_bar_pct: +v.profit_bar_pct, updated_by: cloud.me.enroll, updated_at: new Date().toISOString() }).eq('id', 1).select();
          if (r.error || !(r.data || []).length) { toast(r.error ? errMsg(r.error) : 'Settings were not saved.', 'danger'); return; }
          M.settings = r.data[0]; M.loadedFor = ''; toast('Settings saved. New submissions use them.', 'success'); renderView();
        })();
      }
    });
  }
  function attachLink(batch) {
    openFormModal({
      title: 'Detailed ROMI sheet link', subtitle: 'The Google sheet with this month\'s detailed ROMI working. You can add or change it after submitting.',
      fields: [{ name: 'link', label: 'Link (https://…)', type: 'url', full: true, required: true }], values: {}, submitLabel: 'Save link',
      onSubmit(v) {
        (async () => {
          const r = await cloud.sb.rpc('mlr_set_link', { p_batch: batch, p_link: v.link });
          if (r.error) { toast(errMsg(r.error), 'danger'); return; }
          toast('ROMI sheet link saved.', 'success'); M.loadedFor = ''; if (ui.view === 'mlr') renderView();
        })();
      }
    });
  }
  function exportKey() {
    confirmDialog({
      title: 'New key for the Google ROMI sheet',
      message: 'This makes a new key that lets the Google ROMI sheet read the reports, and stops any older key working. The key is shown once: copy it into the sheet’s Apps Script (Project Settings → Script Properties → MMS_KEY).',
      confirmLabel: 'Make a new key',
      async onConfirm() {
        const a = new Uint8Array(24); crypto.getRandomValues(a);
        const key = 'mlr_' + Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
        const r = await cloud.sb.rpc('mlr_set_export_key', { p_key: key });
        if (r.error) { toast(errMsg(r.error), 'danger'); return; }
        $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head"><div><h2>Copy this key now</h2><p>It is not shown again.</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
          <div class="modal-body"><input type="text" readonly value="${esc(key)}" style="width:100%;font-family:monospace" onclick="this.select()"></div>
          <div class="modal-foot"><button type="button" class="btn primary" data-action="close-modal">Done</button></div></div></div>`;
        document.body.classList.add('modal-open');
      }
    });
  }

  /* ---------- wiring into the app ---------- */
  M.loadBase = loadBase; M.errMsg = errMsg; M.approverOf = approverOf;
  VIEWS.mlr = { title: 'Marketing Led Revenue', render: renderPage };
  const home = NAV.find(g => g.section === 'Home');
  if (home && !home.items.some(i => i.view === 'mlr')) home.items.splice(Math.max(1, home.items.findIndex(i => i.view === 'people') + 1), 0, { view: 'mlr', label: 'Marketing Led Revenue', icon: 'trophy' });

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="mlr-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    if (a === 'mlr-open') openForm();
    else if (a === 'mlr-view') viewBatch(el.dataset.id);
    else if (a === 'mlr-cover') editCoverage();
    else if (a === 'mlr-key') exportKey();
    else if (a === 'mlr-settings') editSettings();
    else if (a === 'mlr-link') { closeModal(); attachLink(el.dataset.batch); }
    else if (a === 'mlr-decide') {
      const after = () => { M.loadedFor = ''; if (ui.view === 'mlr') renderView(); };
      if (el.dataset.decision === 'approved') signoffDecide([el.dataset.id], 'approved').then(() => { closeModal(); after(); });
      else { closeModal(); signoffDecideAsk([el.dataset.id], el.dataset.decision); setTimeout(after, 0); }
    }
  }, true);
  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'mlrMonth') { M.month = e.target.value; M.loadedFor = ''; renderView(); }
  });

  /* called by the app */
  window.mlrOnStatus = function (c, prev, next, ds, after) {
    if (next !== 'done') return true;                     /* nothing to send for other statuses */
    calSetStatus(c, ds, prev); save(); renderView();      /* it becomes done when the report is sent */
    openForm();
    if (after) setTimeout(after, 0);
    return true;
  };
  window.mlrResubmit = function (x) { openForm({ prev: x }); };
  window.mlrViewBatch = viewBatch;
  window.mlrSoExtra = function (x, mode) {
    if (mode !== 'so' || String(x.cal_id || '').indexOf('mlr:') !== 0) return '';
    return `<button type="button" class="btn sm" data-action="mlr-view" data-id="${esc(String(x.cal_id).slice(4))}">View report</button>`;
  };
  window.mlrStart = async function () {
    if (!on() || isGuest()) return;
    dropOldCalendarTask();
    try { await loadBase(); await loadMonth(reportMonth()); } catch (e) { return; }
    syncCalendarDone();
    if (!myGate() || M.shownPopup) return;
    if (typeof ordersLoad === 'function') { try { await ordersLoad(false); } catch (e) { /* ignore */ } }
    const rev = myRevisionItems();
    if (rev.length) { M.shownPopup = true; openForm({ prev: rev[0] }); return; }
    if (inWindow() && openSbus().length) { M.shownPopup = true; openForm(); }
  };
  if (typeof buildNav === 'function' && document.getElementById('nav') && document.getElementById('nav').children.length) buildNav();
})();
