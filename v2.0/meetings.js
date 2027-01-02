/* =========================================================================
   Meetings — loaded after the main app script (and mlr.js), before maya.js.
   Anyone signed in can call a meeting with whole functions and/or individual
   people. Built on the task-order mechanism: one row per invited person in
   public.meeting_invites (supabase/meetings.sql), live notifications through
   the bell, and the meeting lands in each person's own calendar with its
   time and its Google Meet / Zoom link (online) or room and place (offline). Invitees accept or decline; the organiser
   can cancel. Without sign-in, a meeting goes into this browser's calendar only.
   ========================================================================= */
(function () {
  'use strict';
  if (window.MEET) return;
  const MEET = window.MEET = { list: [], loaded: false, missing: false, tab: 'upcoming' };

  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && cloud.me;
  const meEnroll = () => (on() ? cloud.me.enroll : '');
  const ownCal = () => !on() || cloud.viewing === cloud.me.name;
  const LINK_RE = /^https:\/\/(meet\.google\.com\/|([a-z0-9-]+\.)*zoom\.us\/)\S+$/i;
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const ALL = 'ALL';
  function validLink(s) { return LINK_RE.test(String(s || '').trim()); }
  function linkKind(s) { return /zoom\.us/i.test(s) ? 'Zoom' : 'Google Meet'; }
  function normTime(s) {
    const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i.exec(String(s || '').trim());
    if (!m) return '';
    let h = +m[1]; const ap = (m[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    const t = String(h).padStart(2, '0') + ':' + (m[2] || '00');
    return TIME_RE.test(t) ? t : '';
  }
  function fmtTime(t) { if (!t) return ''; const [h, m] = t.split(':').map(Number); return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); }
  function endTime(t, hours) { if (!t) return ''; const [h, m] = t.split(':').map(Number); const e = h * 60 + m + Math.round((Number(hours) || 1) * 60); return String(Math.floor(e / 60) % 24).padStart(2, '0') + ':' + String(e % 60).padStart(2, '0'); }
  function whereText(m) { return [m.room, m.place].filter(Boolean).join(', '); }
  function modeOf(m) { return m.mode === 'offline' ? 'offline' : 'online'; }
  function joinBtn(link, small) { return link ? `<a class="btn ${small ? 'sm ' : ''}primary" href="${esc(link)}" target="_blank" rel="noopener">${icon('send', 14)}<span>Join ${esc(linkKind(link))}</span></a>` : ''; }

  /* ---------- people you can invite ---------- */
  function invitable() {
    if (!on()) return [];
    return cloud.roster.filter(e => e.active !== false && e.enroll !== cloud.me.enroll && String(e.enroll).indexOf('guest:') !== 0)
      .sort((a, b) => (FN_KEYS[a.function_key] || '').localeCompare(FN_KEYS[b.function_key] || '') || a.name.localeCompare(b.name));
  }
  function fnList() { return Object.keys(FN_KEYS); }
  /* enrolls of everyone in the chosen functions plus the chosen people */
  function resolveInvitees(fns, enrolls) {
    const set = {};
    invitable().forEach(e => { if ((fns || []).indexOf(e.function_key) !== -1 || (enrolls || []).indexOf(e.enroll) !== -1) set[e.enroll] = e; });
    return Object.keys(set).map(k => set[k]);
  }

  /* ---------- calendar entries ---------- */
  function calItem(m, extra) {
    return Object.assign({
      id: uid('cal'), createdOn: todayISO(), timeline: 'single', date: m.date, endDate: '', frequency: 'once', weekdays: [],
      monthlyMode: 'day', lastDays: '', period: '', activity: m.title, objective: '', details: m.agenda || '', evidence: '',
      owner: on() ? cloud.me.name : ((state.profile && state.profile.name) || ''), signoff: '', status: 'not_started',
      category: 'Innovative', hours: Number(m.hours) || 1, statusOverrides: {},
      meetingId: m.meetingId, meetMode: modeOf(m), meetLink: m.link || '', meetRoom: m.room || '', meetPlace: m.place || '', meetTime: m.time, meetOrganizer: m.organizer || '', meetAttendees: m.attendees || []
    }, extra || {});
  }
  /* bring this person's calendar in line with their invites: add new ones, drop declined / cancelled ones */
  function syncCalendar() {
    if (!on() || !ownCal() || !Array.isArray(state.calendar)) return false;
    const me = meEnroll(), cal = state.calendar, lo = addDaysISO(todayISO(), -45);
    let changed = false;
    MEET.list.forEach(x => {
      if (x.to_enroll === me) {
        const i = cal.findIndex(c => c.meetInviteId === x.id);
        const live = x.status === 'invited' || x.status === 'accepted';
        if (live && i === -1 && x.meet_date >= lo) {
          cal.push(calItem({ meetingId: x.meeting_id, title: x.title, date: x.meet_date, time: x.meet_time, hours: x.hours, mode: x.mode, link: x.link, room: x.room, place: x.place, agenda: x.agenda, organizer: nameOfEnroll(x.from_enroll), attendees: x.attendees }, { meetInviteId: x.id, assignedBy: nameOfEnroll(x.from_enroll) }));
          changed = true;
        } else if (!live && i !== -1 && (cal[i].status || 'not_started') !== 'done') { cal.splice(i, 1); changed = true; }
      }
    });
    /* meetings count as Innovative work; upcoming ones saved earlier as Repetitive are corrected */
    cal.forEach(c => { if (c.meetingId && c.category !== 'Innovative' && c.date >= todayISO() && (c.status || 'not_started') !== 'done') { c.category = 'Innovative'; changed = true; } });
    /* meetings I organised and then cancelled */
    const cancelled = {};
    MEET.list.forEach(x => { if (x.from_enroll === me && x.status === 'cancelled') cancelled[x.meeting_id] = true; });
    for (let i = cal.length - 1; i >= 0; i--) { const c = cal[i]; if (c.meetingId && !c.meetInviteId && cancelled[c.meetingId] && (c.status || 'not_started') !== 'done') { cal.splice(i, 1); changed = true; } }
    if (changed) { save(); if (['calendar', 'tasks', 'meetings', 'dashboard'].indexOf(ui.view) !== -1 && !document.body.classList.contains('modal-open')) renderView(); }
    return changed;
  }
  function addDaysISO(ds, n) { const d = parseLocalDate(ds); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  /* ---------- loading and notifications (called from ordersLoad) ---------- */
  async function load(notify) {
    if (!on()) return;
    const me = meEnroll();
    let r;
    try { r = await cloud.sb.from('meeting_invites').select('*').or('to_enroll.eq.' + me + ',from_enroll.eq.' + me).order('meet_date', { ascending: true }).limit(500); }
    catch (e) { return; }
    if (r.error) { if (/meeting_invites|does not exist|schema cache/i.test(r.error.message || '')) MEET.missing = true; return; }
    MEET.missing = false;
    const before = {}; MEET.list.forEach(x => { before[x.id] = x.status; });
    MEET.list = r.data || [];
    if (notify && MEET.loaded) {
      const msgs = [];
      const fresh = MEET.list.filter(x => x.to_enroll === me && x.status === 'invited' && !before[x.id]);
      if (fresh.length) msgs.push(fresh.length > 1 ? fresh.length + ' new meeting invites' : 'Meeting invite from ' + nameOfEnroll(fresh[0].from_enroll) + ': ' + fresh[0].title + ' — ' + fmtDate(fresh[0].meet_date) + ' ' + fmtTime(fresh[0].meet_time));
      const gone = MEET.list.filter(x => x.to_enroll === me && x.status === 'cancelled' && before[x.id] && before[x.id] !== 'cancelled');
      if (gone.length) msgs.push('Meeting cancelled: ' + gone[0].title + ' (' + fmtDate(gone[0].meet_date) + ')');
      const replies = MEET.list.filter(x => x.from_enroll === me && (x.status === 'accepted' || x.status === 'declined') && before[x.id] === 'invited');
      if (replies.length) msgs.push(replies.length > 1 ? replies.length + ' replies to your meetings' : nameOfEnroll(replies[0].to_enroll) + ' ' + replies[0].status + ': ' + replies[0].title);
      if (msgs.length) { toast(msgs.join(' · ') + ' — press the Meetings icon at the top to see.', 'info'); if (typeof desktopNotify === 'function') desktopNotify(msgs, 'meet'); }
    }
    MEET.loaded = true;
    syncCalendar();
    if (typeof renderOrdersBell === 'function') renderOrdersBell();
    if (ui.view === 'meetings' && !document.body.classList.contains('modal-open')) renderView();
  }
  /* invites waiting for my reply */
  function pending() { const me = meEnroll(), td = todayISO(); return MEET.list.filter(x => x.to_enroll === me && x.status === 'invited' && x.meet_date >= td); }
  window.meetLoad = load;
  window.meetCount = () => (on() ? pending().length : 0);

  /* ---------- meetings as one list (grouped by meeting) ---------- */
  function meetings() {
    const me = meEnroll(), by = {};
    if (on()) MEET.list.forEach(x => {
      const m = by[x.meeting_id] || (by[x.meeting_id] = { id: x.meeting_id, title: x.title, date: x.meet_date, time: x.meet_time, hours: Number(x.hours), mode: modeOf(x), link: x.link, room: x.room, place: x.place, agenda: x.agenda, organizer: x.from_enroll, mine: x.from_enroll === me, attendees: x.attendees || [], rows: [] });
      m.rows.push(x);
    });
    /* meetings only in my calendar: organised without sign-in, or by me (rows hold the invitees) */
    (state.calendar || []).forEach(c => {
      if (!c.meetingId || by[c.meetingId]) return;
      by[c.meetingId] = { id: c.meetingId, title: c.activity, date: c.date, time: c.meetTime, hours: Number(c.hours), mode: c.meetMode === 'offline' ? 'offline' : 'online', link: c.meetLink, room: c.meetRoom, place: c.meetPlace, agenda: c.details, organizer: me, mine: !c.meetInviteId, attendees: c.meetAttendees || [], rows: [], localOnly: true };
    });
    return Object.keys(by).map(k => by[k]).map(m => {
      const mineRow = m.rows.find(x => x.to_enroll === me);
      m.myStatus = m.mine ? 'organiser' : mineRow ? mineRow.status : '';
      m.myRow = mineRow || null;
      m.cancelled = m.rows.length ? m.rows.every(x => x.status === 'cancelled') : false;
      return m;
    }).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  }
  const ST = { invited: ['Waiting for your reply', 'warning'], accepted: ['Accepted', 'success'], declined: ['Declined', 'neutral'], cancelled: ['Cancelled', 'danger'], organiser: ['You organised', 'info'] };
  function rsvpHtml(m) {
    if (!m.mine || !m.rows.length) { const others = m.attendees.filter(n => !on() || n !== cloud.me.name); return others.length ? `<div class="cell-sub">With ${esc(others.slice(0, 12).join(', '))}${others.length > 12 ? ' +' + (others.length - 12) : ''}</div>` : ''; }
    const c = { accepted: 0, declined: 0, invited: 0 };
    m.rows.forEach(x => { if (c[x.status] != null) c[x.status]++; });
    const names = s => m.rows.filter(x => x.status === s).map(x => nameOfEnroll(x.to_enroll));
    return `<div class="cell-sub">${m.rows.length} invited · ✅ ${c.accepted} accepted · ❌ ${c.declined} declined · ⏳ ${c.invited} no reply yet</div>` +
      (c.declined ? `<div class="cell-sub">Declined: ${esc(names('declined').join(', '))}</div>` : '') +
      (c.invited && c.invited <= 15 ? `<div class="cell-sub">No reply: ${esc(names('invited').join(', '))}</div>` : '');
  }
  function rowHtml(m, past) {
    const st = m.cancelled ? ST.cancelled : ST[m.myStatus] || ['', 'neutral'];
    let act = '';
    if (!m.cancelled && !past) {
      act += joinBtn(m.link, true);
      if (m.myRow && m.myRow.status !== 'accepted') act += `<button type="button" class="btn sm" data-action="meet-respond" data-status="accepted" data-id="${esc(m.myRow.id)}">Accept</button>`;
      if (m.myRow && m.myRow.status !== 'declined') act += `<button type="button" class="btn sm danger-hover" data-action="meet-respond" data-status="declined" data-id="${esc(m.myRow.id)}">Decline</button>`;
      if (m.mine) act += `<button type="button" class="btn sm danger-hover" data-action="meet-cancel" data-id="${esc(m.id)}">Cancel meeting</button>`;
    }
    return `<tr class="order-row">
      <td><div class="cell-title">${m.mode === 'offline' ? '📍' : '🎥'} ${esc(m.title)}</div>
        ${m.agenda ? `<div class="cell-sub">${esc(m.agenda)}</div>` : ''}
        <div class="cell-sub">${m.mine ? 'Organised by you' : 'Organiser: ' + esc(nameOfEnroll(m.organizer))}${m.link ? ` · <a href="${esc(m.link)}" target="_blank" rel="noopener">${esc(m.link)}</a>` : ''}</div>
        ${m.mode === 'offline' ? `<div class="cell-sub">Room: <b>${esc(m.room)}</b> · Place: <b>${esc(m.place)}</b></div>` : ''}
        ${rsvpHtml(m)}${m.localOnly && !on() ? '<div class="cell-sub">Saved in this browser only — sign in to invite people.</div>' : ''}</td>
      <td class="nowrap"><b>${esc(fmtDate(m.date))}</b><div class="cell-sub">${esc(fmtTime(m.time))}${m.time ? '–' + esc(fmtTime(endTime(m.time, m.hours))) : ''} · ${esc(m.hours)}h</div></td>
      <td>${st[0] ? badge(st[0], st[1]) : ''}</td>
      <td class="right"><div class="order-actions">${act}</div></td>
    </tr>`;
  }
  function tableHtml(list, past) {
    return `<table class="data-table"><thead><tr><th scope="col">Meeting</th><th scope="col">When</th><th scope="col">Status</th><th scope="col" class="right"></th></tr></thead><tbody>${list.map(m => rowHtml(m, past)).join('')}</tbody></table>`;
  }
  /* the Meetings tab of the notifications window */
  window.meetTabHtml = function () {
    const td = todayISO(), list = meetings().filter(m => m.date >= td);
    return {
      tools: `<button type="button" class="btn primary sm" data-action="meet-new">${icon('plus', 14)}<span>Call a meeting</span></button>`,
      body: MEET.missing ? emptyState('users', 'Meetings are not switched on yet', 'The System Admin needs to run supabase/meetings.sql in Supabase.')
        : list.length ? tableHtml(list, false) : emptyState('users', 'No upcoming meetings', 'When someone invites you to a meeting, it appears here and in your calendar.')
    };
  };
  /* a line under a calendar activity that is a meeting */
  window.meetLine = function (c) {
    if (!c || !(c.meetLink || c.meetMode === 'offline')) return '';
    const off = c.meetMode === 'offline';
    return `<div class="cell-sub">${off ? '📍' : '🎥'} ${esc(fmtTime(c.meetTime))}${c.meetTime ? '–' + esc(fmtTime(endTime(c.meetTime, c.hours))) : ''}${c.meetOrganizer ? ' · organiser ' + esc(c.meetOrganizer) : ''} · ${off ? esc(whereText({ room: c.meetRoom, place: c.meetPlace })) : `<a href="${esc(c.meetLink)}" target="_blank" rel="noopener">Join ${esc(linkKind(c.meetLink))}</a>`}</div>`;
  };

  /* ---------- the Meetings page ---------- */
  function renderPage() {
    const td = todayISO(), all = meetings();
    const up = all.filter(m => m.date >= td && !m.cancelled), past = all.filter(m => m.date < td).reverse().slice(0, 30), gone = all.filter(m => m.date >= td && m.cancelled);
    const tab = ['upcoming', 'past', 'cancelled'].indexOf(MEET.tab) !== -1 ? MEET.tab : 'upcoming';
    const tb = (id, label, n) => `<button type="button" class="tab${tab === id ? ' active' : ''}" data-action="meet-tab" data-tab="${id}">${esc(label)}${n ? ' (' + n + ')' : ''}</button>`;
    const list = tab === 'past' ? past : tab === 'cancelled' ? gone : up;
    const waiting = pending().length;
    return `${pageHead('Home', 'Meetings', 'Call a meeting with whole functions or individual people. Everyone invited is notified, and the meeting goes into their calendar with its online link, or its room and place.',
      `<button type="button" class="btn primary" data-action="meet-new">${icon('plus', 15)}<span>Call a meeting</span></button>`)}
      ${MEET.missing ? `<div class="access-banner">${icon('shield', 16)}<span>Meetings are not switched on in the database yet. The System Admin needs to run <b>supabase/meetings.sql</b> in Supabase.</span></div>` : ''}
      ${!on() ? `<div class="access-banner">${icon('users', 16)}<span>Not signed in: meetings are saved in this browser's calendar only. Sign in to invite people.</span></div>` : ''}
      ${waiting ? `<div class="access-banner">${icon('bell', 16)}<span><b>${waiting}</b> meeting invite${waiting > 1 ? 's are' : ' is'} waiting for your reply.</span></div>` : ''}
      <div class="tabs mt-12">${tb('upcoming', 'Upcoming', up.length)}${tb('past', 'Past', 0)}${tb('cancelled', 'Cancelled', gone.length)}</div>
      <div class="table-wrap mt-12">${list.length ? tableHtml(list, tab !== 'upcoming') : emptyState('users', tab === 'upcoming' ? 'No upcoming meetings' : 'Nothing here', tab === 'upcoming' ? 'Call one with the button above, or ask MAYA: “call a meeting”.' : '')}</div>`;
  }

  /* ---------- calling a meeting ---------- */
  function callForm(pre) {
    pre = pre || {};
    if (on() && MEET.missing) { toast('Meetings are not switched on yet: the System Admin needs to run supabase/meetings.sql.', 'warning'); return; }
    const people = invitable();
    const fields = [
      { name: 'title', label: 'Meeting title', required: true, full: true, placeholder: 'e.g. Monthly brand review' },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'time', label: 'Start time', type: 'time', required: true },
      { name: 'hours', label: 'Duration (hours)', type: 'number', min: 0.25, max: 12, step: 0.25, required: true },
      { name: 'mode', label: 'Online or offline', type: 'select', required: true, options: [{ value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }] },
      { name: 'room', label: 'Meeting room', required: true, placeholder: 'e.g. Conference Room 2' },
      { name: 'place', label: 'Place', required: true, placeholder: 'e.g. Akij House, 5th floor' },
      { name: 'link', label: 'Meeting link (Google Meet or Zoom)', type: 'url', required: true, full: true, placeholder: 'https://meet.google.com/abc-defg-hij  or  https://zoom.us/j/123…', hint: 'Create the meeting in Google Meet or Zoom first, then paste its link here.' },
      { name: 'agenda', label: 'Agenda (optional)', type: 'textarea', rows: 2, full: true }
    ];
    if (on()) fields.push(
      { name: 'fns', label: 'Function(s)', type: 'multi', full: true, placeholder: 'Choose All Functions, or one or more functions…',
        options: [{ name: ALL, label: 'All Functions', sub: people.length + ' people' }].concat(fnList().map(k => ({ name: k, label: FN_KEYS[k], sub: people.filter(e => e.function_key === k).length + ' people' }))), hint: 'All Functions selects every employee. Choosing one or more functions shows only their employees below.' },
      { name: 'people', label: 'Employees to invite', type: 'multi', full: true, placeholder: 'Type a name, or open the list…',
        options: people.map(e => ({ name: e.enroll, label: e.name, chip: e.name, sub: e.designation || '', group: FN_KEYS[e.function_key] || e.function_key })), hint: 'Only the employees ticked here are invited.' });
    /* functions handed over by MAYA mean the whole function: show them, with their people ticked */
    const fnsV = {}, ppV = {};
    (pre.fns || []).forEach(k => { fnsV[k] = true; }); resolveInvitees(pre.fns, pre.people).forEach(e => { ppV[e.enroll] = true; });
    openFormModal({
      title: 'Call a meeting', size: on() ? 'lg' : '',
      subtitle: on() ? 'Anyone can call a meeting with anyone. Invitees are notified and it goes into their calendar.' : 'Not signed in: the meeting goes into this browser\'s calendar only.',
      fields, values: { title: pre.title || '', date: pre.date || todayISO(), time: pre.time || '11:00', hours: pre.hours || 1, mode: modeOf(pre), link: pre.link || '', room: pre.room || '', place: pre.place || '', agenda: pre.agenda || '', fns: fnsV, people: ppV },
      submitLabel: on() ? 'Send invites' : 'Add to my calendar',
      onSubmit(v) {
        const m = { title: v.title, date: v.date, time: v.time, hours: v.hours, mode: v.mode, link: v.link, room: v.room, place: v.place, agenda: v.agenda, fns: [], people: Object.keys(v.people || {}).filter(k => v.people[k]) };
        const err = check(m);
        if (err) { toast(err, 'warning'); return false; }
        create(m);
      }
    });
    const form = document.getElementById('modalForm');
    wireMode(form, fields);
    if (on()) wirePeople(form, people);
  }
  /* Online asks for the link; Offline asks for the room and the place */
  function wireMode(form, fields) {
    const sel = form.elements.namedItem('mode');
    const sync = () => {
      const off = sel.value === 'offline';
      [['link', !off], ['room', off], ['place', off]].forEach(([n, show]) => {
        form.elements.namedItem(n).closest('.field').style.display = show ? '' : 'none';
        fields.find(f => f.name === n).required = show;
      });
    };
    sel.addEventListener('change', sync);
    sync();
  }
  /* The function box narrows the employee list; All Functions ticks everybody */
  function wirePeople(form, people) {
    const fnBox = form.querySelector('[data-multi="f_fns"]'), ppBox = form.querySelector('[data-multi="f_people"]');
    const F = multiReg.f_fns, P = multiReg.f_people;
    const cb = (n, k) => form.elements.namedItem(n + '__' + k);
    const fnOf = {}; people.forEach(e => { fnOf[e.enroll] = e.function_key; });
    const bar = document.createElement('div');
    bar.className = 'cell-sub';
    bar.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px';
    ppBox.after(bar);
    let wasAll = false;
    const picked = () => fnList().filter(k => cb('fns', k).checked);
    const shown = () => { const f = picked(); return people.filter(e => !f.length || f.indexOf(e.function_key) !== -1); };
    P.max = 12;
    P.show = o => { const f = picked(); return !f.length || f.indexOf(fnOf[o.name]) !== -1; };
    const paint = () => {
      const n = people.filter(e => cb('people', e.enroll).checked).length, s = shown(), left = s.filter(e => !cb('people', e.enroll).checked).length;
      bar.innerHTML = `<span><b>${n}</b> ${n === 1 ? 'person' : 'people'} will be invited</span>` +
        (picked().length && left ? `<button type="button" class="btn sm" data-pick-shown>Select all ${s.length} in the chosen function${picked().length > 1 ? 's' : ''}</button>` : '');
    };
    fnBox.addEventListener('multi-change', () => {
      const all = cb('fns', ALL);
      if (all.checked && !wasAll) {            /* All Functions just ticked: everybody, and no narrower choice */
        fnList().forEach(k => { cb('fns', k).checked = false; });
        people.forEach(e => { cb('people', e.enroll).checked = true; });
      } else if (wasAll && (!all.checked || picked().length)) {   /* it was taken off, or a function was chosen instead */
        all.checked = false;
        people.forEach(e => { cb('people', e.enroll).checked = false; });
      }
      wasAll = all.checked;
      F.redraw(); P.redraw(); paint();
    });
    ppBox.addEventListener('multi-change', () => {
      if (wasAll && people.some(e => !cb('people', e.enroll).checked)) { wasAll = cb('fns', ALL).checked = false; F.redraw(); }
      paint();
    });
    bar.addEventListener('click', e => {
      if (!e.target.closest('[data-pick-shown]')) return;
      shown().forEach(x => { cb('people', x.enroll).checked = true; });
      P.redraw(); paint();
    });
    P.redraw(); paint();
  }
  function check(m) {
    if (!m.title || String(m.title).trim().length < 2) return 'Give the meeting a title.';
    if (!m.date) return 'Choose the date.';
    if (!normTime(m.time)) return 'Choose the start time.';
    const h = Number(m.hours); if (!(h > 0 && h <= 12)) return 'Duration must be between 15 minutes and 12 hours.';
    if (modeOf(m) === 'offline') {
      if (!String(m.room || '').trim()) return 'Enter the meeting room.';
      if (!String(m.place || '').trim()) return 'Enter the place.';
    } else if (!validLink(m.link)) return 'Paste a Google Meet (https://meet.google.com/…) or Zoom (https://…zoom.us/…) link.';
    if (on() && !resolveInvitees(m.fns, m.people).length) return 'Choose at least one employee to invite.';
    return '';
  }
  /* create a meeting: invite rows for everyone + an entry in my own calendar.
     Resolves to { ok, count, error }. Used by the form and by MAYA. */
  async function create(m) {
    const err = check(m);
    if (err) return { ok: false, error: err };
    const meetingId = uid('meet'), time = normTime(m.time), hours = Math.round(Number(m.hours) * 4) / 4, mode = modeOf(m), off = mode === 'offline', title = String(m.title).trim().slice(0, 200);
    const link = off ? '' : String(m.link).trim(), room = off ? String(m.room).trim().slice(0, 120) : '', place = off ? String(m.place).trim().slice(0, 200) : '';
    const invitees = resolveInvitees(m.fns, m.people);
    const names = invitees.map(e => e.name);
    if (on()) {
      const where = off ? { mode, link: null, room, place } : { link };   /* the database fills in mode 'online' */
      const rows = invitees.map(e => Object.assign({ meeting_id: meetingId, from_enroll: cloud.me.enroll, to_enroll: e.enroll, title, meet_date: m.date, meet_time: time, hours, agenda: m.agenda || null, attendees: names }, where));
      let r;
      try { r = await cloud.sb.from('meeting_invites').insert(rows).select('id'); } catch (e) { r = { error: e }; }
      if (r.error) { const msg = off && /'(mode|room|place)' column|column .*(mode|room|place)/i.test(r.error.message || '') ? 'Offline meetings are not switched on yet: the System Admin needs to run supabase/meetings.sql again.' : /does not exist|schema cache/i.test(r.error.message || '') ? 'Meetings are not switched on yet: the System Admin needs to run supabase/meetings.sql.' : 'Could not send the invites: ' + (r.error.message || r.error); toast(msg, 'danger'); return { ok: false, error: msg }; }
    }
    /* my own calendar: if I'm looking at someone else's, open mine first */
    if (on() && cloud.viewing !== cloud.me.name && typeof cloudOpenCalendar === 'function') {
      if (cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; await cloudPush(); }
      await cloudOpenCalendar(cloud.me.name);
    }
    state.calendar = state.calendar || [];
    state.calendar.push(calItem({ meetingId, title, date: m.date, time, hours, mode, link, room, place, agenda: m.agenda, organizer: on() ? cloud.me.name : '', attendees: names }));
    save();
    toast(on() ? 'Meeting invite sent to ' + (invitees.length > 1 ? invitees.length + ' people' : invitees[0].name) + '.' : 'Meeting added to your calendar.', 'success');
    const d = parseLocalDate(m.date); if (d) ui.calMonth = { year: d.getFullYear(), month: d.getMonth() };
    if (on()) await load(false);
    if (!document.body.classList.contains('modal-open')) renderView();
    return { ok: true, count: invitees.length, meetingId };
  }
  async function respond(id, status) {
    const r = await cloud.sb.rpc('meeting_respond', { p_id: id, p_status: status });
    if (r.error) { toast('Could not save your reply: ' + (r.error.message || r.error), 'danger'); return false; }
    toast(status === 'accepted' ? 'Accepted. It stays in your calendar.' : 'Declined. It was taken off your calendar.', 'success');
    await load(false);
    if (typeof renderOrdersModal === 'function' && document.getElementById('ordersModal')) renderOrdersModal();
    return true;
  }
  async function cancel(meetingId) {
    const r = await cloud.sb.rpc('meeting_cancel', { p_meeting_id: meetingId });
    if (r.error) { toast('Could not cancel it: ' + (r.error.message || r.error), 'danger'); return false; }
    toast('Meeting cancelled. Everyone invited is told and it leaves their calendars.', 'success');
    await load(false);
    if (typeof renderOrdersModal === 'function' && document.getElementById('ordersModal')) renderOrdersModal();
    return true;
  }
  function cancelLocal(meetingId) {
    const i = (state.calendar || []).findIndex(c => c.meetingId === meetingId);
    if (i !== -1) { state.calendar.splice(i, 1); save(); renderView(); toast('Meeting removed from your calendar.', 'success'); }
  }

  /* ---------- wiring into the app ---------- */
  VIEWS.meetings = { title: 'Meetings', render: renderPage };
  const plan = NAV.find(g => (g.items || []).some(i => i.view === 'calendar'));
  if (plan && !plan.items.some(i => i.view === 'meetings')) plan.items.splice(plan.items.findIndex(i => i.view === 'calendar') + 1, 0, { view: 'meetings', label: 'Meetings', icon: 'users' });
  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="meet-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    if (a === 'meet-new') { if (document.getElementById('ordersModal')) closeModal(); setTimeout(() => callForm(), 0); }
    else if (a === 'meet-tab') { MEET.tab = el.dataset.tab; renderView(); }
    else if (a === 'meet-respond') respond(el.dataset.id, el.dataset.status);
    else if (a === 'meet-cancel') {
      const m = meetings().find(x => x.id === el.dataset.id);
      if (!m) return;
      if (!window.confirm('Cancel “' + m.title + '” on ' + fmtDate(m.date) + ' for everyone invited?')) return;
      if (m.rows.length) cancel(m.id); else cancelLocal(m.id);
    }
  }, true);

  Object.assign(MEET, { whereText, create, open: callForm, validLink, normTime, fmtTime, check, load, meetings, pending, respond, cancel, invitable, resolveInvitees, signedIn: () => !!on() });
  if (typeof buildNav === 'function' && document.getElementById('nav') && document.getElementById('nav').children.length) buildNav();
})();
