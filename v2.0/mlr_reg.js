/* Brand registers: Demarcation Register, Campaign Register, Commission / Trade Offer / Offer register.
   Everything the Marketing Led Revenue form needs comes from here; the employee only enters expenses there.
   IDs and "registered by" are written by the database (mock_mlr.js here). A person sees only the SBUs they cover. */
(function () {
  if (!window.MLR || typeof VIEWS === 'undefined') return;
  const M = window.MLR;
  const R = window.MLR_REG = { demarc: [], camps: [], offers: [], spent: {}, loaded: false, busy: false, cur: '', err: '' };
  const LEVELS = ['zone', 'region', 'area', 'territory'];
  const LEVEL_LABEL = { single: 'Single Point', zone: 'Zone', region: 'Region', area: 'Area', territory: 'Territory' };
  const TYPES = ['ATL', 'Digital', 'BTL', 'OOH', 'Research', 'Gifts & Printing', 'Others'];
  const TYPE_CHANNEL = { 'ATL': 'ATL (TV, print, radio)', 'Digital': 'Digital campaigns (brand-run)', 'BTL': 'Activation / BTL / health camp', 'OOH': 'OOH (billboard, signage)',
    'Research': 'Research & consultancy', 'Gifts & Printing': 'Gift & printing / POSM', 'Others': 'Other' };
  const OFFER_KINDS = ['Commission', 'Trade offer', 'Offer'];
  const STATUS_OFFER = { draft: 'Draft', active: 'Active', closed: 'Closed' };
  const SINGLE = 'Single Point of Demarcation (whole country)';
  const num = v => (v === '' || v == null || isNaN(+v)) ? 0 : +v;
  const fmt = n => Math.round(num(n)).toLocaleString('en-IN');
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && cloud.sb;
  const emsg = e => String((e && (e.message || e.error_description)) || e || 'Unknown error');
  const kpiList = () => { const f = (typeof FUNCTIONS !== 'undefined' ? FUNCTIONS : []).find(x => x.name === 'Brand / Portfolio Management'); return f ? f.kpis : []; };

  /* ---------- which brands this person may use ---------- */
  function mySbus() {
    if (!on()) return [];
    const list = M.sbus.map(s => s.sbu).filter(canEdit);
    return list.sort((a, b) => ((M.sbus.find(s => s.sbu === a) || {}).sort || 0) - ((M.sbus.find(s => s.sbu === b) || {}).sort || 0));
  }
  /* who may use a brand's registers: its Brand Custodians, the approver of those custodians, and the System Admin. Nobody else. */
  const canEdit = sbu => on() && (cloud.me.role === 'admin' || M.cover.some(c => c.sbu === sbu && (c.enroll === cloud.me.enroll || ((M.approverOf(c.enroll) || {}).enroll === cloud.me.enroll))));
  const sbuName = s => { const x = M.sbus.find(o => o.sbu === s); return x ? x.label : s; };
  function curSbu() { const l = mySbus(); if (!l.length) return ''; if (l.indexOf(R.cur) === -1) R.cur = l[0]; return R.cur; }

  /* ---------- loading ---------- */
  async function load(force) {
    if (!on()) return;
    if (R.loaded && !force) return;
    await M.loadBase();
    const [d, c, o, rp] = await Promise.all([cloud.sb.from('mlr_demarc').select('*'), cloud.sb.from('mlr_campaigns').select('*'), cloud.sb.from('mlr_offers').select('*'),
      cloud.sb.from('mlr_reports').select('*').eq('gate', 'offline')]);
    [d, c, o].forEach(x => { if (x.error) throw x.error; });
    R.demarc = d.data || []; R.camps = c.data || []; R.offers = o.data || [];
    R.reports = (rp && rp.data) || [];
    R.loaded = true;
  }
  function spentBefore(id, month) {
    let t = 0;
    (R.reports || []).forEach(r => { if (r.status === 'rejected' || (month && r.month >= month)) return; (r.lines || []).forEach(l => { if (l.reg === id) t += num(l.spend); }); });
    return t;
  }
  function ensureLoaded(viewName) {
    if (R.loaded) return false;
    if (!R.busy) {
      R.busy = true;
      load().catch(e => { R.err = emsg(e); R.loaded = true; }).finally(() => { R.busy = false; if (ui.view === viewName) renderView(); });
    }
    return true;
  }

  /* ---------- demarcation tree ---------- */
  const nodes = sbu => R.demarc.filter(n => n.sbu === sbu);
  const byId = (sbu, id) => nodes(sbu).find(n => n.id === id);
  const kids = (sbu, id) => nodes(sbu).filter(n => n.parent_id === id);
  function pathOf(sbu, n) { const out = []; let x = n, g = 0; while (x && g++ < 8) { out.unshift(x.name); x = x.parent_id ? byId(sbu, x.parent_id) : null; } return out; }
  const hasDemarc = sbu => nodes(sbu).length > 0;
  function topLevel(sbu) { const l = nodes(sbu).map(n => n.level); return l.indexOf('single') !== -1 ? 'single' : LEVELS.find(x => l.indexOf(x) !== -1) || ''; }
  function leaves(sbu) { const ns = nodes(sbu); return ns.filter(n => !ns.some(k => k.parent_id === n.id)); }
  /* leaf names are the zones of the form; a name used twice gets its parent in front */
  function leafName(sbu, n) {
    const dup = leaves(sbu).filter(x => x.name.toLowerCase() === n.name.toLowerCase()).length > 1;
    return dup ? pathOf(sbu, n).slice(-2).join(' / ') : n.name;
  }
  function leavesUnder(sbu, id) {
    const out = [], walk = n => { const k = kids(sbu, n.id); if (!k.length) out.push(n); else k.forEach(walk); };
    const n = byId(sbu, id); if (n) walk(n); return out;
  }
  function zonesOf(rec) {
    const set = []; (rec.budgets || []).forEach(b => { if (num(b.amount) > 0) leavesUnder(rec.sbu, b.demarc_id).forEach(l => { const nm = leafName(rec.sbu, l); if (set.indexOf(nm) === -1) set.push(nm); }); });
    return set;
  }
  function ensurePath(sbu, parts, pending) {
    /* parts: array of {level,name}; returns rows still to insert (parents first); pending: already planned rows */
    let parent = null;
    parts.forEach(p => {
      const have = nodes(sbu).concat(pending).find(n => n.level === p.level && n.name.toLowerCase() === p.name.toLowerCase() && (n.parent_key || n.parent_id || '') === (parent ? (parent.id || parent.key) : ''));
      if (have) { parent = have; return; }
      const row = { sbu, level: p.level, name: p.name, parent_id: parent && parent.id ? parent.id : null, parent_key: parent ? (parent.id || parent.key) : '', key: sbu + '|' + (parent ? (parent.id || parent.key) : '') + '|' + p.level + '|' + p.name.toLowerCase() };
      pending.push(row); parent = row;
    });
  }
  async function insertPlanned(sbu, planned) {
    /* parents are inserted first so their IDs exist for the children */
    const idOf = {};
    for (const lv of ['single'].concat(LEVELS)) {
      const batch = planned.filter(r => r.level === lv); if (!batch.length) continue;
      const rows = batch.map(r => ({ sbu, level: r.level, name: r.name, parent_id: r.parent_id || (r.parent_key ? idOf[r.parent_key] || null : null) }));
      const res = await cloud.sb.from('mlr_demarc').insert(rows).select();
      if (res.error) throw res.error;
      res.data.forEach((row, i) => { idOf[batch[i].key] = row.id; });
    }
  }
  /* CSV: header row with any of zone, region, area, territory (the highest one present is the brand's highest demarcation) */
  function parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false; text = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
      else cur += c;
    }
    row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
    return rows;
  }
  async function importText(sbu, text) {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error('The file has no rows.');
    const head = rows[0].map(h => h.trim().toLowerCase());
    const cols = LEVELS.map(l => head.indexOf(l));
    if (cols.every(c => c === -1)) throw new Error('The first row must name the columns: zone, region, area, territory (any of them).');
    const pending = [];
    rows.slice(1).forEach(r => {
      const parts = []; LEVELS.forEach((lv, i) => { if (cols[i] !== -1 && (r[cols[i]] || '').trim()) parts.push({ level: lv, name: r[cols[i]].trim() }); });
      if (parts.length) ensurePath(sbu, parts, pending);
    });
    if (!pending.length) return 0;
    if (nodes(sbu).some(n => n.level === 'single')) throw new Error('This brand is set as a Single Point of Demarcation. Delete that first.');
    await insertPlanned(sbu, pending);
    await load(true);
    return pending.length;
  }
  R.importText = importText; R.parseCsv = parseCsv;

  /* ---------- what the Marketing Led Revenue form uses ---------- */
  const mStart = month => month.slice(0, 7) + '-01';
  function mEnd(month) { const [y, m] = month.slice(0, 7).split('-').map(Number); const d = new Date(y, m, 0); return y + '-' + String(m).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  /* a draft or closed item is not in the form: to keep one going, extend its end date and set it active again */
  function validIn(rec, month) { return rec.status !== 'draft' && rec.status !== 'closed' && rec.start_date && rec.end_date && rec.start_date <= mEnd(month) && rec.end_date >= mStart(month); }
  /* An activity that runs in every zone cannot tell zones apart: its cost counts, but it does not mark any zone as active */
  const zoneKey = rec => { const z = zonesOf(rec); return z.length && z.length >= leaves(rec.sbu).length ? { zones: '', all: true } : { zones: z.join(';'), all: false }; };
  R.hasDemarc = hasDemarc;
  /* The unit the form compares: the lowest level of the brand's demarcation (ACCL: territory; a brand with zones: zone) */
  const PLURAL = { zone: 'zones', region: 'regions', area: 'areas', territory: 'territories' };
  R.unit = function (sbu) {
    const have = {}; (R.demarc || []).forEach(n => { if (n.sbu === sbu) have[n.level] = 1; });
    const one = ['territory', 'area', 'region', 'zone'].find(l => have[l]) || 'zone';
    return { one, many: PLURAL[one] };
  };
  R.linesFor = function (sbu, month) {
    const out = [];
    R.camps.filter(c => c.sbu === sbu && validIn(c, month)).forEach(c => out.push({ activity: c.name, kind: c.kind || 'Campaign', channel: c.channel || 'Other', spend: '', effort: '', months: '1', revenue: '', how: '', evidence: '',
      zones: zoneKey(c).zones, ref: c.id, reg: c.id, note: c.id + ' · ' + c.activity_type + ' · ' + c.start_date + ' to ' + c.end_date + (zoneKey(c).all ? ' · runs in every zone (does not separate zones)' : ''), budget: totalOf(c), spentBefore: spentBefore(c.id, month) }));
    R.offers.filter(c => c.sbu === sbu && validIn(c, month)).forEach(c => out.push({ activity: c.name, kind: 'Trade promotion', channel: 'Trade promotion', spend: '', effort: '', months: '1', revenue: '', how: '', evidence: '',
      zones: zoneKey(c).zones, ref: c.id, reg: c.id, note: c.id + ' · ' + c.kind + ' · ' + c.start_date + ' to ' + c.end_date + (zoneKey(c).all ? ' · runs in every zone (does not separate zones)' : ''), budget: totalOf(c), spentBefore: spentBefore(c.id, month) }));
    return out;
  };
  R.zoneRows = function (sbu, month) {
    const terr = sbu === 'ACCL' && window.ACCL_DATA && window.ACCL_DATA.terr ? window.ACCL_DATA.terr[month] || null : null;
    return leaves(sbu).map(l => {
      const nm = leafName(sbu, l), hit = terr ? (terr[l.name] || terr[nm]) : null;
      return { zone: nm, base: hit ? hit[0] : '', actual: hit ? hit[1] : '', active: false };
    });
  };
  R.budgetInfo = function (id, month) {
    const rec = R.camps.concat(R.offers).find(x => x.id === id); if (!rec) return null;
    return { budget: totalOf(rec), spent: spentBefore(id, month) };
  };
  R.load = load;
  const totalOf = rec => (rec.budgets || []).reduce((a, b) => a + num(b.amount), 0);

  /* ---------- shared pieces of the pages ---------- */
  function head(eyebrow, title, desc, actions) {
    const l = mySbus();
    const sel = l.length > 1 ? `<select id="regSbu" class="btn">${l.map(s => `<option value="${esc(s)}"${s === curSbu() ? ' selected' : ''}>${esc(sbuName(s))}</option>`).join('')}</select>` : '';
    return pageHead(eyebrow, title, desc, sel + (actions || ''));
  }
  function guard(view, title) {
    if (!on()) return pageHead('Brand', title, '', '') + emptyState('chart', 'Sign in to use the registers', 'This page works with the shared database.');
    if (ensureLoaded(view)) return pageHead('Brand', title, '', '') + '<p class="muted">Loading…</p>';
    if (R.err) return pageHead('Brand', title, '', '') + emptyState('alert', 'Could not load', R.err);
    if (!curSbu()) return pageHead('Brand', title, '', '') + emptyState('lock', 'No brand is assigned to you', 'Ask the System Admin to give you your brand in the coverage list. You see only the brands you are authorised for.');
    return '';
  }
  const idCell = id => `<span class="mono small">${esc(id)}</span>`;
  const by = r => `<div class="small">${esc(r.created_by_name || '—')}</div><div class="cell-sub">${r.created_at ? esc(fmtDate(String(r.created_at).slice(0, 10))) : ''}</div>`;

  /* ---------- Demarcation Register ---------- */
  function renderDemarc() {
    const g = guard('demarc', 'Demarcation Register'); if (g) return g;
    const sbu = curSbu(), ns = nodes(sbu), edit = canEdit(sbu), top = topLevel(sbu);
    const q = (F('demarc.q') || '').toLowerCase(), lv = F('demarc.level');
    const list = ns.filter(n => (!lv || n.level === lv) && (!q || (n.id + ' ' + pathOf(sbu, n).join(' ')).toLowerCase().indexOf(q) !== -1))
      .sort((a, b) => pathOf(sbu, a).join('|').localeCompare(pathOf(sbu, b).join('|')));
    const counts = LEVELS.concat(['single']).map(l => [l, ns.filter(n => n.level === l).length]).filter(x => x[1]);
    const rows = list.slice(0, 400).map(n => `<tr><td>${idCell(n.id)}</td><td>${badge(LEVEL_LABEL[n.level], n.level === top ? 'info' : 'neutral')}</td><td><div class="cell-title">${esc(n.name)}</div></td>
      <td class="small muted">${esc(pathOf(sbu, n).slice(0, -1).join(' › ') || '—')}</td><td>${by(n)}</td>
      <td class="right">${edit ? iconBtn('reg-del-demarc', n.id, 'trash', 'Delete', 'danger-hover') : ''}</td></tr>`).join('');
    const actions = edit ? `<button type="button" class="btn" data-action="reg-single">${icon('target', 15)}<span>Single Point of Demarcation</span></button>
      <label class="btn" style="cursor:pointer">${icon('plus', 15)}<span>Import CSV</span><input type="file" id="regCsv" accept=".csv,text/csv" style="display:none"></label>
      <button type="button" class="btn" data-action="reg-csv-template">${icon('download', 15)}<span>CSV template</span></button>
      ${addBtn('reg-add-demarc', 'Add demarcation')}` : '';
    return head('Brand', 'Demarcation Register', 'Give the demarcation of your sales and marketing, from the highest level of your brand. If the brand covers the whole country, use the Single Point of Demarcation. IDs are created automatically.', actions) + `
      <div class="stat-grid">
        ${statCard('Brand', sbuName(sbu), ns.length ? 'Highest demarcation: ' + (LEVEL_LABEL[top] || '—') : 'Not set up yet', ns.length ? 'tone-success' : 'tone-warning')}
        ${statCard('Demarcations', String(ns.length), counts.map(c => c[1] + ' ' + (c[1] > 1 && c[0] !== 'single' ? { territory: 'territories', area: 'areas', region: 'regions', zone: 'zones' }[c[0]] : LEVEL_LABEL[c[0]].toLowerCase())).join(' · ') || 'None')}
        ${statCard('Used for', 'Campaign and offer budgets', 'and the comparison of places with and without marketing in Marketing Led Revenue')}
      </div>
      ${!ns.length ? `<div class="callout mt-16">${icon('alert', 18)}<div><b>Start here.</b> Marketing Led Revenue cannot be submitted until this brand has a demarcation. ${edit ? 'Import a CSV (columns: zone, region, area, territory, any of them), add one by one, or choose the Single Point of Demarcation.' : ''}
        ${edit && window.ACCL_DATA && sbu === 'ACCL' ? `<div style="margin-top:6px"><button type="button" class="btn sm" data-action="reg-demo-demarc">Load the ACCL demarcation (demo: 4 regions, 13 areas, 116 territories)</button></div>` : ''}</div></div>` : ''}
      <div class="toolbar mt-16">${searchInput('demarc.q', 'Search ID or name…')}${filterSelect('demarc.level', counts.map(c => ({ value: c[0], label: LEVEL_LABEL[c[0]] })), 'All levels')}</div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>ID</th><th>Level</th><th>Name</th><th>Under</th><th>Registered by</th><th class="right">Actions</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="6">${emptyState('target', 'No demarcation yet', 'Import a CSV or add the first demarcation.')}</td></tr>`}</tbody></table></div>
      ${list.length > 400 ? `<p class="small muted">Showing the first 400 of ${list.length}. Use the search box.</p>` : ''}`;
  }
  function addDemarcForm() {
    const sbu = curSbu();
    openFormModal({ title: 'Add demarcation', subtitle: 'Fill from the highest level down. Missing levels above are created for you. At least one level.',
      fields: [{ name: 'zone', label: 'Zone', type: 'text' }, { name: 'region', label: 'Region', type: 'text' }, { name: 'area', label: 'Area', type: 'text' }, { name: 'territory', label: 'Territory', type: 'text' }],
      values: {}, submitLabel: 'Add',
      onSubmit(v) {
        const parts = LEVELS.filter(l => (v[l] || '').trim()).map(l => ({ level: l, name: v[l].trim() }));
        if (!parts.length) { toast('Fill at least one level.', 'warning'); return false; }
        if (nodes(sbu).some(n => n.level === 'single')) { toast('This brand is a Single Point of Demarcation. Delete that first.', 'warning'); return false; }
        const pending = []; ensurePath(sbu, parts, pending);
        if (!pending.length) { toast('That demarcation already exists.', 'warning'); return false; }
        insertPlanned(sbu, pending).then(() => load(true)).then(() => { toast(pending.length + ' demarcation(s) added.', 'success'); renderView(); }).catch(e => toast(emsg(e), 'danger'));
      } });
  }
  async function setSingle() {
    const sbu = curSbu();
    if (nodes(sbu).length) { toast(nodes(sbu).some(n => n.level === 'single') ? 'Already set.' : 'This brand already has demarcations. Delete them first to use a single point.', 'warning'); return; }
    const r = await cloud.sb.from('mlr_demarc').insert([{ sbu, level: 'single', name: SINGLE, parent_id: null }]).select();
    if (r.error) { toast(emsg(r.error), 'danger'); return; }
    await load(true); toast('Single Point of Demarcation registered.', 'success'); renderView();
  }
  function usedBy(sbu, ids) {
    return R.camps.concat(R.offers).filter(r => r.sbu === sbu && (r.budgets || []).some(b => ids.indexOf(b.demarc_id) !== -1 && num(b.amount) > 0));
  }
  function delDemarc(id) {
    const sbu = curSbu(), n = byId(sbu, id); if (!n) return;
    const all = []; const walk = x => { all.push(x.id); kids(sbu, x.id).forEach(walk); }; walk(n);
    const used = usedBy(sbu, all);
    if (used.length) { toast('Cannot delete: ' + used.map(u => u.id).slice(0, 3).join(', ') + ' have budget on it.', 'warning'); return; }
    askDelete('demarcation' + (all.length > 1 ? ' with ' + (all.length - 1) + ' below it' : ''), n.name, async () => {
      for (const x of all.slice().reverse()) { const r = await cloud.sb.from('mlr_demarc').delete().eq('id', x); if (r.error) { toast(emsg(r.error), 'danger'); break; } }
      await load(true); renderView();
    });
  }

  /* ---------- Campaign Register and Offer Register (same shape) ---------- */
  function budgetTable(sbu, rec) {
    const ns = nodes(sbu), top = topLevel(sbu);
    const have = {}; (rec.budgets || []).forEach(b => { have[b.demarc_id] = b.amount; });
    const showAll = ns.some(n => have[n.id] != null && n.level !== top);
    const rows = ns.slice().sort((a, b) => pathOf(sbu, a).join('|').localeCompare(pathOf(sbu, b).join('|'))).map(n => {
      const isTop = n.level === top || n.level === 'single';
      return `<tr class="regb-row" data-level="${n.level}" data-top="${isTop ? 1 : 0}" data-text="${esc(pathOf(sbu, n).join(' ').toLowerCase())}"${isTop || showAll || have[n.id] != null ? '' : ' style="display:none"'}>
        <td>${badge(LEVEL_LABEL[n.level], isTop ? 'info' : 'neutral')}</td><td>${esc(pathOf(sbu, n).join(' › '))}</td>
        <td><input type="number" class="regb" data-id="${esc(n.id)}" min="0" step="1" value="${have[n.id] != null ? esc(have[n.id]) : ''}" placeholder="0" style="width:140px"></td></tr>`;
    }).join('');
    return `<div class="field full" style="grid-column:1/-1"><label>Budget by demarcation (BDT) <span class="muted small">— give at least the highest demarcation (${esc(LEVEL_LABEL[top] || '')}); lower levels optional</span></label>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:4px 0">
        <input type="text" id="regbQ" placeholder="Filter…" style="max-width:200px">
        ${top !== 'single' && ns.length > 1 ? `<label class="check-field"><input type="checkbox" id="regbAll"${showAll ? ' checked' : ''}><span class="small">Show lower levels</span></label>` : ''}
        <b id="regbTot" style="margin-left:auto"></b></div>
      <div style="max-height:260px;overflow:auto;border:1px solid var(--line,#e5e7eb);border-radius:8px"><table class="data-table"><tbody>${rows}</tbody></table></div></div>`;
  }
  function recForm(kind, rec) {
    const sbu = curSbu(), isCamp = kind === 'camp', o = rec || {};
    if (!hasDemarc(sbu)) { toast('Set up the Demarcation Register for this brand first.', 'warning'); return; }
    const f = (label, ctl, full) => `<div class="field"${full ? ' style="grid-column:1/-1"' : ''}><label>${label}</label>${ctl}</div>`;
    const sel = (name, list, cur, ph) => `<select name="${name}"><option value="">${esc(ph)}</option>${list.map(x => `<option value="${esc(x.v)}"${x.v === cur ? ' selected' : ''}>${esc(x.l)}</option>`).join('')}</select>`;
    const statusList = isCamp ? Object.keys(CAMPAIGN_STATUS).map(k => ({ v: k, l: CAMPAIGN_STATUS[k].label })) : Object.keys(STATUS_OFFER).map(k => ({ v: k, l: STATUS_OFFER[k] }));
    const root = $('#modalRoot');
    root.innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true" style="width:min(820px,100%)">
      <div class="modal-head"><div><h2>${rec ? 'Edit' : 'Add'} ${isCamp ? 'marketing campaign / activity' : 'commission / trade offer / offer'}</h2>
        <p>${esc(sbuName(sbu))}${rec ? ' · ' + esc(rec.id) : ' · the ID and who registered it are added automatically'}</p></div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <form id="regForm" novalidate><div class="modal-body" style="overflow:auto;max-height:calc(92vh - 150px)"><div class="form-grid">
        ${f('Name *', `<input type="text" name="name" maxlength="140" value="${esc(o.name || '')}">`, true)}
        ${isCamp ? f('Type of activity *', sel('activity_type', TYPES.map(x => ({ v: x, l: x })), o.activity_type, 'Choose…')) : f('Kind *', sel('kind', OFFER_KINDS.map(x => ({ v: x, l: x })), o.kind, 'Choose…'))}
        ${f('Status', sel('status', statusList, o.status || 'active', ''))}
        ${f('Start date *', `<input type="date" name="start_date" value="${esc(o.start_date || '')}">`)}
        ${f('End date *', `<input type="date" name="end_date" value="${esc(o.end_date || '')}">`)}
        ${isCamp ? f('KPI it moves', sel('kpi', kpiList().map(x => ({ v: x, l: x })), o.kpi, 'Choose from the MMS KPIs…'), true) : f('Rate / terms (e.g. Tk 4 a bag)', `<input type="text" name="terms" maxlength="200" value="${esc(o.terms || '')}">`, true)}
        ${isCamp ? `<div class="field"><label class="check-field"><input type="checkbox" name="readout"${o.readout ? ' checked' : ''}><span>Post-campaign readout completed</span></label></div>` : ''}
        ${f('Notes', `<textarea name="notes" rows="2" maxlength="1000">${esc(o.notes || '')}</textarea>`, true)}
        ${budgetTable(sbu, o)}
      </div></div>
      <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${rec ? 'Save changes' : 'Register'}</button></div></form></div></div>`;
    document.body.classList.add('modal-open');
    modalState = { fields: [], onCancel: null };
    const form = $('#regForm'), tot = () => { let t = 0; $$('.regb', form).forEach(i => { t += num(i.value); }); $('#regbTot', form).textContent = 'Total budget: ' + fmt(t) + ' BDT'; };
    const filter = () => {
      const q = ($('#regbQ', form).value || '').toLowerCase(), all = $('#regbAll', form) ? $('#regbAll', form).checked : true;
      $$('.regb-row', form).forEach(r => { const has = num(r.querySelector('.regb').value) > 0; r.style.display = ((all || r.dataset.top === '1' || has) && (!q || r.dataset.text.indexOf(q) !== -1)) ? '' : 'none'; });
    };
    form.addEventListener('input', e => { if (e.target.id === 'regbQ') filter(); tot(); });
    form.addEventListener('change', e => { if (e.target.id === 'regbAll') filter(); });
    tot(); filter();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const v = n => (form.elements.namedItem(n) || {}).value || '';
      const budgets = $$('.regb', form).filter(i => num(i.value) > 0).map(i => ({ demarc_id: i.dataset.id, amount: num(i.value) }));
      let bad = '';
      if (!v('name').trim()) bad = 'Give it a name.';
      else if (isCamp && !v('activity_type')) bad = 'Choose the type of activity.';
      else if (!isCamp && !v('kind')) bad = 'Choose the kind.';
      else if (!v('start_date') || !v('end_date')) bad = 'Give the start and end date.';
      else if (v('end_date') < v('start_date')) bad = 'The end date is before the start date.';
      else if (!budgets.length) bad = 'Enter a budget for at least one demarcation (the highest level is enough).';
      else {
        const ids = budgets.map(b => b.demarc_id);
        for (const b of budgets) { let p = byId(sbu, b.demarc_id), g = 0; while (p && p.parent_id && g++ < 8) { p = byId(sbu, p.parent_id); if (p && ids.indexOf(p.id) !== -1) { bad = 'Budget is given on “' + byId(sbu, b.demarc_id).name + '” and on “' + p.name + '” above it. Keep one of them.'; break; } } if (bad) break; }
      }
      if (bad) { toast(bad, 'warning'); return; }
      const row = isCamp ? { name: v('name').trim(), activity_type: v('activity_type'), channel: TYPE_CHANNEL[v('activity_type')] || 'Other', kind: v('activity_type') === 'OOH' ? 'Brand asset / launch' : 'Campaign',
          status: v('status') || 'active', start_date: v('start_date'), end_date: v('end_date'), kpi: v('kpi'), readout: !!form.elements.namedItem('readout').checked, notes: v('notes').trim(), budgets }
        : { name: v('name').trim(), kind: v('kind'), terms: v('terms').trim(), status: v('status') || 'active', start_date: v('start_date'), end_date: v('end_date'), notes: v('notes').trim(), budgets };
      const t = isCamp ? 'mlr_campaigns' : 'mlr_offers';
      const res = rec ? await cloud.sb.from(t).update(row).eq('id', rec.id) : await cloud.sb.from(t).insert([Object.assign({ sbu }, row)]);
      if (res.error) { toast(emsg(res.error), 'danger'); return; }
      closeModal(); await load(true);
      toast((rec ? 'Saved ' : 'Registered ') + (res.data && res.data[0] ? res.data[0].id : '') + '.', 'success'); renderView();
    });
  }
  function recPage(kind) {
    const isCamp = kind === 'camp', view = isCamp ? 'campaigns' : 'offers', title = isCamp ? 'Campaign Register' : 'Commission / Trade Offer / Offer';
    const g = guard(view, title); if (g) return g;
    const sbu = curSbu(), edit = canEdit(sbu), month = M.reportMonthIso ? M.reportMonthIso() : '';
    const all = (isCamp ? R.camps : R.offers).filter(r => r.sbu === sbu);
    const q = (F(view + '.q') || '').toLowerCase(), f1 = F(view + '.t'), f2 = F(view + '.s');
    const list = all.filter(r => (!f1 || (isCamp ? r.activity_type : r.kind) === f1) && (!f2 || r.status === f2) && (!q || [r.id, r.name, r.notes, r.kpi, r.terms].join(' ').toLowerCase().indexOf(q) !== -1))
      .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
    const today = new Date().toISOString().slice(0, 10);
    const rows = list.map(r => {
      const st = isCamp ? CAMPAIGN_STATUS[r.status] || { label: r.status, tone: 'neutral' } : { label: STATUS_OFFER[r.status] || r.status, tone: r.status === 'active' ? 'success' : 'neutral' };
      const where = (r.budgets || []).filter(b => num(b.amount) > 0).map(b => { const n = byId(sbu, b.demarc_id); return n ? `${esc(n.name)} <span class="muted">${fmt(b.amount)}</span>` : ''; }).join(' · ');
      return `<tr><td>${idCell(r.id)}</td><td><div class="cell-title">${esc(r.name)}</div>${r.notes ? `<div class="cell-sub">${esc(truncate(r.notes, 70))}</div>` : ''}${!isCamp && r.terms ? `<div class="cell-sub">${esc(r.terms)}</div>` : ''}</td>
        <td>${badge(isCamp ? r.activity_type : r.kind, 'info')}</td><td class="small">${where || '—'}</td><td class="right nowrap">${fmt(totalOf(r))}</td>
        <td class="small nowrap">${esc(fmtDate(r.start_date))} → ${esc(fmtDate(r.end_date))}${r.start_date <= today && r.end_date >= today ? ' ' + badge('running', 'success') : ''}</td>
        ${isCamp ? `<td class="small">${esc(r.kpi || '—')}</td>` : ''}<td>${badge(st.label, st.tone)}</td><td>${by(r)}</td>
        <td class="right nowrap">${edit ? iconBtn('reg-edit-' + kind, r.id, 'edit', 'Edit') + iconBtn('reg-del-' + kind, r.id, 'trash', 'Delete', 'danger-hover') : ''}</td></tr>`;
    }).join('');
    const running = all.filter(r => r.status !== 'draft' && r.start_date <= today && r.end_date >= today).length;
    const actions = edit ? (window.ACCL_DATA && sbu === 'ACCL' ? `<button type="button" class="btn" data-action="reg-demo-${kind}">${icon('sparkle', 15)}<span>Load ACCL demo ${isCamp ? 'campaigns' : 'offers'}</span></button>` : '') + addBtn('reg-add-' + kind, isCamp ? 'Add campaign / activity' : 'Add offer') : '';
    return head('Brand', title, isCamp
      ? 'Register every marketing campaign or activity running this month, or started in an earlier month and still valid. The ID is created automatically and the budget is given by demarcation. The Marketing Led Revenue form picks them up in the months they are valid.'
      : 'Register every commission, trade offer or offer. The ID is created automatically; choose the demarcation it runs in and give its budget. These are kept apart from campaigns. The Marketing Led Revenue form picks them up in the months they are valid.', actions) + `
      <div class="stat-grid">
        ${statCard('Registered', String(all.length), 'for ' + sbuName(sbu))}
        ${statCard('Running today', String(running), 'valid today')}
        ${statCard('Total budget', fmt(all.reduce((a, r) => a + totalOf(r), 0)) + ' BDT', 'all records')}
      </div>
      <div class="toolbar mt-16">${searchInput(view + '.q', 'Search ID, name…')}${filterSelect(view + '.t', (isCamp ? TYPES : OFFER_KINDS).map(x => ({ value: x, label: x })), isCamp ? 'All types' : 'All kinds')}${filterSelect(view + '.s', Object.keys(isCamp ? CAMPAIGN_STATUS : STATUS_OFFER).map(k => ({ value: k, label: isCamp ? CAMPAIGN_STATUS[k].label : STATUS_OFFER[k] })), 'All statuses')}</div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>ID</th><th>Name</th><th>${isCamp ? 'Type' : 'Kind'}</th><th>Demarcation and budget (BDT)</th><th class="right">Budget</th><th>Valid</th>${isCamp ? '<th>KPI</th>' : ''}<th>Status</th><th>Registered by</th><th class="right">Actions</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="${isCamp ? 10 : 9}">${emptyState('send', 'Nothing registered yet', hasDemarc(sbu) ? 'Add the first one.' : 'Set up the Demarcation Register first.')}</td></tr>`}</tbody></table></div>`;
  }
  function delRec(kind, id) {
    const t = kind === 'camp' ? 'mlr_campaigns' : 'mlr_offers', rec = (kind === 'camp' ? R.camps : R.offers).find(x => x.id === id); if (!rec) return;
    if (spentBefore(id, '9999-12-01') > 0) { toast('Expenses were already reported on ' + id + '. Close it instead of deleting.', 'warning'); return; }
    askDelete(kind === 'camp' ? 'campaign' : 'offer', rec.name, async () => { const r = await cloud.sb.from(t).delete().eq('id', id); if (r.error) { toast(emsg(r.error), 'danger'); return; } await load(true); renderView(); });
  }

  /* ---------- demo plans for ACCL ---------- */
  async function demoCamps() {
    const sbu = 'ACCL', fail = !hasDemarc(sbu); if (fail) { toast('Load the ACCL demarcation first.', 'warning'); return; }
    const reg = n => nodes(sbu).find(x => x.level === 'region' && x.name === n);
    const area = n => nodes(sbu).find(x => x.level === 'area' && x.name === n);
    const bud = (list, per) => list.filter(Boolean).map(n => ({ demarc_id: n.id, amount: per }));
    const rows = [
      { name: 'Digital campaign, online newspaper and sponsorship', activity_type: 'Digital', start_date: '2026-07-01', end_date: '2027-06-30', budgets: bud(['Dhaka', 'Khulna', 'Bogura', 'Mymensingh'].map(reg), 7900000), notes: 'Demo. Budget 2026-27: 31.67M split evenly for the demo.' },
      { name: 'Billboards 2026-27', activity_type: 'OOH', start_date: '2026-10-01', end_date: '2027-09-30', budgets: bud(['Khulna', 'Bogura'].map(reg), 6000000), notes: 'Demo. Replace budgets and regions with the real ones.' },
      { name: 'Mason program', activity_type: 'BTL', start_date: '2026-10-01', end_date: '2027-01-31', budgets: bud(['Mymensingh'].map(reg), 1500000), notes: 'Demo.' },
      { name: 'TV and radio burst', activity_type: 'ATL', start_date: '2026-11-15', end_date: '2026-12-15', budgets: bud(['Dhaka'].map(reg), 4000000), notes: 'Demo.' }
    ].map(r => Object.assign({ sbu, channel: TYPE_CHANNEL[r.activity_type], kind: r.activity_type === 'OOH' ? 'Brand asset / launch' : 'Campaign', status: 'active', kpi: kpiList()[0] || '', readout: false }, r));
    const r = await cloud.sb.from('mlr_campaigns').insert(rows.filter(x => x.budgets.length));
    if (r.error) { toast(emsg(r.error), 'danger'); return; }
    await load(true); toast('Demo campaigns registered.', 'success'); renderView();
  }
  async function demoOffers() {
    const sbu = 'ACCL'; if (!hasDemarc(sbu)) { toast('Load the ACCL demarcation first.', 'warning'); return; }
    const t = nodes(sbu).filter(x => x.level === 'territory'), A = n => nodes(sbu).find(x => x.level === 'area' && x.name === n);
    const names2 = ['Mirpur-1', 'Mirpur-2', 'Savar-1', 'Savar-2', 'Manikgonj'], terr = n => t.find(x => x.name === n);
    const s1 = ['Dhaka South'].map(A).filter(Boolean), s2 = names2.map(terr).filter(Boolean);
    const rows = [
      { name: 'Trade Offer Scheme-1 (Dhaka South)', kind: 'Trade offer', terms: 'Tk 4 a bag', start_date: '2026-11-16', end_date: '2026-11-30', budgets: s1.map(n => ({ demarc_id: n.id, amount: 716152 })), notes: 'Demo: the Dhaka South area stands for the Scheme-1 territories.' },
      { name: 'Trade Offer Scheme-2 (Mirpur, Savar, Manikganj)', kind: 'Trade offer', terms: 'Tk 6 a bag', start_date: '2026-11-10', end_date: '2026-11-30', budgets: s2.map(n => ({ demarc_id: n.id, amount: 100000 })), notes: 'Demo.' }
    ].map(r => Object.assign({ sbu, status: 'active' }, r));
    const r = await cloud.sb.from('mlr_offers').insert(rows.filter(x => x.budgets.length));
    if (r.error) { toast(emsg(r.error), 'danger'); return; }
    await load(true); toast('Demo offers registered.', 'success'); renderView();
  }

  /* ---------- wiring ---------- */
  VIEWS.demarc = { title: 'Demarcation Register', render: renderDemarc };
  VIEWS.campaigns = { title: 'Campaign Register', render: () => recPage('camp') };
  VIEWS.offers = { title: 'Commission / Trade Offer / Offer', render: () => recPage('offer') };
  FN_SECTIONS.brand = [['gateway', 'Brand Custodian Gateway', 'building'], ['demarc', 'Demarcation Register', 'target'], ['campaigns', 'Campaign Register', 'send'], ['offers', 'Commission / Trade Offer / Offer', 'flag']];
  if (typeof buildNav === 'function') try { buildNav(); } catch (e) { /* later */ }

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="reg-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action, id = el.dataset.id;
    if (a === 'reg-single') setSingle();
    else if (a === 'reg-add-demarc') addDemarcForm();
    else if (a === 'reg-del-demarc') delDemarc(id);
    else if (a === 'reg-csv-template') { const b = new Blob(['region,area,territory\nDhaka,Dhaka North,Mirpur-1\nDhaka,Dhaka North,Savar-1\n'], { type: 'text/csv' }); const u = URL.createObjectURL(b), x = document.createElement('a'); x.href = u; x.download = 'demarcation_template.csv'; x.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
    else if (a === 'reg-demo-demarc') { const rows = ['region,area,territory'].concat(window.ACCL_DATA.demarc.map(d => [d.region, d.area, d.territory].join(','))).join('\n'); importText('ACCL', rows).then(n => { toast(n + ' demarcations registered.', 'success'); renderView(); }).catch(er => toast(emsg(er), 'danger')); }
    else if (a === 'reg-add-camp') recForm('camp', null);
    else if (a === 'reg-add-offer') recForm('offer', null);
    else if (a === 'reg-edit-camp') recForm('camp', R.camps.find(x => x.id === id));
    else if (a === 'reg-edit-offer') recForm('offer', R.offers.find(x => x.id === id));
    else if (a === 'reg-del-camp') delRec('camp', id);
    else if (a === 'reg-del-offer') delRec('offer', id);
    else if (a === 'reg-demo-camp') demoCamps();
    else if (a === 'reg-demo-offer') demoOffers();
  }, true);
  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'regSbu') { R.cur = e.target.value; renderView(); }
    if (e.target && e.target.id === 'regCsv' && e.target.files && e.target.files[0]) {
      const f = e.target.files[0], rd = new FileReader();
      rd.onload = () => importText(curSbu(), rd.result).then(n => { toast(n ? n + ' demarcations registered.' : 'Nothing new: every row already exists.', n ? 'success' : 'info'); renderView(); }).catch(er => toast(emsg(er), 'danger'));
      rd.readAsText(f); e.target.value = '';
    }
  });
})();
