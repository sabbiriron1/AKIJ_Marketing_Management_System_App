/* =========================================================================
   Email Center: custom notices — loaded after requests.js.
   One notice to everyone, whole functions or chosen people. Each person gets
   it in the bell and on the Control Tower; the sender sees who opened it.
   Who can send is the same as Assign task (System Admin, Strategic Planning
   and the CBDO: anyone; a supervisor: their own team). The database checks it.
   MMS always delivers inside the app; email goes out from the sender's own
   mail (requests.js). Tables and rules: supabase/notices.sql.
   ========================================================================= */
(function () {
  'use strict';
  const N = window.NOTICE = { mine: null, sent: null, missing: false, tab: '', d: null, open: null, mail: null, busy: false, sending: false };
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && !!cloud.sb;
  const reach = () => !on() ? '' : isAdmin() || assignsToAll() ? 'all' : mySubordinates().length ? 'team' : '';
  const canSend = () => !!reach();
  const rpc = (n, a) => cloud.sb.rpc(n, a).then(x => x, e => ({ error: e }));
  const gone = e => /could not find|schema cache|does not exist/i.test(String((e && e.message) || ''));
  const bad = r => { if (!r.error) return false; toast(gone(r.error) ? SQL : r.error.message || 'It did not work. Try again.', 'danger'); return true; };
  const SQL = 'Custom notices are not switched on yet: the System Admin runs supabase/notices.sql in Supabase first.';
  const ppl = n => n + ' ' + (n === 1 ? 'person' : 'people');
  const isNew = x => !x.seen_at || (x.reminded_at && x.reminded_at > x.seen_at);
  const unread = () => on() && N.mine ? N.mine.filter(isNew) : [];
  const count = () => unread().length;
  const text = t => `<div class="ntc-t">${linkify(t)}</div>`;

  /* ---------- everyone: receive ---------- */
  async function load(notify) {
    if (!on()) return;
    const who = cloud.me.enroll, old = N.mine, shown = bannerHtml(), r = await rpc('notice_list');
    if (who !== cloud.me.enroll) return;
    if (r.error) { N.missing = gone(r.error); return; }
    N.missing = false; N.mine = (r.data || {}).mine || [];
    if (notify && old) {
      const l = unread().filter(x => { const b = old.find(y => y.id === x.id); return !b || (x.reminded_at && x.reminded_at !== b.reminded_at); });
      if (l.length) { const m = l.slice(0, 3).map(x => '📣 ' + x.title + ' · from ' + nameOfEnroll(x.by)); toast(m.join(' · ') + ' — open the bell to read.', 'info'); desktopNotify(m, 'note'); }
    }
    if (ui.view === 'dashboard' && bannerHtml() !== shown && !document.body.classList.contains('modal-open')) renderView();
  }
  async function seen(ids) {
    if (!ids.length) return;
    const r = await rpc('notice_seen', { p_ids: ids }); if (r.error) return;
    const at = new Date().toISOString(); N.mine.forEach(x => { if (ids.indexOf(x.id) !== -1) x.seen_at = at > (x.reminded_at || '') ? at : x.reminded_at; });
    renderOrdersBell();
  }
  const item = (x, btn) => `<div class="ntc-i${isNew(x) ? ' new' : ''}"><div class="ntc-h"><b>${esc(x.title)}</b>${isNew(x) ? badge('New', 'info') : ''}${btn || ''}</div>${text(x.body)}<small>From ${esc(nameOfEnroll(x.by))} · ${esc(fmtStamp(x.at))}</small></div>`;
  function bannerHtml() {
    const l = unread(); if (!l.length) return '';
    return `<div class="card ntc-b" role="status"><h3>${icon('mailbox', 17)} ${l.length > 1 ? l.length + ' new notices' : 'New notice'}</h3>${l.slice(0, 3).map(x => item(x, `<button type="button" class="btn sm" data-action="ntc-got" data-id="${x.id}">Got it</button>`)).join('')}${l.length > 3 ? '<button type="button" class="btn sm mt-12" data-action="open-orders" data-tab="note">Show all</button>' : ''}</div>`;
  }
  function tabHtml() {
    const l = N.mine || [], n = unread().map(x => x.id), body = l.length ? `<div class="ntc-l">${l.map(x => item(x)).join('')}</div>` : emptyState('mailbox', 'No notices', N.missing ? SQL : 'Notices for you, your function or everyone appear here.');
    if (n.length) setTimeout(() => seen(n), 0);
    return { tools: '', body };
  }

  /* ---------- sender: write ---------- */
  const draft = () => N.d || (N.d = { title: '', body: '', aud: 'all', fns: {}, people: {}, q: '' });
  const everyone = () => (reach() === 'all' ? cloud.roster.filter(e => e.active !== false && e.enroll !== cloud.me.enroll && !/^guest:/.test(e.enroll)) : mySubordinates()).slice().sort((a, b) => a.name.localeCompare(b.name));
  const chosen = d => everyone().filter(e => d.aud === 'all' || d.fns[e.function_key] || d.people[e.enroll]);
  const fnList = l => Object.keys(FN_KEYS).map(k => [k, FN_KEYS[k]]).concat([['cbdo', 'CBDO']]).map(x => x.concat(l.filter(e => e.function_key === x[0]).length)).filter(x => x[2]);
  function countText(d) {
    const l = chosen(d); if (!l.length) return 'Nobody chosen yet.';
    return ppl(l.length) + ' will get this notice' + (l.length < 6 ? ': ' + l.map(e => e.name).join(', ') : '') + '.';
  }
  function composeHtml() {
    const d = draft(), l = everyone(), all = reach() === 'all', some = d.aud !== 'all';
    return `<div class="card ntc-card"><h3>Send a custom notice</h3><p class="muted">Each person gets it at once in the bell and on their Control Tower. Nothing is added to their calendar or tasks.</p>
      <div class="field"><label for="ntcTitle">Title</label><input id="ntcTitle" class="input" maxlength="120" autocomplete="off" placeholder="Office closed on Friday" value="${esc(d.title)}"></div>
      <div class="field mt-12"><label for="ntcBody">Message</label><textarea id="ntcBody" rows="6" maxlength="3000" placeholder="Write the notice. Links can be opened from it.">${esc(d.body)}</textarea></div>
      <div class="field mt-12"><label>Who gets it</label><div class="ntc-seg" role="radiogroup" aria-label="Who gets it"><label><input type="radio" name="ntcAud" value="all"${some ? '' : ' checked'}> ${all ? 'All employees' : 'My whole team'} (${l.length})</label><label><input type="radio" name="ntcAud" value="some"${some ? ' checked' : ''}> ${all ? 'Chosen functions or people' : 'Chosen people'}</label></div></div>
      <div id="ntcSome"${some ? '' : ' hidden'}>${all ? `<div class="ntc-f">${fnList(l).map(x => `<label><input type="checkbox" class="ntc-fn" value="${esc(x[0])}"${d.fns[x[0]] ? ' checked' : ''}> ${esc(x[1])} (${x[2]})</label>`).join('')}</div>` : ''}
        <input id="ntcFind" class="input mt-12" autocomplete="off" placeholder="Search a person by name, title or function" aria-label="Search people" value="${esc(d.q)}">
        <div class="shc-pick ntc-p" id="ntcPick">${l.map(e => `<label data-s="${esc((e.name + ' ' + e.enroll + ' ' + (e.designation || '') + ' ' + (FN_KEYS[e.function_key] || '')).toLowerCase())}"><input type="checkbox" class="ntc-one" value="${esc(e.enroll)}"${d.people[e.enroll] ? ' checked' : ''}>${avatarHtml(e.enroll, e.name, 'sm')}<span><b>${esc(e.name)}</b><small>${esc([e.designation, FN_KEYS[e.function_key]].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div></div>
      <p class="ntc-c" id="ntcCount" aria-live="polite">${esc(countText(d))}</p>
      <div class="toolbar mt-12" style="gap:8px"><button type="button" class="btn primary" data-action="ntc-send"${N.sending ? ' disabled' : ''}>${icon('send', 15)}<span>Send notice</span></button><button type="button" class="btn" data-action="ntc-send" data-mail="1"${N.sending ? ' disabled' : ''}>${icon('mailbox', 15)}<span>Send notice and email</span></button></div>
      <small class="muted">For email, MMS sends the notice first and then prepares the message for your own mail.</small></div>`;
  }
  function send(mail) {
    const d = draft(), l = chosen(d), t = d.title.trim(), b = d.body.trim();
    if (t.length < 2) { toast('Write a title.', 'warning'); $('#ntcTitle').focus(); return; }
    if (!b) { toast('Write the message.', 'warning'); $('#ntcBody').focus(); return; }
    if (!l.length) { toast('Choose at least one person or function.', 'warning'); return; }
    confirmDialog({
      title: 'Send this notice to ' + ppl(l.length) + '?', message: '“' + t + '” goes to their bell and Control Tower at once.', confirmLabel: 'Send notice',
      onConfirm: async () => {
        if (N.sending) return; N.sending = true;
        const some = d.aud !== 'all', r = await rpc('notice_send', { p_title: t, p_body: b, p_all: !some, p_fns: some ? Object.keys(d.fns).filter(k => d.fns[k]) : null, p_people: some ? Object.keys(d.people).filter(k => d.people[k]) : null });
        N.sending = false; if (bad(r)) return;   /* what was written stays */
        toast('Notice sent to ' + ppl(r.data.n) + '.', 'success');
        N.d = null; N.open = r.data.id; N.mail = mail ? r.data.id : null; await loadSent(); tabTo('sent');
      }
    });
  }

  /* ---------- sender: who opened it ---------- */
  async function loadSent() {
    if (N.busy) return; N.busy = true; const r = await rpc('notice_sent'); N.busy = false;
    if (r.error) { N.missing = gone(r.error); N.sent = N.sent || []; if (!N.missing) bad(r); } else { N.missing = false; N.sent = r.data || []; }
  }
  const toWhom = n => { const a = n.audience || {}; if (a.all) return 'Everyone'; const f = (a.fns || []).map(k => k === 'cbdo' ? 'CBDO' : FN_KEYS[k] || k), p = (a.people || []).length; return f.concat(p ? [p === 1 && !f.length ? nameOfEnroll(a.people[0]) : ppl(p)] : []).join(', '); };
  function mailHtml(n) {
    const url = location.origin + '/', P = 'margin:0 0 12px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f2937';
    const L = REQS.links((n.to || []).map(x => ({ enroll: x.e })), n.title, {
      text: n.body + '\n\nOpen AR MMS: ' + url + '\n\n' + nameOfEnroll(n.created_by),
      html: '<div style="' + P + '"><h2 style="margin:0 0 12px;font-size:18px;color:#1d4ed8">' + esc(n.title) + '</h2>' + n.body.split(/\n{2,}/).map(x => '<p style="' + P + '">' + esc(x).replace(/\n/g, '<br>') + '</p>').join('') + '<p style="' + P + '"><a href="' + esc(url) + '" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:9px 18px;border-radius:6px;font-weight:bold">Open AR MMS</a></p><p style="' + P + '">' + esc(nameOfEnroll(n.created_by)) + '</p></div>'
    });
    return `<div class="callout req-email" style="display:block;margin:12px 0"><strong>Also send it from your own mail</strong><p style="margin:4px 0">The notice is already in MMS. Bcc: ${esc(ppl(L.bcc ? L.bcc.split(',').length : 0))} · Subject: ${esc(L.subject)}</p>
      <ol style="margin:6px 0 6px 18px;padding:0"><li style="margin:0 0 8px"><button type="button" class="btn sm" data-action="req-copy-msg">Copy formatted message</button></li><li style="margin:0 0 8px">${L.gmail ? `<a class="btn sm primary" target="_blank" rel="noopener" href="${esc(L.gmail)}">Open in Gmail</a> ` : ''}${L.mailto ? `<a class="btn sm" href="${esc(L.mailto)}">Open in Outlook / mail app</a> ` : ''}<button type="button" class="btn sm" data-action="req-copy-addr">Copy addresses</button>${L.tooLong ? '<br><span class="muted">Too many addresses for a link: copy them into Bcc.</span>' : ''}</li><li>Paste the message in the new email and press send.</li></ol>
      ${L.none.length ? `<p class="muted" style="margin:4px 0">No email on file: ${esc(L.none.join(', '))}. They have it in MMS.</p>` : ''}</div>`;
  }
  function sentHtml() {
    if (!N.sent) return '<div class="card ntc-card"><p class="muted">Loading…</p></div>';
    if (!N.sent.length) return '<div class="card ntc-card">' + emptyState('mailbox', 'No notices sent yet', 'Write one in Custom notice.') + '</div>';
    return N.sent.map(n => {
      const to = n.to || [], did = to.filter(x => x.s).length, open = N.open === n.id, mine = n.created_by === cloud.me.enroll;
      return `<div class="card ntc-card ntc-s"><div class="ntc-h"><div><b>${esc(n.title)}</b><small>To ${esc(toWhom(n))} · ${mine ? '' : 'by ' + esc(nameOfEnroll(n.created_by)) + ' · '}${esc(fmtStamp(n.created_at))}</small></div>${n.withdrawn_at ? badge('Withdrawn', 'neutral') : badge('Opened by ' + did + ' of ' + to.length, did === to.length ? 'success' : 'warning')}<button type="button" class="btn sm" data-action="ntc-open" data-id="${n.id}" aria-expanded="${open}">${open ? 'Hide' : 'Show'}</button></div>
        ${open ? `${text(n.body)}${n.withdrawn_at ? '' : `<div class="toolbar mt-12" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn sm" data-action="ntc-remind" data-id="${n.id}"${did === to.length ? ' disabled' : ''}>${icon('bell', 14)}<span>Remind who has not opened it</span></button><button type="button" class="btn sm" data-action="ntc-mail" data-id="${n.id}">${icon('mailbox', 14)}<span>Send by email too</span></button><button type="button" class="btn sm danger-hover" data-action="ntc-withdraw" data-id="${n.id}">Withdraw</button></div>`}${N.mail === n.id ? mailHtml(n) : ''}
        <div class="table-wrap flat mt-12"><table class="data-table"><thead><tr><th scope="col">Name</th><th scope="col">Function</th><th scope="col">Opened</th></tr></thead><tbody>${to.slice().sort((a, b) => !!a.s - !!b.s || nameOfEnroll(a.e).localeCompare(nameOfEnroll(b.e))).map(x => { const p = rosterBy('enroll', x.e) || {}; return `<tr><td>${esc(nameOfEnroll(x.e))}</td><td>${esc(p.function_key === 'cbdo' ? 'CBDO' : FN_KEYS[p.function_key] || '—')}</td><td>${x.s ? esc(fmtStamp(x.s)) : badge('Not yet', 'warning') + (x.r ? ' <small class="muted">reminded</small>' : '')}</td></tr>`; }).join('')}</tbody></table></div>` : ''}</div>`;
    }).join('');
  }
  function change(id, what) {
    const n = N.sent.find(x => x.id === id); if (!n) return; const left = (n.to || []).filter(x => !x.s).length, wd = what === 'withdraw';
    confirmDialog({
      title: wd ? 'Withdraw “' + n.title + '”?' : 'Remind ' + ppl(left) + '?', message: wd ? 'It leaves everyone’s bell and Control Tower. You keep it in this list.' : 'They get the notice as new again. Nothing goes to those who opened it.', confirmLabel: wd ? 'Withdraw' : 'Send reminder', danger: wd,
      onConfirm: async () => { const r = await rpc('notice_change', { p_id: id, p_what: what }); if (bad(r)) return; toast(wd ? 'Notice withdrawn.' : 'Reminder sent to ' + ppl(r.data) + '.', 'success'); await loadSent(); renderView(); }
    });
  }

  /* ---------- the Email Center: custom notice, report request, sent ---------- */
  function page(reports) {
    const ed = window.REQS && REQS.isEditor(), tabs = [['notice', 'Custom notice']].concat(ed ? [['reports', 'Report request']] : [], [['sent', 'Sent notices']]);
    if (ui.view === 'requests') N.tab = ui.tabs.requests || 'notice';
    const tab = tabs.some(t => t[0] === N.tab) ? N.tab : 'notice';
    if (tab === 'sent' && !N.sent && !N.busy) loadSent().then(() => { if (ui.view === 'requests' || ui.view === 'admin') renderView(); });
    return `<div class="tabs ntc-tabs">${tabs.map(t => `<button type="button" class="tab${t[0] === tab ? ' active' : ''}" data-action="ntc-tab" data-tab="${t[0]}">${t[1]}</button>`).join('')}</div>`
      + (tab === 'reports' ? reports() : N.missing ? `<div class="callout">${icon('alert', 18)}<div>${SQL}</div></div>` : tab === 'sent' ? sentHtml() : composeHtml());
  }
  function tabTo(t) { if (t === 'sent' && N.tab !== 'sent' && !N.open) N.sent = null; N.tab = t; if (ui.view === 'requests' && (ui.tabs.requests || 'notice') !== t) goto('requests/' + t); else renderView(); }

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="ntc-"]') : null; if (!el) return;
    const a = el.dataset.action, id = +el.dataset.id;
    if (a === 'ntc-tab') { N.open = N.mail = null; tabTo(el.dataset.tab); }
    else if (a === 'ntc-send') send(!!el.dataset.mail);
    else if (a === 'ntc-open') { N.open = N.open === id ? null : id; N.mail = null; renderView(); }
    else if (a === 'ntc-mail') { N.mail = N.mail === id ? null : id; renderView(); }
    else if (a === 'ntc-remind') change(id, 'remind');
    else if (a === 'ntc-withdraw') change(id, 'withdraw');
    else if (a === 'ntc-got') seen([id]).then(() => { if (ui.view === 'dashboard') renderView(); });
  });
  document.addEventListener('input', e => {
    const t = e.target; if (!t.closest || !t.closest('.ntc-card')) return; const d = draft();
    if (t.id === 'ntcTitle') d.title = t.value;
    else if (t.id === 'ntcBody') d.body = t.value;
    else if (t.name === 'ntcAud') { d.aud = t.value; $('#ntcSome').hidden = d.aud === 'all'; }
    else if (t.classList.contains('ntc-fn')) d.fns[t.value] = t.checked;
    else if (t.classList.contains('ntc-one')) d.people[t.value] = t.checked;
    else if (t.id === 'ntcFind') { d.q = t.value; const q = t.value.trim().toLowerCase(); $$('#ntcPick label').forEach(l => { l.hidden = !!q && l.dataset.s.indexOf(q) === -1; }); }
    const c = $('#ntcCount'); if (c) c.textContent = countText(d);
  });

  const css = document.createElement('style');
  css.textContent = `.ntc-tabs{margin-bottom:14px}.ntc-card{padding:16px 18px;margin:0 0 14px}.ntc-card h3,.ntc-b h3{margin:0 0 4px}.ntc-card>p.muted{margin:0 0 12px}.ntc-seg,.ntc-f{display:flex;flex-wrap:wrap;gap:8px 20px}.ntc-f{margin-top:10px}.ntc-seg label,.ntc-f label{display:flex;gap:7px;align-items:center;cursor:pointer;width:auto;margin:0;font-size:14px;font-weight:500;color:var(--text)}.ntc-card input[type=radio],.ntc-card input[type=checkbox]{width:auto;flex:none;margin:0}#ntcFind{width:100%}@media(max-width:600px){.ntc-s th:nth-child(2),.ntc-s td:nth-child(2){display:none}}#ntcSome[hidden]{display:none}.ntc-p{max-height:260px}.ntc-c{font-weight:600;margin:12px 0 0}.ntc-card .toolbar{display:flex;flex-wrap:wrap;margin-bottom:8px}
.ntc-h{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.ntc-s .ntc-h>div{flex:1;min-width:200px;display:flex;flex-direction:column}.ntc-h small,.ntc-i small{color:var(--text-3)}.ntc-t{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}.ntc-b{padding:14px 18px;margin:0 0 16px;border-left:4px solid var(--primary)}.ntc-b h3{display:flex;gap:8px;align-items:center}.ntc-b .ntc-h .btn{margin-left:auto}.ntc-i{padding:12px 0;border-top:1px solid var(--border)}.ntc-b h3+.ntc-i,.ntc-l .ntc-i:first-child{border-top:0}.ntc-l{padding:2px 16px}.ntc-l .ntc-i.new{box-shadow:inset 3px 0 0 var(--primary);padding-left:12px}`;
  document.head.appendChild(css);
  Object.assign(N, { load, count, unread, bannerHtml, tabHtml, page, canSend, reach, _reset: () => Object.assign(N, { mine: null, sent: null, d: null, open: null, mail: null, tab: '' }) });
})();
