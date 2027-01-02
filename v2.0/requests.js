/* =========================================================================
   Report request (Email Center) — loaded after kpi.js.
   The System Admin and Strategic Planning ("editors") send one request for a
   month to all of Marketing or chosen teams. The how-to guide is built in
   (and shipped as guides/AR-MMS-submit-guide.pdf for email):
     * Brand Custodians and PR: 1) Marketing Led Revenue for each brand, 2) KPIs.
     * Everyone else: KPIs only (their Marketing Led Revenue fills in from the
       Brand and PR reports for their brands).
   Each recipient sees it in the bell and on the dashboard; the sender tracks
   who is done. Done is read from data MMS already has (mlr_status, mlr_cover,
   kpi_approvals). Email goes out from the sender's own mail app, with the
   guide PDF attached by hand. Tables: supabase/submit_requests.sql.
   ========================================================================= */
(function () {
  'use strict';
  /* whoever is System Admin in Users & Roles */
  const contact = () => { const a = cloud.roster.find(e => e.role === 'admin' && e.active !== false) || {}; return { name: a.name || 'the System Admin', email: a.email || '' }; };
  const contactLine = () => { const c = contact(); return 'Problems? Contact ' + c.name + (c.email ? ', ' + c.email : ''); };
  const SQL_MSG = 'Run supabase/submit_requests.sql in Supabase first.';
  const GUIDE_PDF = 'guides/AR-MMS-submit-guide.pdf';   /* made from docs/guides/submit-guide.html */
  /* the how-to steps: the same words as the PDF guide */
  const GUIDE = {
    signin: 'Sign in to AR MMS: press “Continue with Google (company account)” and choose your @akijresource.com account, or type your company email and password. No password yet? Press “First time? Create your password”.',
    brand: 'Marketing Led Revenue (by the 28th): from the 27th the form opens by itself when you sign in. To open it later, open Marketing Led Revenue in the menu and press “Submit Brand (offline + digital)”. For each brand you cover, enter the month’s total sales and gross profit %. Open “Zone sales” and enter each zone’s average monthly sales and its sales this month; together the zones must match the total sales. Then enter the expense of each registered campaign or offer for the month (0 if none). No campaign details? Tick “Direct entry” and give the revenue, an evidence link and a note. Press “Submit to” your supervisor.',
    pr: 'Marketing Led Revenue (by the 28th): from the 27th the form opens by itself when you sign in. To open it later, open Marketing Led Revenue in the menu and press “Submit PR”. For each brand add a row (“Add brand”): choose the brand, type its Marketing Led Revenue (0 if none) and remarks if you wish. Then paste one evidence link at the bottom (required). Press “Submit to” your supervisor.',
    kpi: 'KPIs: open My KPIs → Submit KPIs. The Marketing-Led Revenue KPI is already filled in: do not type it. For each other KPI enter the achievement and add a row for each activity with an evidence link (dates are optional). The plan for the next 3 months is needed only where a month has no target. Press “Submit KPI report”.',
    after: 'Your supervisor signs it off. Marketing Led Revenue counts in the KPI once it is approved; if the CBDO is your supervisor it counts at once and shows “Waiting to approve”. If they ask for a change, the bell tells you: fix it and send it again.'
  };
  const fresh = () => ({
    adm: { rows: null, busy: false, err: '', missing: false, loaded: false, to: {}, data: {}, open: null, filter: 'all', email: null },
    draft: null, sending: false,
    data: {}, toRows: {}, mine: { loaded: false, missing: false, req: null, to: null }
  });
  const R = window.REQS = Object.assign(fresh(), {});

  /* ---------- helpers ---------- */
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !!cloud.sb;
  const editor = () => on() && !isGuest() && (cloud.me.role === 'admin' || cloud.me.function_key === 'sp');
  const missing = e => !!e && (e.code === 'PGRST205' || e.code === '42P01' || /schema cache|does not exist|Bucket not found/i.test(String(e.message || '')));
  const errText = (e, fallback) => missing(e) ? SQL_MSG : ((e && e.message) || fallback);
  const pad = n => String(n).padStart(2, '0');
  /* the month open for reporting, Dhaka time (as mlr.js reportMonth): this month from the 27th, otherwise last month */
  function openMonth() {
    const d = new Date(Date.now() + (6 * 60 + new Date().getTimezoneOffset()) * 60000);
    const p = new Date(d.getFullYear(), d.getMonth() - (d.getDate() >= 27 ? 0 : 1), 1);
    return p.getFullYear() + '-' + pad(p.getMonth() + 1);
  }
  const monthLabel = ym => { const s = String(ym || '').slice(0, 7); return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }); };
  const people = n => n + ' ' + (n === 1 ? 'person' : 'people');
  /* the deadline in words: the normal one, or the day the System Admin extended it to (deadlines.js) */
  const DUE = () => window.MMSDUE;
  const mlrBy = ym => ym && DUE() && DUE().until('mlr', ym) ? DUE().dayLabel(DUE().due('mlr', ym)) : 'the 28th';
  const kpiBy = ym => ym && DUE() && DUE().until('kpi', ym) ? ' by ' + DUE().dayLabel(DUE().due('kpi', ym)) : '';
  const guideFor = (t, ym) => t.replace('(by the 28th)', '(by ' + mlrBy(ym) + ')').replace(/^KPIs:/, 'KPIs' + (kpiBy(ym) ? ' (' + kpiBy(ym).trim() + ')' : '') + ':');
  function defaultMessage(label, ym) {
    return 'Dear colleague,\n\n'
      + 'Please submit your ' + label + ' reports in AR MMS.\n\n'
      + 'Brand Custodians and PR: first your Marketing Led Revenue for each brand you cover, by ' + mlrBy(ym) + ', then your KPIs' + kpiBy(ym) + '.\n'
      + 'Everyone else: your KPIs. Your Marketing Led Revenue fills in from the Brand and PR reports for your brands.\n\n'
      + 'Thank you.';
  }
  function teams() {
    const t = Object.keys(FN_KEYS).map(k => ({ key: k, label: FN_KEYS[k] }));
    if ((cloud.roster || []).some(e => e.function_key === 'cbdo')) t.push({ key: 'cbdo', label: 'CBDO' });
    return t;
  }
  /* active, non-guest people the audience covers */
  function pool(d) {
    const ros = (cloud.roster || []).filter(e => e.active !== false && !/^guest:/.test(String(e.enroll || '')));
    return d.aud === 'all' ? ros : ros.filter(e => d.teams.indexOf(e.function_key) !== -1);
  }
  function draft() {
    if (!R.draft) { const m = openMonth(); R.draft = { month: m, aud: 'all', teams: [], msg: defaultMessage(monthLabel(m), m), edited: false }; }
    return R.draft;
  }
  function refresh() { if (typeof ui !== 'undefined' && (ui.view === 'admin' || ui.view === 'requests')) renderView(); }

  /* ---------- sender: load ---------- */
  async function loadAdmin() {
    if (!editor()) return;
    if (R.adm.busy) { R.adm.again = true; return; }   /* asked again while loading: load once more after */
    const A = R.adm;
    A.busy = true; A.err = ''; A.again = false;
    try {
      const r = await cloud.sb.from('submit_requests').select('*').order('created_at', { ascending: false }).limit(12);
      if (r.error) throw r.error;
      const rows = (r.data || []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.id - a.id));
      const tos = await Promise.all(rows.map(q => cloud.sb.from('submit_request_to').select('*').eq('request_id', q.id).limit(1000)));
      const to = {};
      rows.forEach((q, i) => { if (tos[i].error) throw tos[i].error; to[q.id] = tos[i].data || []; });
      const data = {}, lists = rows.length ? await sbuLists() : null;
      for (const m of [...new Set(rows.map(q => mkey(q.month)))]) {
        const inMonth = rows.filter(q => mkey(q.month) === m);
        await monthData(m, () => kpiForSender(inMonth, to), data, lists);
      }
      Object.assign(A, { rows, to, data, missing: false });
    } catch (e) {
      A.missing = missing(e); A.err = A.missing ? '' : errText(e, 'Could not load the requests.');
    } finally {
      A.busy = false; A.loaded = true;
      if (A !== R.adm) return;                       /* reset meanwhile: this result is stale */
      if (A.again) { loadAdmin(); return; }
      refresh();
    }
  }

  /* ---------- sender: compose ---------- */
  function countText(d) { const n = pool(d).length; return n ? people(n) + ' will get this request.' : 'Nobody matches yet: choose at least one team.'; }
  function composeHtml() {
    const d = draft(), all = d.aud === 'all';
    return `<div class="card req-card" style="padding:16px 18px;margin:0 0 14px">
      <h3 style="margin:0 0 4px">Send a request to submit</h3>
      <p class="muted" style="margin:0 0 12px">Brand Custodians and PR are asked for their Marketing Led Revenue first, then their KPIs. Everyone else is asked for their KPIs only. Nothing is sent until you press a send button.</p>
      <div class="form-grid">
        <div class="field"><label for="reqMonth">Reports for</label><input type="month" id="reqMonth" class="input" value="${esc(d.month)}"></div>
        <div class="field"><label>How-to guide</label><small class="muted">Built in: each person sees the steps for their role. For email, download the <a href="${GUIDE_PDF}" download>guide PDF</a> and attach it.</small></div>
        <div class="field span-2"><label>Who gets it</label>
          <div style="display:flex;gap:16px;flex-wrap:wrap">
            <label><input type="radio" name="reqAud" value="all"${all ? ' checked' : ''}> All Marketing</label>
            <label><input type="radio" name="reqAud" value="teams"${all ? '' : ' checked'}> Chosen teams</label>
          </div>
          <div class="req-teams" style="display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:6px">
            ${teams().map(t => `<label class="muted"><input type="checkbox" class="req-team" value="${esc(t.key)}"${d.teams.indexOf(t.key) !== -1 ? ' checked' : ''}${all ? ' disabled' : ''}> ${esc(t.label)}</label>`).join('')}
          </div>
          <strong id="reqCount" style="margin-top:6px">${esc(countText(d))}</strong></div>
        <div class="field span-2"><label for="reqMsg">Message</label><textarea id="reqMsg" rows="11" maxlength="4000">${esc(d.msg)}</textarea></div>
      </div>
      <div class="toolbar" style="margin-top:12px;gap:8px">
        <button type="button" class="btn primary" data-action="req-send"${R.sending ? ' disabled' : ''}>📨 <span>${R.sending ? 'Sending…' : 'Send in MMS'}</span></button>
        <button type="button" class="btn" data-action="req-email-draft">✉️ <span>Send by email</span></button>
      </div></div>`;
  }
  /* KPI rows of every recipient: a sender-only function, since Strategic Planning cannot read every kpi_approvals row */
  async function kpiForSender(reqs, to) {
    const out = new Set();
    for (const q of reqs) {
      const r = await cloud.sb.rpc('submit_request_kpi_done', { p_request: q.id });
      if (!r.error) { (r.data || []).forEach(x => out.add(typeof x === 'string' ? x : x.enroll || x.submit_request_kpi_done)); continue; }
      /* function not created yet: what this person's own read rules show */
      const ens = (to[q.id] || []).map(x => x.enroll);
      for (let i = 0; i < ens.length; i += 200) {
        const k = await cloud.sb.from('kpi_approvals').select('enroll').eq('month', mdate(q.month)).in('enroll', ens.slice(i, i + 200));
        if (!k.error) (k.data || []).forEach(x => out.add(x.enroll));
      }
    }
    return [...out];
  }

  /* ---------- sender: tracking ---------- */
  const teamName = fn => fn === 'cbdo' ? 'CBDO' : (FN_KEYS[fn] || fn || '—');
  function senderRows(q) {
    const D = R.adm.data[mkey(q.month)];
    return (R.adm.to[q.id] || []).map(t => {
      const p = personOf(t.enroll) || { enroll: t.enroll, name: t.enroll };
      const s = statusIn(D, q, t.enroll, t) || { mlr: 'na', kpi: 'todo', mlrDone: 0, mlrAll: 0 };
      return { to: t, p, s, done: finished(s) };
    }).sort((a, b) => (a.done - b.done) || String(a.p.name || '').localeCompare(String(b.p.name || '')));
  }
  const yes = '<span style="color:var(--success,#15803d);font-weight:700">✓</span>';
  function listHtml() {
    const rows = R.adm.rows || [];
    if (!rows.length) return R.adm.loaded ? '<p class="muted">No requests sent yet.</p>' : '<p class="muted">Loading…</p>';
    return `<table class="data-table"><thead><tr><th scope="col">Reports for</th><th scope="col">Sent</th><th scope="col">Progress</th><th scope="col" class="right"></th></tr></thead><tbody>
      ${rows.map(q => { const sr = senderRows(q), d = sr.filter(x => x.done).length;
        return `<tr class="req-row"><td>${esc(monthLabel(q.month))}${q.closed_at ? ' <span class="muted">(closed)</span>' : ''}</td>
          <td>${esc(new Date(q.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}</td>
          <td>done ${d} of ${sr.length}</td>
          <td class="right"><button type="button" class="btn sm${R.adm.open === q.id ? ' primary' : ''}" data-action="req-open" data-id="${esc(q.id)}">${R.adm.open === q.id ? 'Shown below' : 'Show'}</button></td></tr>`; }).join('')}
      </tbody></table>`;
  }
  function detailHtml(q) {
    const all = senderRows(q), rows = R.adm.filter === 'open' ? all.filter(x => !x.done) : all;
    const left = all.filter(x => !x.done).length;
    const mlrCell = s => s.mlr === 'na' ? '—' : s.mlr === 'unknown' ? '<span title="Could not load">?</span>' : s.mlr === 'none' ? 'No brands' : (s.mlr === 'done' ? yes + ' ' : '') + s.mlrDone + ' of ' + s.mlrAll;
    return `<div class="card" style="padding:14px 18px;margin:12px 0">
      <h3 style="margin:0 0 8px">${esc(monthLabel(q.month))} — ${esc(people(all.length))}, ${all.length - left} done</h3>
      <div class="toolbar" style="gap:8px;flex-wrap:wrap;margin:0 0 10px">
        <label class="muted"><input type="checkbox" id="reqOnlyOpen"${R.adm.filter === 'open' ? ' checked' : ''}> Not finished only</label>
        <span style="flex:1"></span>
        ${q.closed_at ? '' : `<button type="button" class="btn sm" data-action="req-remind" data-id="${esc(q.id)}"${left ? '' : ' disabled'}>🔔 <span>Remind the rest</span></button>`}
        <button type="button" class="btn sm" data-action="req-email" data-id="${esc(q.id)}">✉️ <span>Send by email</span></button>
        ${q.closed_at ? '' : `<button type="button" class="btn sm" data-action="req-close" data-id="${esc(q.id)}">Close request</button>`}
      </div>
      ${R.adm.email === q.id ? emailCard(q, rows.map(x => x.to)) : ''}
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th scope="col">Name</th><th scope="col">Team</th><th scope="col">Opened</th><th scope="col">Marketing Led Revenue</th><th scope="col">KPIs</th></tr></thead><tbody>
        ${rows.map(x => `<tr data-enroll="${esc(x.to.enroll)}"><td>${esc(x.p.name || x.to.enroll)}${x.done ? '' : ' <small class="muted">Not finished</small>'}</td><td>${esc(teamName(x.p.function_key))}</td>
          <td>${x.to.seen_at ? yes : '—'}</td><td>${mlrCell(x.s)}</td><td>${x.s.kpi === 'done' ? yes : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Everyone has finished.</td></tr>'}
      </tbody></table></div></div>`;
  }
  function renderAdmin() {
    if (!editor()) return `<div class="callout">${icon('alert', 18)}<div>Only the System Admin and Strategic Planning send requests to submit.</div></div>`;
    if (!R.adm.loaded && !R.adm.busy) setTimeout(loadAdmin, 0);
    if (R.adm.missing) return `<div class="callout">${icon('alert', 18)}<div>${esc(SQL_MSG)}</div></div>`;
    const open = (R.adm.rows || []).find(q => q.id === R.adm.open);
    return (DUE() ? DUE().card() : '') + composeHtml()
      + (R.adm.email === 'draft' ? emailCard(null, null) : '')
      + (R.adm.err ? `<div class="callout">${icon('alert', 18)}<div>${esc(R.adm.err)}</div></div>` : '')
      + `<div class="card" style="padding:14px 18px"><h3 style="margin:0 0 8px">Sent requests</h3>${listHtml()}</div>`
      + (open ? detailHtml(open) : '');
  }

  /* ---------- sender: remind and close (each asks first) ---------- */
  function remind(id) {
    const q = (R.adm.rows || []).find(x => String(x.id) === String(id));
    if (!q) return;
    const left = senderRows(q).filter(x => !x.done);
    if (!left.length) { toast('Everyone has finished.', 'info'); return; }
    confirmDialog({
      title: 'Send a reminder to ' + people(left.length) + '?',
      message: 'Each of them gets the request in their bell again. Nothing goes to anyone who has finished.',
      confirmLabel: 'Send reminder',
      onConfirm: async () => {
        const at = new Date().toISOString(), ens = left.map(x => x.to.enroll);
        for (let i = 0; i < ens.length; i += 200) {
          const u = await cloud.sb.from('submit_request_to').update({ reminded_at: at }).eq('request_id', q.id).in('enroll', ens.slice(i, i + 200));
          if (u.error) { toast(errText(u.error, 'Could not send the reminder.'), 'danger'); return; }
        }
        toast('Reminder sent to ' + people(ens.length) + '.', 'success');
        R.adm.loaded = false; loadAdmin();
      }
    });
  }
  function closeReq(id) {
    const q = (R.adm.rows || []).find(x => String(x.id) === String(id));
    if (!q) return;
    confirmDialog({
      title: 'Close the ' + monthLabel(q.month) + ' request?',
      message: 'It leaves everyone\'s bell and dashboard. The tracking stays here.',
      confirmLabel: 'Close request', danger: true,
      onConfirm: async () => {
        const u = await cloud.sb.from('submit_requests').update({ closed_at: new Date().toISOString() }).eq('id', q.id);
        if (u.error) { toast(errText(u.error, 'Could not close the request.'), 'danger'); return; }
        toast('Request closed.', 'success');
        R.adm.loaded = false; loadAdmin();
      }
    });
  }

  /* ---------- send by email: the sender's own mail app, guide PDF attached by hand ---------- */
  const GMAIL_MAX = 8000, MAILTO_MAX = 1800;   /* Gmail takes long links; Outlook and mail apps stop near 2,000 characters */
  function emailText(req) {
    const url = location.origin + '/';
    const text = String(req.message || '').trim() + '\n\n'
      + 'Open AR MMS: ' + url + '\n\n'
      + 'How to submit\n'
      + '1. ' + GUIDE.signin + '\n'
      + '2. Brand Custodians — ' + guideFor(GUIDE.brand, mkey(req.month)) + '\n'
      + '   PR — ' + guideFor(GUIDE.pr, mkey(req.month)) + '\n'
      + '3. Everyone — ' + guideFor(GUIDE.kpi, mkey(req.month)) + '\n'
      + GUIDE.after + '\n\n'
      + 'The guideline PDF is attached.\n\n'
      + contactLine();
    const P = 'margin:0 0 12px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f2937';
    const LI = 'margin:0 0 8px';
    const html = '<div style="' + P + '">'
      + '<h2 style="margin:0 0 12px;font-size:18px;color:#1d4ed8">AR MMS: ' + esc(monthLabel(req.month)) + ' reports</h2>'
      + String(req.message || '').trim().split(/\n{2,}/).map(par => '<p style="' + P + '">' + esc(par).replace(/\n/g, '<br>') + '</p>').join('')
      + '<p style="' + P + '"><a href="' + esc(url) + '" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:9px 18px;border-radius:6px;font-weight:bold">Open AR MMS</a></p>'
      + '<h3 style="margin:16px 0 8px;font-size:15px">How to submit</h3>'
      + '<ol style="margin:0 0 12px;padding-left:22px">'
      + '<li style="' + LI + '">' + esc(GUIDE.signin) + '</li>'
      + '<li style="' + LI + '"><b>Brand Custodians:</b> ' + esc(guideFor(GUIDE.brand, mkey(req.month))) + '<br><b>PR:</b> ' + esc(guideFor(GUIDE.pr, mkey(req.month))) + '</li>'
      + '<li style="' + LI + '"><b>Everyone:</b> ' + esc(guideFor(GUIDE.kpi, mkey(req.month))) + '</li></ol>'
      + '<p style="' + P + '">' + esc(GUIDE.after) + '</p>'
      + '<p style="' + P + '">The guideline PDF is attached.</p>'
      + '<p style="' + P + ';color:#6b7280">Problems? Contact ' + esc(contact().name) + (contact().email ? ', <a href="mailto:' + esc(contact().email) + '">' + esc(contact().email) + '</a>' : '') + '</p></div>';
    return { text, html };
  }
  /* subject and T are given for a custom notice (notices.js) */
  function emailLinks(req, rows, subjectText, T) {
    const addrs = [], none = [];
    (rows || []).forEach(t => { const p = personOf(t.enroll); const a = p && String(p.email || '').trim(); if (a) { if (addrs.indexOf(a) === -1) addrs.push(a); } else none.push((p && p.name) || t.enroll); });
    const bcc = addrs.join(','), subject = subjectText || 'AR MMS: please submit your ' + monthLabel(req.month) + ' reports';
    T = T || emailText(req);
    const enc = encodeURIComponent;
    /* the links carry the addresses and subject; the formatted message is pasted in */
    let gmail = 'https://mail.google.com/mail/?view=cm&fs=1&bcc=' + enc(bcc) + '&su=' + enc(subject);
    let mailto = 'mailto:?bcc=' + enc(bcc) + '&subject=' + enc(subject);
    if (gmail.length > GMAIL_MAX) gmail = null;
    if (mailto.length > MAILTO_MAX) mailto = null;
    return { gmail, mailto, bcc, subject, body: T.text, text: T.text, html: T.html, tooLong: !gmail && !mailto, none };
  }
  function emailCard(q, rows) {
    const d = draft();
    const req = q || { month: d.month + '-01', message: d.msg };
    const L = emailLinks(req, rows || pool(d).map(e => ({ enroll: e.enroll })));
    R.adm.lastEmail = L;
    const n = L.bcc ? L.bcc.split(',').length : 0;
    const li = 'style="margin:0 0 8px"';
    return `<div class="callout req-email" style="display:block;margin:0 0 12px">
      <strong>Send by email from your own mail</strong>
      <p style="margin:4px 0">Bcc: ${esc(people(n))} · Subject: ${esc(L.subject)}</p>
      <ol style="margin:6px 0 6px 18px;padding:0">
        <li ${li}><a class="btn sm" href="${GUIDE_PDF}" download="AR-MMS-submit-guide.pdf">⬇ Download guideline PDF</a></li>
        <li ${li}><button type="button" class="btn sm" data-action="req-copy-msg">Copy formatted message</button> <span class="muted">The month, the Open AR MMS link, the steps and the contact, with headings and bold.</span></li>
        <li ${li}>${L.gmail ? `<a class="btn sm primary" target="_blank" rel="noopener" href="${esc(L.gmail)}">Open in Gmail</a> ` : ''}${L.mailto ? `<a class="btn sm" href="${esc(L.mailto)}">Open in Outlook / mail app</a> ` : ''}<button type="button" class="btn sm" data-action="req-copy-addr">Copy addresses</button>
          ${L.gmail && !L.mailto ? '<br><span class="muted">Too many addresses for the mail app link: copy the addresses into Bcc instead.</span>' : ''}${L.tooLong ? '<br><span class="muted">Too many addresses for a link: copy them into Bcc.</span>' : ''}</li>
        <li ${li}>In the new email, paste the message, attach the PDF and press send.</li>
      </ol>
      ${L.none.length ? `<p class="muted" style="margin:4px 0">No email on file: ${esc(L.none.join(', '))}. They still get it in MMS.</p>` : ''}
      <p class="muted" style="margin:4px 0">Nothing is sent from MMS: you send it from your own mail.</p></div>`;
  }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied.', 'success'); }
    catch (e) { toast('Could not copy. Select and copy it by hand.', 'warning'); }
  }
  /* rich copy: pasted into Gmail or Outlook it keeps its headings, bold and link */
  async function copyRich(L) {
    try {
      if (!window.ClipboardItem || !navigator.clipboard.write) throw new Error('no rich copy');
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([L.html || ''], { type: 'text/html' }), 'text/plain': new Blob([L.text || ''], { type: 'text/plain' }) })]);
      toast('Message copied. Paste it into the email.', 'success');
    } catch (e) { copy(L.text || '', 'Message'); }
  }

  /* ---------- sender: send in MMS ---------- */
  async function send() {
    if (R.sending || !editor()) return;
    const d = draft();
    const ppl = pool(d);
    if (!ppl.length) { toast('Choose at least one team.', 'warning'); return; }
    if (!/^\d{4}-\d{2}$/.test(d.month)) { toast('Choose the month first.', 'warning'); return; }
    const msg = String(d.msg || '').trim().slice(0, 4000);
    if (!msg) { toast('Write the message first.', 'warning'); return; }
    R.sending = true; refresh();
    let req = null;
    const undo = async () => {
      if (req) { try { await cloud.sb.from('submit_requests').delete().eq('id', req.id); } catch (e) { /* best effort */ } }
    };
    try {
      const ins = await cloud.sb.from('submit_requests').insert({ month: d.month + '-01', message: msg, audience: d.aud === 'all' ? { all: true } : { teams: d.teams.slice() } }).select('*');
      if (ins.error) throw ins.error;
      req = (ins.data || [])[0];
      if (!req) throw new Error('Could not create the request.');
      const rows = ppl.map(e => ({ request_id: req.id, enroll: e.enroll }));
      for (let i = 0; i < rows.length; i += 500) {
        const t = await cloud.sb.from('submit_request_to').insert(rows.slice(i, i + 500));
        if (t.error) throw t.error;
      }
      toast('Request sent to ' + people(rows.length) + '.', 'success');
      R.draft = null;
      R.adm.loaded = false;
    } catch (e) {
      await undo();
      toast(errText(e, 'Could not send the request.'), 'danger');
    } finally { R.sending = false; refresh(); }
  }

  /* ---------- done: read from what MMS already has ----------
     MLR is done for a brand or SKU when its mlr_status row is not missing or rejected. mlr_status lists what the month
     needs: PR owes every row of its gate, a Brand Custodian those of the brands (with their SKUs) and SKUs they cover. KPIs are done when any kpi_approvals row
     exists for the person and month. */
  const GATE = { brand: 'offline', pr: 'pr' };
  const mkey = m => String(m || '').slice(0, 7);
  const mdate = m => mkey(m) + '-01';
  /* the brand list and the Brand Custodian cover: read once per load, shared by every month */
  async function sbuLists() {
    const [s, c] = await Promise.all([cloud.sb.from('mlr_sbus').select('*'), cloud.sb.from('mlr_cover').select('*')]);
    const bad = r => !r || !!r.error;
    return { sbus: bad(s) ? [] : (s.data || []), cover: bad(c) ? [] : (c.data || []), sbusErr: bad(s), coverErr: bad(c) };
  }
  async function monthData(month, kpiOf, into, lists) {
    const [L, st, k] = await Promise.all([
      lists || sbuLists(),
      cloud.sb.rpc('mlr_status', { p_month: mdate(month) }),
      kpiOf(mdate(month))
    ]);
    (into || R.data)[mkey(month)] = {
      sbus: L.sbus, cover: L.cover, sbusErr: L.sbusErr, coverErr: L.coverErr,
      st: (st && !st.error && st.data) || [], stErr: !st || !!st.error, kpi: new Set(k || [])
    };
  }
  /* the signed-in person's own KPI rows for the month */
  async function myKpi(month) {
    const r = await cloud.sb.from('kpi_approvals').select('enroll').eq('enroll', cloud.me.enroll).eq('month', month).limit(1);
    return r.error ? [] : (r.data || []).map(x => x.enroll);
  }
  function personOf(enroll) { return enroll === cloud.me.enroll ? cloud.me : ((cloud.roster || []).find(e => e.enroll === enroll) || null); }
  /* public: the sender's figures when loaded, else the signed-in person's own */
  function status(req, enroll) {
    if (!req) return null;
    const k = mkey(req.month);
    return statusIn(R.adm.data[k] || R.data[k], req, enroll, R.toRows[req.id + '|' + enroll] || ((R.adm.to[req.id] || []).find(x => x.enroll === enroll)));
  }
  function statusIn(D, req, enroll, to) {
    if (!D || !req) return null;
    const p = personOf(enroll), gate = GATE[(p && p.function_key) || ''];
    let mlr = 'na', mlrDone = 0, mlrAll = 0;
    if (gate && (D.stErr || (gate === 'pr' ? D.sbusErr : D.coverErr))) {
      mlr = 'unknown';   /* a list failed to load: never shown as done or "No brands" */
    } else if (gate) {
      const mine = D.cover.filter(c => c.enroll === enroll).map(c => c.sbu), up = s => (D.sbus.find(x => x.sbu === s) || {}).parent;
      const list = D.st.filter(r => r.gate === gate && (gate === 'pr' || mine.indexOf(r.sbu) !== -1 || mine.indexOf(up(r.sbu)) !== -1)).map(r => r.sbu);
      mlrAll = list.length;
      mlrDone = list.filter(s => { const r = D.st.find(x => x.sbu === s && x.gate === gate); return !!r && r.status !== 'missing' && r.status !== 'rejected'; }).length;
      mlr = !mlrAll ? 'none' : mlrDone === mlrAll ? 'done' : 'todo';
    }
    return { mlr, mlrDone, mlrAll, kpi: D.kpi.has(enroll) ? 'done' : 'todo', seen: !!(to && to.seen_at && !(to.reminded_at && to.reminded_at > to.seen_at)) };
  }
  const finished = s => !!s && s.kpi === 'done' && (s.mlr === 'na' || s.mlr === 'done' || s.mlr === 'none');
  const mineStatus = q => statusIn(R.data[mkey(q.month)], q, cloud.me.enroll, R.toRows[q.id + '|' + cloud.me.enroll]);

  /* ---------- recipient: load, count, opened ---------- */
  async function load(notify) {
    if (!on() || isGuest()) return;
    const me = cloud.me.enroll, before = count(), shown = bannerHtml();
    try {
      const t = await cloud.sb.from('submit_request_to').select('*').eq('enroll', me).limit(200);
      if (t.error) throw t.error;
      const tos = t.data || [];
      tos.forEach(x => { R.toRows[x.request_id + '|' + me] = x; });
      let pick = null;
      if (tos.length) {
        const r = await cloud.sb.from('submit_requests').select('*').in('id', tos.map(x => x.request_id)).is('closed_at', null);
        if (r.error) throw r.error;
        const reqs = (r.data || []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.id - a.id));
        let lists = null;
        for (const q of reqs.slice(0, 3)) {
          lists = lists || await sbuLists();
          await monthData(q.month, myKpi, null, lists);
          if (!finished(mineStatus(q))) { pick = q; break; }
        }
        /* everything is sent already: the newest request still reaches them, until it is opened */
        if (!pick && reqs.length) {
          const x = R.toRows[reqs[0].id + '|' + me];
          if (fresh1(x) || R.keep === x.request_id) { pick = reqs[0]; R.keep = x.request_id; }
        }
      }
      R.mine = { loaded: true, missing: false, req: pick, to: pick ? R.toRows[pick.id + '|' + me] : null };
    } catch (e) {
      /* a failed refresh keeps what was already shown */
      if (missing(e) || !R.mine || !R.mine.req) R.mine = { loaded: true, missing: missing(e), req: null, to: null };
    }
    if (notify && R.mine.req && count() > before) {
      const m = (allSent() ? 'Report request for ' : 'Please submit your ') + monthLabel(R.mine.req.month) + (allSent() ? '' : ' reports');
      toast(m + ' — open the bell to see.', 'info'); desktopNotify(['📋 ' + m], 'req');
    }
    if (typeof ui !== 'undefined' && ui.view === 'dashboard' && bannerHtml() !== shown && !document.body.classList.contains('modal-open')) renderView();
  }
  const fresh1 = to => !!to && (!to.seen_at || (!!to.reminded_at && to.reminded_at > to.seen_at));
  const allSent = () => !!(R.mine && R.mine.req) && finished(mineStatus(R.mine.req));
  function count() {
    const m = R.mine;
    return m && m.req && fresh1(m.to) ? 1 : 0;
  }
  async function markSeen() {
    const m = R.mine;
    if (!m || !m.req || !m.to || !count()) return;
    const at = new Date().toISOString();
    const u = await cloud.sb.from('submit_request_to').update({ seen_at: at }).eq('request_id', m.req.id).eq('enroll', cloud.me.enroll);
    if (u.error) return;
    m.to.seen_at = at;
    if (typeof renderOrdersBell === 'function') renderOrdersBell();
  }

  /* ---------- recipient: what they see ---------- */
  const tick = on => on ? '<span class="req-tick" style="color:var(--success,#15803d);font-weight:700">✓</span> ' : '';
  function stepsHtml(q) {
    const s = mineStatus(q) || { mlr: 'na', kpi: 'todo' };
    const li = 'style="margin:0 0 8px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center"';
    const kpiBtn = '<a class="btn sm primary" href="#/kpi/report">Open My KPIs</a>';
    let h = '';
    if (s.mlr !== 'na') {
      h += s.mlr === 'unknown'
        ? `<li ${li}><span>① Marketing Led Revenue — Could not load your Marketing Led Revenue status. Try again later.</span><a class="btn sm" href="#/mlr">Open Marketing Led Revenue</a></li>`
        : s.mlr === 'none'
        ? `<li ${li}><span>① Marketing Led Revenue — No brands assigned to you yet — ask the admin.</span></li>`
        : `<li ${li}><span>${tick(s.mlr === 'done')}① Marketing Led Revenue — ${s.mlrDone} of ${s.mlrAll} brands</span>${s.mlr === 'done' ? '' : '<a class="btn sm" href="#/mlr">Open Marketing Led Revenue</a>'}</li>`;
      h += `<li ${li}><span>${tick(s.kpi === 'done')}② KPIs (after ①)</span>${kpiBtn}</li>`;
    } else {
      h += `<li ${li}><span>${tick(s.kpi === 'done')}② KPIs</span>${kpiBtn}</li>`;
      h += `<li ${li}><span class="muted">Your Marketing Led Revenue fills in from the Brand and PR reports for your brands.</span></li>`;
    }
    return `<ul style="list-style:none;padding:0;margin:8px 0">${h}</ul>`;
  }
  function guideHtml(ym) {
    const fn = cloud.me && cloud.me.function_key;
    const steps = [GUIDE.signin].concat(fn === 'brand' ? [GUIDE.brand] : fn === 'pr' ? [GUIDE.pr] : [], [GUIDE.kpi]);
    return `<details class="req-guide" style="margin:0 0 8px"><summary style="cursor:pointer;font-weight:600">How to submit</summary>
      <ol style="margin:6px 0 4px 18px;padding:0">${steps.map(t => `<li style="margin:0 0 6px">${esc(guideFor(t, ym))}</li>`).join('')}</ol>
      <p class="muted" style="margin:0">${esc(GUIDE.after)}</p></details>`;
  }
  function cardInner(q, withMessage) {
    return `<h3 style="margin:0 0 2px">📋 ${esc(monthLabel(q.month))} reports</h3>
      <p class="muted" style="margin:0">${finished(mineStatus(q)) ? 'You have sent everything for this month. Nothing more to do.' : 'Please submit these in AR MMS.'}</p>
      ${stepsHtml(q)}
      ${guideHtml(mkey(q.month))}
      ${withMessage && q.message ? `<details style="margin:0 0 8px"><summary>Message</summary><p style="white-space:pre-wrap;margin:6px 0 0">${esc(q.message)}</p></details>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center">
        <a class="btn sm" href="${GUIDE_PDF}" target="_blank" rel="noopener" data-req-guide="1">📄 Guide as PDF</a>
        <small class="muted">${esc(contactLine())}</small></div>`;
  }
  function bannerHtml() {
    const q = R.mine && R.mine.req;
    return q && !(allSent() && !count()) ? `<div class="card req-banner" style="padding:14px 18px;margin:0 0 16px;border-left:4px solid var(--primary,#1d4ed8)">${cardInner(q, false)}</div>` : '';
  }
  function hasTab() { return !!(R.mine && R.mine.req); }
  function tabHtml() {
    const q = R.mine && R.mine.req;
    if (!q) return { tools: '', body: '<p class="muted" style="padding:12px">No requests to submit right now.</p>' };
    setTimeout(markSeen, 0);
    return { tools: '', body: `<div class="req-banner" style="padding:12px">${cardInner(q, true)}</div>` };
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="req-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    const id = el.dataset.id ? (isNaN(+el.dataset.id) ? el.dataset.id : +el.dataset.id) : null;
    if (a === 'req-send') send();
    else if (a === 'req-open') { R.adm.open = R.adm.open === id ? null : id; R.adm.email = null; refresh(); }
    else if (a === 'req-remind') remind(id);
    else if (a === 'req-close') closeReq(id);
    else if (a === 'req-email') { R.adm.open = id; R.adm.email = R.adm.email === id ? null : id; refresh(); }
    else if (a === 'req-email-draft') { R.adm.email = R.adm.email === 'draft' ? null : 'draft'; refresh(); }
    else if (a === 'req-copy-addr') copy((R.adm.lastEmail || {}).bcc || '', 'Addresses');
    else if (a === 'req-copy-msg') copyRich(R.adm.lastEmail || {});
  });
  /* opening the guide counts as having seen the request (the link itself opens the file) */
  document.addEventListener('click', e => { if (e.target && e.target.closest && e.target.closest('[data-req-guide]')) markSeen(); });
  function onField(e) {
    const t = e.target;
    if (t && t.id === 'reqOnlyOpen' && e.type === 'change') { R.adm.filter = t.checked ? 'open' : 'all'; refresh(); return; }
    if (!t || !t.closest || !t.closest('.req-card')) return;
    const d = draft();
    if (t.id === 'reqMonth') {
      if (/^\d{4}-\d{2}$/.test(t.value)) { d.month = t.value; if (!d.edited) { d.msg = defaultMessage(monthLabel(d.month), d.month); const m = document.getElementById('reqMsg'); if (m) m.value = d.msg; } }
    } else if (t.id === 'reqMsg') { d.msg = t.value; d.edited = true; }
    else if (t.name === 'reqAud') { d.aud = t.value === 'teams' ? 'teams' : 'all'; document.querySelectorAll('.req-team').forEach(c => { c.disabled = d.aud === 'all'; }); }
    else if (t.classList.contains('req-team')) { d.teams = Array.prototype.filter.call(document.querySelectorAll('.req-team'), c => c.checked).map(c => c.value); }
    const c = document.getElementById('reqCount'); if (c) c.textContent = countText(d);
  }
  document.addEventListener('input', onField);
  document.addEventListener('change', onField);

  /* Strategic Planning sends too, but only System Admins open the Admin Panel: its own page as well */
  ICON_PATHS.mailbox = '<rect x="3" y="5" width="18" height="14" rx="2.500"/><path d="M3.500 7l7.300 5.600a2 2 0 0 0 2.400 0L20.500 7"/>';
  /* custom notices, the report request and what was sent: the tabs are drawn by notices.js */
  const center = () => window.NOTICE ? NOTICE.page(renderAdmin) : renderAdmin();
  VIEWS.requests = { title: 'Email Center', render: () => pageHead('Communication', 'Email Center', 'Send notices to everyone, whole functions or chosen people, in MMS and by email.') + center() };
  const home = NAV.find(g => (g.items || []).some(i => i.view === 'kpi' || i.view === 'tasks'));
  if (home && !home.items.some(i => i.view === 'requests')) {
    const at = home.items.findIndex(i => i.view === 'kpi');
    home.items.splice(at === -1 ? home.items.length : at + 1, 0, { view: 'requests', label: 'Email Center', icon: 'mailbox' });
  }

  Object.assign(R, {
    isEditor: editor,
    renderAdmin,
    load, count, tabHtml, bannerHtml, status, hasTab,
    emailLinks, center,
    links: (rows, subject, T) => (R.adm.lastEmail = emailLinks(null, rows, subject, T)),
    defaultMessage,
    /* a deadline moved: a message the sender has not edited gets the new day */
    deadlineChanged: () => { if (R.draft && !R.draft.edited) R.draft.msg = defaultMessage(monthLabel(R.draft.month), R.draft.month); },
    _mine: () => R.mine,
    _reset: () => { Object.assign(R, fresh()); }
  });
  window.reqLoad = load;
  window.reqCount = count;
  window.reqTabHtml = tabHtml;
})();
