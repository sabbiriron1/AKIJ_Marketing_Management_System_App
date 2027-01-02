/* =========================================================================
   Extended deadlines: the System Admin may move the last day of one month's
   KPIs or Marketing Led Revenue, for everyone. kpi.js, mlr.js, requests.js,
   MAYA and the alerts ask this file. Database: supabase/report_deadlines.sql.
   Before that file is run, or offline, nothing is extended and the normal
   rules apply. Months are 'YYYY-MM' or 'YYYY-MM-01'; days are 'YYYY-MM-DD'.
   ========================================================================= */
(function () {
  'use strict';
  const D = { rows: [], at: 0, who: '', missing: false, err: '', busy: false };
  let wait = null;
  const KINDS = { mlr: 'Marketing Led Revenue', kpi: 'KPIs' };
  const pad = n => String(n).padStart(2, '0');
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !!cloud.sb;
  const admin = () => on() && !isGuest() && cloud.me.role === 'admin';
  const ym = m => String(m || '').slice(0, 7);
  const today = () => new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);   /* Dhaka */
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const addMonth = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const dayLabel = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const monthLabel = m => new Date(ym(m) + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  /* never fails: without an answer the last known (or normal) deadlines stay */
  function load(force) {
    if (!on()) return Promise.resolve(D.rows);
    if (D.who !== cloud.me.enroll) { D.who = cloud.me.enroll; D.rows = []; D.at = 0; wait = null; }
    if (wait && !force) return wait;
    if (!force && Date.now() - D.at < 60000) return Promise.resolve(D.rows);
    const p = wait = Promise.resolve(cloud.sb.from('report_deadlines').select('*')).then(r => {
      if (r.error) throw r.error;
      D.rows = r.data || []; D.missing = false; D.err = '';
    }).catch(e => {
      D.missing = e.code === 'PGRST205' || e.code === '42P01' || /schema cache|does not exist/i.test(e.message || '');
      D.err = D.missing ? '' : (e.message || 'Could not load the deadlines.');
    }).then(() => { D.at = Date.now(); if (wait === p) wait = null; return D.rows; });
    return p;
  }
  const row = (kind, m) => D.rows.find(r => r.kind === kind && ym(r.month) === ym(m));
  const until = (kind, m) => { const r = row(kind, m); return r ? String(r.due).slice(0, 10) : ''; };
  const active = (kind, m) => until(kind, m) >= today();
  const months = kind => D.rows.filter(r => r.kind === kind && active(kind, r.month)).map(r => ym(r.month)).sort();
  const openDay = () => (window.KPIM && KPIM.cfg && KPIM.cfg.hasDay && KPIM.cfg.openDay) || 27;
  const normal = (kind, m) => kind === 'mlr' ? ym(m) + '-28' : addDays(addMonth(ym(m), 1) + '-' + pad(openDay()), -1);
  const due = (kind, m) => { const n = normal(kind, m), u = until(kind, m); return u > n ? u : n; };
  /* the calendar activity stays on its day (the 28th); done by the extended day still counts as on time */
  const calDue = ds => { const u = until('mlr', ds); return u > ds ? u : ds; };
  const notes = kind => months(kind).map(m => 'The deadline for ' + monthLabel(m) + ' is extended: you can send it until ' + dayLabel(until(kind, m)) + '.');

  /* ---------- the card on Email Center → Report request: everyone there sees it, the System Admin changes it ---------- */
  const redraw = () => { if (ui.view === 'requests' || ui.view === 'admin') renderView(); };
  function card() {
    if (!D.at && !D.busy) { D.busy = true; load().then(() => { D.busy = false; redraw(); }); }
    const cur = today().slice(0, 7), name = e => ((cloud.roster || []).find(x => x.enroll === e) || {}).name || 'System Admin';
    const box = h => `<div class="card" id="dueCard" style="padding:16px 18px;margin:0 0 14px"><h3 style="margin:0 0 4px">Deadlines</h3>${h}</div>`;
    if (!D.at) return box('<p class="muted" style="margin:0">Loading…</p>');
    if (D.missing) return admin() ? box('<p class="muted" style="margin:0">To extend a deadline, first run <code>supabase/report_deadlines.sql</code> in Supabase.</p>') : '';
    if (D.err) return box(`<p style="margin:0">${esc(D.err)} <button type="button" class="btn sm" data-due="retry">Try again</button></p>`);
    const list = [cur, addMonth(cur, -1)].concat(D.rows.map(r => ym(r.month))).filter((m, i, a) => a.indexOf(m) === i && m >= '2026-11').sort().reverse().slice(0, 6), rows = [];
    list.forEach(m => Object.keys(KINDS).forEach(k => {
      const first = k === 'kpi' ? (window.KPIM && KPIM.cfg && KPIM.cfg.firstMonth) || '2026-12' : '2026-11';
      if (m < first) return;
      const r = row(k, m), over = due(k, m) < today();
      rows.push(`<tr><td><b>${esc(monthLabel(m))}</b></td><td>${KINDS[k]}</td><td>${esc(dayLabel(due(k, m)))}${over ? ' <span class="muted">(passed)</span>' : ''}
        ${r ? `<div class="cell-sub">Extended from ${esc(dayLabel(normal(k, m)))} by ${esc(name(r.set_by))}${r.note ? ': ' + esc(r.note) : ''}</div>` : ''}</td>
        ${admin() ? `<td class="right nowrap"><button type="button" class="btn sm" data-due="edit" data-kind="${k}" data-month="${m}">${r ? 'Change' : 'Extend'}</button>${r ? ` <button type="button" class="btn sm" data-due="clear" data-kind="${k}" data-month="${m}">Back to normal</button>` : ''}</td>` : ''}</tr>`);
    }));
    return box(`<p class="muted" style="margin:0 0 10px">${admin() ? 'Extend a month for everyone. ' : 'The System Admin can extend a month for everyone. '}Until the new day the month stays open and nothing is marked late.</p>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Month</th><th>Report</th><th>Last day</th>${admin() ? '<th></th>' : ''}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
  }
  async function save(kind, m, day, note) {
    const r = await cloud.sb.rpc('report_deadline_set', { p_kind: kind, p_month: m + '-01', p_due: day || null, p_note: note || null });
    if (r.error) { toast(r.error.message || 'Could not save the deadline.', 'danger'); return false; }
    await load(true);
    /* pages that already read the old deadline read it again */
    if (window.KPIM && KPIM.cfg) Object.assign(KPIM, { init: null, initErr: '', data: null });
    if (window.MLR) MLR.loadedFor = '';
    if (window.REQS && REQS.deadlineChanged) REQS.deadlineChanged();
    toast(day ? KINDS[kind] + ' for ' + monthLabel(m) + ' can now be sent until ' + dayLabel(day) + '.' : KINDS[kind] + ' for ' + monthLabel(m) + ' is back to the normal deadline.', 'success');
    redraw();
    return true;
  }
  function edit(kind, m) {
    const r = row(kind, m), n = normal(kind, m), min = [addDays(n, 1), today()].sort()[1];
    openFormModal({
      title: 'Extend the deadline', subtitle: KINDS[kind] + ' · ' + monthLabel(m) + ' · normal last day ' + dayLabel(n), submitLabel: 'Save deadline',
      fields: [{ name: 'due', label: 'New last day', type: 'date', required: true, full: true, hint: 'From ' + dayLabel(min) + '. Applies to everyone.' },
        { name: 'note', label: 'Reason (optional)', type: 'text', full: true }],
      values: { due: r ? until(kind, m) : '', note: r ? r.note || '' : '' },
      onSubmit(v) {
        if (!v.due || v.due < min) { toast('Choose ' + dayLabel(min) + ' or a later day.', 'warning'); return false; }
        if (v.due > addDays(today(), 92)) { toast('Choose a day within the next three months.', 'warning'); return false; }
        save(kind, m, v.due, String(v.note || '').trim().slice(0, 300));
      }
    });
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-due]');
    if (!b) return;
    const a = b.dataset.due, k = b.dataset.kind, m = b.dataset.month;
    if (a === 'retry') { D.at = 0; redraw(); }
    else if (!admin()) return;
    else if (a === 'edit') edit(k, m);
    else if (a === 'clear') confirmDialog({ title: 'Back to the normal deadline?', message: KINDS[k] + ' for ' + monthLabel(m) + ' will again be due by ' + dayLabel(normal(k, m)) + '.' + (k === 'mlr' ? ' Reports sent after that day are marked late.' : ''), confirmLabel: 'Back to normal', onConfirm: () => save(k, m, '') });
  });

  window.MMSDUE = { load, until, active, months, due, normal, calDue, notes, dayLabel, monthLabel, card, _state: D };
})();
