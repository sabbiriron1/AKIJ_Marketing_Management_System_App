/* =========================================================================
   MAYA — Marketing Assistant for Your Activities. Loaded after the main app
   script (and mlr.js). Pure rule-based logic: no AI model, no API calls for
   understanding. She helps people find pages in the MMS, gives first-time
   users a guide, assists with today's activities, and sends problem reports
   to the System Admin (Supabase table maya_reports — supabase/maya.sql — when
   signed in; otherwise kept in this browser with an e-mail option).
   ========================================================================= */
(function () {
  'use strict';
  if (window.MAYA) return;
  const LS = 'maya_v1:';
  const TARGET_MIN = 8, TARGET_MAX = 10;   /* hours per working day, as on My Tasks */

  /* ---------------- tiny helpers ---------------- */
  const qs = (s, r) => (r || document).querySelector(s);
  const qsa = (s, r) => Array.from((r || document).querySelectorAll(s));
  const has = n => typeof window[n] === 'function';
  const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lsGet = (k, d) => { try { const v = localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => has('todayISO') ? todayISO() : iso(new Date());
  const parseD = s => has('parseLocalDate') ? parseLocalDate(s) : new Date(s + 'T00:00:00');
  const fmtD = s => has('fmtDate') ? fmtDate(s) : s;
  const dayName = s => parseD(s).toLocaleDateString('en-GB', { weekday: 'long' });
  const plural = (n, w, many) => n + ' ' + (n === 1 ? w : (many || w + 's'));

  const appState = () => (typeof state !== 'undefined' ? state : null);
  const cloudObj = () => (typeof cloud !== 'undefined' ? cloud : null);
  const signedIn = () => has('cloudSignedIn') && cloudSignedIn();
  const needsSignIn = () => has('cloudOn') && cloudOn() && !signedIn();
  const guest = () => has('isGuest') && isGuest();
  const admin = () => (signedIn() ? has('isAdmin') && isAdmin() : true);
  function meName() {
    const c = cloudObj();
    if (signedIn() && c.me) return String(c.me.name || '').split(' (')[0];
    const s = appState();
    return (s && s.profile && s.profile.name) ? String(s.profile.name).split(' (')[0] : '';
  }
  const firstName = () => meName().split(' ')[0] || '';
  const viewTitle = v => (typeof VIEWS !== 'undefined' && VIEWS[v]) ? VIEWS[v].title : v;
  const viewExists = v => typeof VIEWS !== 'undefined' && !!VIEWS[v];
  const allowed = v => viewExists(v) && (!has('navVisible') || navVisible(v)) && (!has('viewAllowed') || viewAllowed(v));
  function go(view) { closePanelOnMobile(); if (has('goto')) goto(view); else location.hash = '#/' + view; }
  function clickAfter(sel, ms) { setTimeout(() => { const b = qs(sel); if (b) b.click(); }, ms || 350); }
  function workingDay(ds) { return has('isWorkingDay') ? isWorkingDay(parseD(ds)) : [5, 6].indexOf(parseD(ds).getDay()) === -1; }
  function holidayOn(ds) { const s = appState(); return ((s && s.holidays) || []).find(h => h.date === ds) || null; }
  function addDays(ds, n) { const d = parseD(ds); d.setDate(d.getDate() + n); return iso(d); }
  function nextWorking(ds) { let x = addDays(ds, 1), g = 0; while (!workingDay(x) && g++ < 40) x = addDays(x, 1); return x; }

  /* =====================================================================
     1. Avatar — an animated SVG character in a round window, with poses:
        idle · talk · wave · think · point · happy · concern · listen
     ===================================================================== */
  let avUid = 0;
  function avatarSVG() {
    const u = 'mv' + (++avUid);
    return `<svg class="maya-av" data-pose="idle" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="${u}bg" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#8fd3e0"/><stop offset=".55" stop-color="#5aa6c2"/><stop offset="1" stop-color="#3f7fa6"/></radialGradient>
    <linearGradient id="${u}hair" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1a12"/><stop offset=".7" stop-color="#3d2416"/><stop offset="1" stop-color="#7a4a26"/></linearGradient>
    <linearGradient id="${u}suit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26355c"/><stop offset="1" stop-color="#18223d"/></linearGradient>
    <clipPath id="${u}clip"><circle cx="100" cy="100" r="100"/></clipPath>
  </defs>
  <g clip-path="url(#${u}clip)">
    <rect width="200" height="200" fill="url(#${u}bg)"/>
    <g class="m-bokeh" fill="#e8fbff">
      <circle cx="30" cy="40" r="9" opacity=".25"/><circle cx="170" cy="30" r="12" opacity=".2"/>
      <circle cx="178" cy="110" r="7" opacity=".3"/><circle cx="22" cy="120" r="6" opacity=".25"/><circle cx="150" cy="70" r="3" opacity=".5"/>
    </g>
    <circle class="m-ring" cx="100" cy="100" r="84" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2" stroke-dasharray="60 18 8 18"/>
    <g class="m-body">
      <path d="M100 38C70 38 54 60 54 92c0 20-8 32-4 50 3 16-6 24 4 36h92c10-12 1-20 4-36 4-18-4-30-4-50 0-32-16-54-46-54z" fill="url(#${u}hair)"/>
      <path d="M90 118v32q10 8 20 0v-32z" fill="#d9a07c"/>
      <path d="M34 200c2-30 22-44 46-50l20 18 20-18c24 6 44 20 46 50z" fill="url(#${u}suit)"/>
      <path d="M80 150l20 18 20-18-4 50H84z" fill="#f7f2ea"/>
      <path d="M86 152l14 16 14-16" fill="none" stroke="#e2d9cc" stroke-width="2"/>
      <path d="M80 150l-6 22 16 10M120 150l6 22-16 10" fill="none" stroke="#111a30" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="132" cy="184" r="3.2" fill="#c9cfd8" stroke="#8a93a3" stroke-width=".8"/>
      <g class="m-head">
        <ellipse cx="71" cy="96" rx="4.5" ry="7" fill="#e4ab88"/><ellipse cx="129" cy="96" rx="4.5" ry="7" fill="#e4ab88"/>
        <ellipse cx="100" cy="92" rx="29" ry="35" fill="#eab896"/>
        <circle cx="84" cy="101" r="5.5" fill="#f08c86" opacity=".32"/><circle cx="116" cy="101" r="5.5" fill="#f08c86" opacity=".32"/>
        <g class="m-brows" fill="none" stroke="#3a2418" stroke-width="2.3" stroke-linecap="round">
          <path class="m-brow-l" d="M83 81q6-5 13-1"/><path class="m-brow-r" d="M104 80q7-4 13 1"/>
        </g>
        <g class="m-eyes">
          <g class="m-eye"><ellipse cx="90" cy="89" rx="5.4" ry="3.8" fill="#fff"/><g class="m-iris"><circle cx="90" cy="89" r="3.1" fill="#6b3a1e"/><circle cx="90" cy="89" r="1.5" fill="#1a0d07"/><circle cx="91.2" cy="87.8" r=".9" fill="#fff"/></g>
            <path d="M84 88q6-5.5 12 0" fill="none" stroke="#1d110b" stroke-width="1.6" stroke-linecap="round"/></g>
          <g class="m-eye"><ellipse cx="110" cy="89" rx="5.4" ry="3.8" fill="#fff"/><g class="m-iris"><circle cx="110" cy="89" r="3.1" fill="#6b3a1e"/><circle cx="110" cy="89" r="1.5" fill="#1a0d07"/><circle cx="111.2" cy="87.8" r=".9" fill="#fff"/></g>
            <path d="M104 88q6-5.5 12 0" fill="none" stroke="#1d110b" stroke-width="1.6" stroke-linecap="round"/></g>
        </g>
        <g class="m-eyes-happy" fill="none" stroke="#1d110b" stroke-width="2" stroke-linecap="round"><path d="M85 90q5-5 10 0"/><path d="M105 90q5-5 10 0"/></g>
        <path d="M100 92q-2.5 7 1 10" fill="none" stroke="#c98d6c" stroke-width="1.5" stroke-linecap="round"/>
        <g class="m-mouth">
          <path class="mo-smile" d="M91 107q9 11 18 0q-9 4-18 0z" fill="#fff" stroke="#c45c66" stroke-width="1.7" stroke-linejoin="round"/>
          <ellipse class="mo-talk" cx="100" cy="109" rx="5" ry="3.4" fill="#7a2e35"/>
          <path class="mo-open" d="M90 106q10 16 20 0z" fill="#7a2e35"/><path class="mo-open" d="M91.5 106.5h17l-1 2.5h-15z" fill="#fff"/>
          <ellipse class="mo-o" cx="103" cy="109" rx="2.6" ry="2.4" fill="#7a2e35"/>
          <path class="mo-flat" d="M94 110q6-3 12 0" fill="none" stroke="#a84a55" stroke-width="2" stroke-linecap="round"/>
        </g>
        <path d="M100 46c-20 0-34 14-30 46 4-14 12-24 28-32 10 10 22 14 34 26 4-26-10-40-32-40z" fill="#2e1c13"/>
        <path d="M72 80c-8 20-6 44-12 60 10-8 14-28 16-44zM128 80c8 20 6 44 12 60-10-8-14-28-16-44z" fill="#34200f"/>
        <path d="M78 62c8-8 22-10 32-6M116 58c8 4 12 12 13 20" fill="none" stroke="#8a5a32" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>
        <path d="M70 86c0-40 60-40 60 0" fill="none" stroke="#2b2b2b" stroke-width="3.2" stroke-linecap="round"/>
        <rect x="125" y="86" width="9" height="17" rx="4.5" fill="#222"/>
        <path d="M131 101q-2 14-22 13" fill="none" stroke="#333" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="108" cy="114" r="2.8" fill="#111"/>
      </g>
      <g class="m-hand m-hand-wave">
        <path d="M30 200l-6-48 16-4 14 52z" fill="url(#${u}suit)"/>
        <g class="m-wave"><rect x="22" y="122" width="18" height="26" rx="8" fill="#eab896"/>
          <rect x="22" y="112" width="4.5" height="14" rx="2.2" fill="#eab896"/><rect x="27" y="109" width="4.5" height="16" rx="2.2" fill="#eab896"/>
          <rect x="32" y="110" width="4.5" height="15" rx="2.2" fill="#eab896"/><rect x="37" y="114" width="4.2" height="13" rx="2.1" fill="#eab896"/>
          <rect x="15" y="128" width="11" height="5" rx="2.5" transform="rotate(-30 20 130)" fill="#eab896"/></g>
      </g>
      <g class="m-hand m-hand-chin">
        <path d="M106 200l-2-62 18-2 10 64z" fill="url(#${u}suit)"/>
        <rect x="96" y="122" width="22" height="16" rx="7" fill="#e7b190"/><rect x="94" y="118" width="12" height="6" rx="3" fill="#e7b190"/>
      </g>
      <g class="m-hand m-hand-point">
        <path d="M170 200l6-50-16-4-14 52z" fill="url(#${u}suit)"/>
        <rect x="158" y="128" width="18" height="20" rx="7" fill="#eab896"/><rect x="167" y="104" width="5" height="28" rx="2.5" fill="#eab896"/>
      </g>
    </g>
    <g class="m-dots" fill="#fff"><circle cx="146" cy="58" r="3"/><circle cx="156" cy="46" r="4.2"/><circle cx="168" cy="32" r="5.6"/></g>
    <g class="m-spark" fill="#fff6c8">
      <path d="M38 52l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/><path d="M162 40l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><path d="M168 132l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>
    </g>
  </g>
</svg>`;
  }
  let poseTimer = null;
  function pose(p, holdMs) {
    qsa('.maya-av').forEach(s => s.setAttribute('data-pose', p));
    clearTimeout(poseTimer);
    if (p !== 'idle' && holdMs !== 0) poseTimer = setTimeout(() => pose('idle'), holdMs || 3800);
  }

  /* =====================================================================
     2. Styles
     ===================================================================== */
  const CSS = `
#toastRoot { bottom: 98px !important; }
.maya-launch { position: fixed; right: 20px; bottom: 20px; z-index: 90; width: 66px; height: 66px; border-radius: 50%; padding: 0; border: 3px solid #fff; cursor: pointer;
  background: #5aa6c2; box-shadow: 0 10px 28px rgba(15,35,80,.35), 0 0 0 0 rgba(90,166,194,.6); overflow: visible; transition: transform .2s ease; }
.maya-launch:hover { transform: translateY(-2px) scale(1.04); }
.maya-launch:focus-visible { outline: 3px solid var(--primary, #1d4ed8); outline-offset: 3px; }
.maya-launch .maya-av { width: 100%; height: 100%; border-radius: 50%; display: block; }
.maya-launch.pulse { animation: mPulse 2.2s ease-out infinite; }
.maya-launch .maya-badge { position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px; background: #e11d48; color: #fff;
  font: 700 11px/20px system-ui, sans-serif; text-align: center; border: 2px solid #fff; }
.maya-launch .maya-tag { position: absolute; left: 50%; bottom: -9px; transform: translateX(-50%); background: #18223d; color: #fff; font: 800 9.5px/1 system-ui, sans-serif;
  letter-spacing: .12em; padding: 3px 6px 3px 7px; border-radius: 8px; border: 1.5px solid #fff; }
.maya-launch[hidden], .maya-bubble[hidden], .maya-panel[hidden] { display: none !important; }
.maya-bubble { position: fixed; right: 96px; bottom: 34px; z-index: 90; max-width: 290px; background: var(--surface, #fff); color: var(--text, #0f172a);
  border: 1px solid var(--border, #e2e8f0); border-radius: 16px 16px 4px 16px; padding: 12px 34px 12px 14px; box-shadow: 0 12px 30px rgba(15,35,80,.22);
  font-size: 13.5px; line-height: 1.45; cursor: pointer; animation: mPop .35s cubic-bezier(.2,.9,.3,1.3); }
.maya-bubble b { color: var(--primary, #1d4ed8); }
.maya-bubble .mb-x { position: absolute; top: 6px; right: 6px; border: 0; background: none; color: var(--text-3, #5b6b82); font-size: 16px; cursor: pointer; padding: 2px 6px; }
.maya-panel { position: fixed; right: 20px; bottom: 100px; z-index: 95; width: 384px; height: min(600px, calc(100vh - 130px)); display: flex; flex-direction: column;
  background: var(--surface, #fff); color: var(--text, #0f172a); border: 1px solid var(--border, #e2e8f0); border-radius: 20px; overflow: hidden;
  box-shadow: 0 24px 60px rgba(15,35,80,.32); animation: mPop .28s cubic-bezier(.2,.9,.3,1.2); font-size: 14px; }
.maya-head { display: flex; align-items: center; gap: 11px; padding: 12px 12px 12px 14px; color: #fff;
  background: linear-gradient(120deg, #18223d 0%, #26406f 55%, #3f7fa6 100%); }
.maya-head .mh-av { width: 50px; height: 50px; border-radius: 50%; border: 2px solid rgba(255,255,255,.85); overflow: hidden; flex: none; box-shadow: 0 4px 12px rgba(0,0,0,.25); }
.maya-head .mh-av .maya-av { width: 100%; height: 100%; display: block; }
.maya-head .mh-t { flex: 1; min-width: 0; }
.maya-head .mh-n { font-weight: 800; letter-spacing: .14em; font-size: 15px; }
.maya-head .mh-s { font-size: 11.5px; opacity: .85; display: flex; align-items: center; gap: 6px; }
.maya-head .mh-s i { width: 7px; height: 7px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 0 3px rgba(74,222,128,.25); }
.maya-head button { border: 0; background: rgba(255,255,255,.12); color: #fff; width: 32px; height: 32px; border-radius: 10px; cursor: pointer; display: grid; place-items: center; }
.maya-head button:hover { background: rgba(255,255,255,.24); }
.maya-log { flex: 1; overflow-y: auto; padding: 14px 12px 6px; display: flex; flex-direction: column; gap: 10px; background: var(--surface-2, #f7f9fc); scroll-behavior: smooth; }
.maya-msg { max-width: 88%; padding: 9px 12px; border-radius: 14px; line-height: 1.45; word-wrap: break-word; animation: mIn .22s ease-out; }
.maya-msg.bot { align-self: flex-start; background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0); border-bottom-left-radius: 4px; }
.maya-msg.me { align-self: flex-end; background: var(--primary, #1d4ed8); color: #fff; border-bottom-right-radius: 4px; }
.maya-msg p { margin: 0 0 6px; } .maya-msg p:last-child { margin: 0; }
.maya-msg ul, .maya-msg ol { margin: 4px 0 6px; padding-left: 18px; } .maya-msg li { margin: 2px 0; }
.maya-msg .m-muted { color: var(--text-3, #5b6b82); font-size: 12.5px; }
.maya-msg .m-path { display: inline-block; font-size: 11.5px; background: var(--primary-soft, #eaf1ff); color: var(--primary, #1d4ed8); border-radius: 6px; padding: 2px 7px; margin: 2px 0 6px; font-weight: 600; }
.maya-chips { display: flex; flex-wrap: wrap; gap: 6px; align-self: flex-start; max-width: 100%; animation: mIn .25s ease-out; }
.maya-chip { border: 1px solid var(--primary, #1d4ed8); background: var(--surface, #fff); color: var(--primary, #1d4ed8); border-radius: 999px; padding: 6px 11px;
  font: 600 12.5px/1.2 inherit; cursor: pointer; font-family: inherit; }
.maya-chip:hover, .maya-chip:focus-visible { background: var(--primary, #1d4ed8); color: #fff; outline: none; }
.maya-chip.solid { background: var(--primary, #1d4ed8); color: #fff; }
.maya-chip.warn { border-color: #e11d48; color: #e11d48; } .maya-chip.warn:hover { background: #e11d48; color: #fff; }
.maya-chips.used .maya-chip { opacity: .45; pointer-events: none; }
.maya-tasks { list-style: none; padding: 0 !important; margin: 6px 0 !important; display: flex; flex-direction: column; gap: 6px; }
.maya-tasks li { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; background: var(--surface-2, #f7f9fc); margin: 0 !important; }
.maya-tasks .t-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.maya-tasks .t-txt { flex: 1; min-width: 0; font-size: 13px; } .maya-tasks .t-txt small { display: block; color: var(--text-3, #5b6b82); font-size: 11.5px; }
.maya-tasks li.done .t-txt { text-decoration: line-through; opacity: .6; }
.maya-tasks button { border: 1px solid var(--border-strong, #cbd5e1); background: var(--surface, #fff); color: var(--text, #0f172a); border-radius: 8px; padding: 4px 8px; font: 600 11.5px inherit; font-family: inherit; cursor: pointer; white-space: nowrap; }
.maya-tasks button.ok { background: #16a34a; border-color: #16a34a; color: #fff; }
.maya-bar { height: 8px; border-radius: 4px; background: var(--border, #e2e8f0); overflow: hidden; margin: 6px 0 2px; }
.maya-bar i { display: block; height: 100%; background: linear-gradient(90deg, #22c55e, #16a34a); border-radius: 4px; transition: width .5s ease; }
.maya-typing { align-self: flex-start; display: flex; gap: 4px; padding: 11px 13px; background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0); border-radius: 14px; border-bottom-left-radius: 4px; }
.maya-typing i { width: 7px; height: 7px; border-radius: 50%; background: var(--text-3, #5b6b82); animation: mDot 1s infinite; } .maya-typing i:nth-child(2) { animation-delay: .15s; } .maya-typing i:nth-child(3) { animation-delay: .3s; }
.maya-quick { display: flex; gap: 6px; padding: 8px 10px 0; overflow-x: auto; background: var(--surface, #fff); border-top: 1px solid var(--border, #e2e8f0); scrollbar-width: none; }
.maya-quick .maya-chip { flex: none; font-size: 12px; padding: 5px 10px; }
.maya-form { display: flex; gap: 8px; padding: 8px 10px 10px; background: var(--surface, #fff); }
.maya-form textarea { flex: 1; resize: none; border: 1px solid var(--border-strong, #cbd5e1); border-radius: 12px; padding: 9px 11px; font: inherit; font-size: 14px; background: var(--surface-2, #f7f9fc); color: inherit; max-height: 90px; min-height: 40px; }
.maya-form textarea:focus { outline: 2px solid var(--primary, #1d4ed8); outline-offset: 0; border-color: transparent; }
.maya-form button { width: 42px; border: 0; border-radius: 12px; background: var(--primary, #1d4ed8); color: #fff; cursor: pointer; display: grid; place-items: center; }
.maya-foot { font-size: 10.5px; text-align: center; color: var(--text-3, #5b6b82); padding: 0 0 7px; background: var(--surface, #fff); }
.maya-spot { outline: 3px solid #f59e0b !important; outline-offset: 2px; border-radius: 10px; animation: mSpot 1s ease-in-out 3; position: relative; z-index: 5; }
@media (max-width: 520px) {
  .maya-panel { right: 8px; left: 8px; width: auto; bottom: 92px; height: calc(100vh - 110px); }
  .maya-bubble { right: 92px; max-width: calc(100vw - 110px); }
}
/* ---- avatar animation ---- */
.maya-av .m-ring { transform-origin: 100px 100px; animation: mSpin 24s linear infinite; }
.maya-av .m-bokeh circle { animation: mFloat 6s ease-in-out infinite; } .maya-av .m-bokeh circle:nth-child(2n) { animation-duration: 8s; animation-delay: -2s; }
.maya-av .m-body { animation: mBreath 4.2s ease-in-out infinite; }
.maya-av .m-head { transform-origin: 100px 125px; animation: mSway 6s ease-in-out infinite; transition: transform .4s ease; }
.maya-av .m-eyes { transform-origin: 100px 89px; animation: mBlink 5s infinite; }
.maya-av .m-iris { transition: transform .35s ease; }
.maya-av .m-brow-l { transform-origin: 90px 80px; transition: transform .3s ease; } .maya-av .m-brow-r { transform-origin: 110px 80px; transition: transform .3s ease; }
.maya-av .m-eyes-happy, .maya-av .m-hand, .maya-av .m-dots, .maya-av .m-spark,
.maya-av .mo-talk, .maya-av .mo-open, .maya-av .mo-o, .maya-av .mo-flat { display: none; }
.maya-av[data-pose="talk"] .mo-smile { display: none; }
.maya-av[data-pose="talk"] .mo-talk { display: inline; transform-origin: 100px 109px; animation: mTalk .32s ease-in-out infinite alternate; }
.maya-av[data-pose="talk"] .m-head { animation: mNod 1.1s ease-in-out infinite; }
.maya-av[data-pose="wave"] .m-hand-wave { display: inline; }
.maya-av[data-pose="wave"] .m-wave { transform-origin: 34px 148px; animation: mWave .55s ease-in-out infinite alternate; }
.maya-av[data-pose="wave"] .m-head { animation: none; transform: rotate(-4deg); }
.maya-av[data-pose="think"] .m-hand-chin, .maya-av[data-pose="think"] .m-dots { display: inline; }
.maya-av[data-pose="think"] .m-dots circle { animation: mDots 1.4s ease-in-out infinite; } .maya-av[data-pose="think"] .m-dots circle:nth-child(2) { animation-delay: .2s; } .maya-av[data-pose="think"] .m-dots circle:nth-child(3) { animation-delay: .4s; }
.maya-av[data-pose="think"] .m-iris { transform: translate(1.6px, -1.6px); }
.maya-av[data-pose="think"] .mo-smile { display: none; } .maya-av[data-pose="think"] .mo-o { display: inline; }
.maya-av[data-pose="think"] .m-head { animation: none; transform: rotate(-6deg); }
.maya-av[data-pose="think"] .m-brow-l { transform: translateY(-2px); }
.maya-av[data-pose="point"] .m-hand-point { display: inline; animation: mPoint .6s ease-in-out infinite alternate; }
.maya-av[data-pose="point"] .m-iris { transform: translate(2px, -.6px); }
.maya-av[data-pose="point"] .m-head { animation: none; transform: rotate(4deg); }
.maya-av[data-pose="happy"] .m-eyes { display: none; } .maya-av[data-pose="happy"] .m-eyes-happy { display: inline; }
.maya-av[data-pose="happy"] .mo-smile { display: none; } .maya-av[data-pose="happy"] .mo-open { display: inline; }
.maya-av[data-pose="happy"] .m-spark { display: inline; } .maya-av[data-pose="happy"] .m-spark path { transform-box: fill-box; transform-origin: center; animation: mTwinkle .9s ease-in-out infinite alternate; }
.maya-av[data-pose="happy"] .m-body { animation: mBounce .5s ease-in-out infinite alternate; }
.maya-av[data-pose="happy"] .m-hand-wave { display: inline; }
.maya-av[data-pose="concern"] .mo-smile { display: none; } .maya-av[data-pose="concern"] .mo-flat { display: inline; }
.maya-av[data-pose="concern"] .m-brow-l { transform: rotate(12deg) translateY(-1px); } .maya-av[data-pose="concern"] .m-brow-r { transform: rotate(-12deg) translateY(-1px); }
.maya-av[data-pose="concern"] .m-head { animation: none; transform: rotate(5deg); }
.maya-av[data-pose="listen"] .m-head { animation: none; transform: rotate(-7deg) translateX(-2px); }
.maya-av[data-pose="listen"] .m-iris { transform: translate(-1px, 0); }
@keyframes mSpin { to { transform: rotate(360deg); } }
@keyframes mFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
@keyframes mBreath { 0%,100% { transform: translateY(0); } 50% { transform: translateY(1.6px); } }
@keyframes mSway { 0%,100% { transform: rotate(-1.5deg); } 50% { transform: rotate(1.5deg); } }
@keyframes mNod { 0%,100% { transform: rotate(0) translateY(0); } 50% { transform: rotate(1.5deg) translateY(1.5px); } }
@keyframes mBlink { 0%,92%,100% { transform: scaleY(1); } 95% { transform: scaleY(.08); } }
@keyframes mTalk { from { transform: scaleY(.35); } to { transform: scaleY(1.05); } }
@keyframes mWave { from { transform: rotate(-14deg); } to { transform: rotate(16deg); } }
@keyframes mDots { 0%,100% { opacity: .35; } 50% { opacity: 1; } }
@keyframes mPoint { from { transform: translateY(0); } to { transform: translateY(-4px); } }
@keyframes mTwinkle { from { transform: scale(.55); opacity: .5; } to { transform: scale(1.15); opacity: 1; } }
@keyframes mBounce { from { transform: translateY(0); } to { transform: translateY(-4px); } }
@keyframes mPulse { 0% { box-shadow: 0 10px 28px rgba(15,35,80,.35), 0 0 0 0 rgba(90,166,194,.65); } 100% { box-shadow: 0 10px 28px rgba(15,35,80,.35), 0 0 0 18px rgba(90,166,194,0); } }
@keyframes mPop { from { opacity: 0; transform: translateY(12px) scale(.96); } to { opacity: 1; transform: none; } }
@keyframes mIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes mDot { 0%,60%,100% { transform: translateY(0); opacity: .45; } 30% { transform: translateY(-4px); opacity: 1; } }
@keyframes mSpot { 0%,100% { outline-color: #f59e0b; } 50% { outline-color: rgba(245,158,11,.25); } }
@media (prefers-reduced-motion: reduce) { .maya-av *, .maya-launch, .maya-panel, .maya-bubble { animation: none !important; } }
`;

  /* =====================================================================
     3. Knowledge: places in the MMS and quick actions
     ===================================================================== */
  const PLACES = [
    { v: 'dashboard', kw: ['control tower', 'dashboard', 'overview', 'home', 'summary', 'kpi', 'objectives', 'health'], d: 'The overview of marketing objectives, function health, sign-offs waiting and a People Scorecard summary.' },
    { v: 'tasks', kw: ['my tasks', 'tasks', 'task', 'todo', 'to do', 'job description', 'jd', 'assigned to me', 'receive task', 'due'], d: 'Everything that is due, overdue or waiting for sign-off. Tasks assigned to you arrive here — press Receive to put them in your calendar.' },
    { v: 'calendar', kw: ['calendar', 'add evidence', 'attach evidence', 'schedule', 'plan', 'activity', 'activities', 'log work', 'evidence link', 'mark done', 'my calendar'], d: 'Plan and log your work. Add an activity with objective, category, hours and sign-off person; mark it Done and attach evidence.' },
    { v: 'people', kw: ['people scorecard', 'scorecard', 'score', 'performance', 'effectiveness', 'efficiency', 'rating', 'ranking'], d: 'Effectiveness and efficiency per person, scored only from work logged in the MMS.' },
    { v: 'org', kw: ['people management', 'organogram', 'org chart', 'organization chart', 'hierarchy', 'team structure', 'reporting line', 'profile'], d: 'The interactive organogram — click a person to see their profile.' },
    { v: 'cbdo', kw: ['cbdo', 'office of the cbdo', 'chief business'], d: 'The Office of the CBDO, who heads the whole Marketing department.' },
    { v: 'myfn', kw: ['my function', 'my team', 'function page', 'registers', 'my department'], d: 'Your own function\'s page — its team, objectives and working registers.' },
    { v: 'overall', kw: ['functions overview', 'all functions', 'compare functions', 'workload'], d: 'All functions side by side: workload, progress and health.' },
    { v: 'architecture', kw: ['system architecture', 'architecture', 'how the system works', 'system flow'], d: 'An animated picture of how the MMS fits together.' },
    { v: 'mlr', kw: ['marketing led revenue', 'mlr', 'romi', 'revenue report', 'revenue'], d: 'Marketing Led Revenue (ROMI) — reported per SBU each month on the 1st–5th and signed off by the supervisor.' },
    { v: 'martech', kw: ['martech', 'marketing technology', 'tools', 'tech stack', 'software'], d: 'The MarTech stack: every marketing tool, its owner and adoption status.' },
    { v: 'techbyfunction', kw: ['technology by function', 'tools by function', 'tools for my function'], d: 'Which tools each function is expected to use.' },
    { v: 'governance', kw: ['governance', 'raci', 'policy', 'marketing policy', 'roles and kpis', 'role charter', 'responsible', 'accountable'], d: 'Who is responsible for what: policy, roles & KPIs, role charter and the RACI matrix.' },
    { v: 'evidence', kw: ['evidence', 'documents', 'docs', 'files', 'attachments', 'proof'], d: 'Evidence and documents behind the work.' },
    { v: 'reference', kw: ['glossary', 'reference', 'meaning', 'definition', 'term', 'abbreviation', 'stands for'], d: 'The glossary — what terms like ROMI, CPL, CDP or UTM mean.' },
    { v: 'admin', kw: ['admin panel', 'admin', 'process architecture', 'administration'], d: 'The System Admin\'s panel; Users & Roles and Settings open from here.' },
    { v: 'users', kw: ['users', 'user roles', 'roles', 'permissions', 'add user', 'access rights'], d: 'Users & Roles — who has which role.' },
    { v: 'settings', kw: ['settings', 'preferences', 'holiday list', 'configuration'], d: 'App settings, including the holiday list.' },
    { v: 'gateway', kw: ['brand custodian gateway', 'gateway', 'brand approval', 'custodian'], d: 'The Brand Custodian Gateway per SBU.' },
    { v: 'campaigns', kw: ['campaign', 'campaigns', 'scheme', 'campaign id', 'scheme id', 'campaign register'], d: 'The Campaign & Scheme Register — no Campaign ID, no activation.' },
    { v: 'pipeline', kw: ['pr pipeline', 'press release', 'pr plan'], d: 'The PR pipeline of stories and press releases.' },
    { v: 'coverage', kw: ['coverage', 'sentiment', 'media coverage', 'news clipping'], d: 'Coverage & Sentiment log.' },
    { v: 'crisis', kw: ['crisis', 'crisis center', 'reputation issue'], d: 'The Crisis Center for reputation issues.' },
    { v: 'registry', kw: ['award registry', 'awards list', 'awards'], d: 'The list of awards we can enter.' },
    { v: 'tracker', kw: ['award tracker', 'award submission', 'nomination'], d: 'Award submissions and their status.' },
    { v: 'stakeholders', kw: ['stakeholders', 'media contacts', 'journalist', 'journalists'], d: 'Stakeholders & media contacts.' }
  ];
  const FN_KW = { sp: ['strategic planning', 'analysis', 'analytics'], brand: ['brand', 'portfolio', 'brand management'], creative: ['creative', 'design', 'designer', 'artwork'],
    motion: ['motion', 'video', 'cinematography', 'editing'], digital: ['digital', 'ads', 'social media', 'meta', 'google ads'], ooh: ['ooh', 'activation', 'posm', 'billboard'],
    pr: ['pr', 'public relations', 'media'], crm: ['crm', 'cec', 'e-commerce', 'ecommerce', 'contact center', 'customer'], bd: ['partnership', 'networking', 'bd', 'business development'] };
  if (typeof FN_KEYS !== 'undefined') Object.keys(FN_KEYS).forEach(k => PLACES.push({ v: 'fn-' + k, kw: (FN_KW[k] || []).concat([FN_KEYS[k].toLowerCase()]), d: 'The ' + FN_KEYS[k] + ' workspace — its team, objectives and registers.' }));

  const ACTIONS = [
    { id: 'leave', kw: ['leave', 'apply leave', 'on leave', 'chuti', 'day off', 'sick', 'vacation', 'absent'], t: 'Leave',
      d: 'Leave is asked from your account chip (your name, top right) → “On leave today”. It goes to your supervisor for approval.',
      ok: () => signedIn() && !guest() && has('leaveNew'), run: () => leaveNew(), btn: 'Open the leave form' },
    { id: 'movement', kw: ['movement', 'official tour', 'out station', 'outstation', 'field visit', 'tour duty'], t: 'Movement (Official Tour / Out Station Duty)',
      d: 'Movement is asked from your account chip (top right) → Movement. It is working time and goes to your supervisor.',
      ok: () => signedIn() && !guest() && has('movementNew'), run: () => movementNew(), btn: 'Open the movement form' },
    { id: 'add', kw: ['add task', 'new task', 'add activity', 'new activity', 'create activity', 'create task', 'log a task'], t: 'Add an activity',
      d: 'Open Calendar and press “+ Activity”. Give it an objective, Innovative or Repetitive, hours and the sign-off person.',
      ok: () => allowed('calendar'), run: () => { go('calendar'); clickAfter('[data-action="add-calendar"]'); }, btn: 'Add one now' },
    { id: 'assign', kw: ['assign task', 'assign', 'delegate', 'give task'], t: 'Assign a task',
      d: 'Leads assign from Calendar → “Assign task”, to a person or a whole function.',
      ok: () => has('canAssignTasks') && signedIn() && canAssignTasks(), run: () => { go('calendar'); clickAfter('[data-action="assign-task"]'); }, btn: 'Assign a task', no: 'Only leads and Strategic Planning can assign tasks.' },
    { id: 'notif', kw: ['notification', 'notifications', 'bell', 'sign-off request', 'signoff request', 'approval request', 'approve', 'approvals'], t: 'Notifications',
      d: 'Sign-off requests, approvals, revision requests and assigned tasks appear under the bell at the top.',
      ok: () => has('openOrdersModal') && signedIn(), run: () => openOrdersModal(), btn: 'Open notifications' },
    { id: 'person', kw: ['find person', 'find a person', 'colleague', 'search employee', 'someone else', 'employee calendar', 'other person'], t: 'Find a person',
      d: 'Use “Search employee…” at the top to open a colleague\'s calendar (as far as your role allows).',
      ok: () => !!qs('#empSearch'), run: () => { const i = qs('#empSearch'); spotlight('#empPicker'); i.focus(); }, btn: 'Search now' },
    { id: 'theme', kw: ['dark mode', 'light mode', 'theme', 'night mode'], t: 'Light / dark theme',
      d: 'The moon / sun button at the top switches the theme.', ok: () => !!qs('#themeBtn'), run: () => qs('#themeBtn').click(), btn: 'Switch theme' },
    { id: 'signout', kw: ['sign out', 'log out', 'logout', 'signout'], t: 'Sign out',
      d: 'Click your name at the top right, then “Sign out” — or the exit icon next to it.', ok: () => signedIn(), run: () => spotlight('#cloudUser'), btn: 'Show me where' }
  ];

  /* =====================================================================
     4. Understanding — normalise, fuzzy-match, score
     ===================================================================== */
  const STOP = new Set('a an the is are am i me my to of for in on at it this that do does can could please pls where how what which go open find show take page tab section want need i\'d would like there get see about with and or'.split(' '));
  function norm(s) {
    return ' ' + String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9\u0980-\u09ff\- ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const m = []; for (let i = 0; i <= a.length; i++) m[i] = [i];
    for (let j = 1; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return m[a.length][b.length];
  }
  function tokMatch(tok, word) {
    if (tok === word) return 2;
    if (word.length >= 5 && (tok.indexOf(word) === 0 || word.indexOf(tok) === 0) && tok.length >= 4) return 1.4;
    if (word.length >= 4 && tok.length >= 4) { const d = lev(tok, word); if (d === 1 || (d === 2 && word.length >= 7)) return 1.2; }
    return 0;
  }
  function scoreKw(t, toks, kws) {
    let best = 0, sum = 0;
    kws.forEach(k => {
      const words = k.split(' ');
      if (words.length > 1) { if (t.indexOf(' ' + k + ' ') !== -1) { best = Math.max(best, 2 + words.length * 1.5); } return; }
      if (STOP.has(k)) return;
      let m = 0; toks.forEach(x => { m = Math.max(m, tokMatch(x, k)); });
      sum += m;
    });
    return Math.max(best, 0) + Math.min(sum, 4);
  }
  const INTENTS = {
    greet: ['hi', 'hello', 'hey', 'hiya', 'salam', 'assalamu alaikum', 'good morning', 'good afternoon', 'good evening', 'yo', 'hola'],
    thanks: ['thanks', 'thank you', 'thx', 'dhonnobad', 'dhanyabad', 'great', 'awesome', 'perfect', 'nice'],
    bye: ['bye', 'goodbye', 'see you', 'later', 'close'],
    who: ['who are you', 'your name', 'what are you', 'about you', 'are you a bot', 'are you ai', 'what is maya'],
    help: ['help', 'what can you do', 'menu', 'options', 'commands', 'capabilities', 'features'],
    guide: ['first time', 'new here', 'new user', 'how to use', 'getting started', 'get started', 'tour', 'guide', 'onboarding', 'tutorial', 'walkthrough', 'show me around', 'basics', 'beginner', 'how does this work'],
    role: ['my role', 'my access', 'what can i see', 'what can i access', 'permission', 'why cant i see', 'not available for your role'],
    today: ['today', 'my day', 'todays', 'what should i do', 'agenda', 'aj', 'aaj', 'ajke', 'daily activity', 'daily activities', 'what is due', 'my work'],
    plan: ['plan my day', 'plan the day', 'schedule my day', 'prioritise', 'prioritize', 'priority', 'priorities', 'what first', 'time plan', 'order my tasks'],
    tomorrow: ['tomorrow', 'next day', 'agamikal'],
    week: ['this week', 'week', 'weekly', 'next week', 'coming days', 'upcoming'],
    overdue: ['overdue', 'pending', 'missed', 'late', 'backlog', 'not done', 'unfinished', 'incomplete', 'behind'],
    progress: ['progress', 'how am i doing', 'hours today', 'my hours', 'hours', 'how many hours', 'done today', 'my status', 'completion', 'performance today'],
    markdone: ['mark done', 'mark as done', 'complete task', 'finished', 'i finished', 'i completed', 'done with', 'tick off', 'check off'],
    holiday: ['holiday', 'holidays', 'next holiday', 'weekend', 'off day', 'public holiday', 'is today a working day'],
    report: ['problem', 'issue', 'bug', 'error', 'broken', 'not working', 'doesnt work', 'does not work', 'report a problem', 'report problem', 'complain', 'complaint', 'somossa', 'shomossha', 'crash', 'stuck', 'cant', 'cannot', 'unable', 'wrong', 'contact admin', 'tell admin', 'message admin', 'support', 'glitch', 'fail', 'failed', 'missing'],
    myreports: ['my reports', 'my tickets', 'report status', 'ticket status', 'my problems', 'reported problems'],
    adminreports: ['show reports', 'all reports', 'open reports', 'problem reports', 'reports from users', 'ticket list', 'review reports'],
    tip: ['tip', 'tips', 'advice', 'productivity', 'motivate', 'motivation', 'best practice', 'suggest'],
    reset: ['restart', 'reset', 'clear chat', 'start over', 'new chat']
  };
  const NAV_CUE = /\b(where|find|open|go to|goto|take me|navigate|show me|kothay|kothai|how (do|can) i (get|go|reach|find|open)|link to|page for|located)\b/;

  function rankPlaces(t, toks) {
    const out = [];
    PLACES.forEach(p => {
      const s = scoreKw(t, toks, p.kw.concat([viewTitle(p.v).toLowerCase()]));
      if (s > 0) out.push({ kind: 'place', p, s });
    });
    ACTIONS.forEach(a => { const s = scoreKw(t, toks, a.kw); if (s > 0) out.push({ kind: 'action', a, s: s + 0.3 }); });
    return out.sort((x, y) => y.s - x.s);
  }
  function rankIntents(t, toks) {
    return Object.keys(INTENTS).map(k => ({ k, s: scoreKw(t, toks, INTENTS[k]) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  }

  /* =====================================================================
     5. Chat UI
     ===================================================================== */
  const S = { open: false, flow: null, acts: {}, actN: 0, started: false, unread: 0 };
  let elLaunch, elPanel, elLog, elInput, elBubble;

  function act(fn) { const id = 'a' + (++S.actN); S.acts[id] = fn; return id; }
  function chipsHtml(chips) {
    return chips.map(c => `<button type="button" class="maya-chip${c.cls ? ' ' + c.cls : ''}" data-maya="${act(c.run)}"${c.echo === false ? ' data-silent="1"' : ''}>${escH(c.label)}</button>`).join('');
  }
  function scrollLog() { if (elLog) elLog.scrollTop = elLog.scrollHeight; }
  function addMe(text) {
    const d = document.createElement('div'); d.className = 'maya-msg me'; d.textContent = text; elLog.appendChild(d); scrollLog();
  }
  function addBotNow(html, chips) {
    const d = document.createElement('div'); d.className = 'maya-msg bot'; d.innerHTML = html; elLog.appendChild(d);
    if (chips && chips.length) { const c = document.createElement('div'); c.className = 'maya-chips'; c.innerHTML = chipsHtml(chips); elLog.appendChild(c); }
    scrollLog();
    if (!S.open) { S.unread++; updateBadge(); }
    return d;
  }
  let queue = Promise.resolve();
  function say(html, opts) {
    opts = opts || {};
    queue = queue.then(() => new Promise(res => {
      if (!elLog) return res();
      const t = document.createElement('div'); t.className = 'maya-typing'; t.innerHTML = '<i></i><i></i><i></i>'; elLog.appendChild(t); scrollLog();
      pose('talk', 0);
      const plain = html.replace(/<[^>]+>/g, '');
      const wait = opts.fast ? 250 : Math.min(1100, 320 + plain.length * 6);
      setTimeout(() => { t.remove(); addBotNow(html, opts.chips); pose(opts.pose || 'idle', opts.hold); res(); }, wait);
    }));
    return queue;
  }
  function onLogClick(e) {
    const b = e.target.closest('[data-maya]');
    if (!b) return;
    const fn = S.acts[b.dataset.maya];
    if (!fn) return;
    const wrap = b.closest('.maya-chips');
    if (wrap) wrap.classList.add('used');
    if (wrap && !b.dataset.silent) addMe(b.textContent.trim());
    fn(b);
  }

  function build() {
    const st = document.createElement('style'); st.id = 'mayaCss'; st.textContent = CSS; document.head.appendChild(st);
    elLaunch = document.createElement('button');
    elLaunch.type = 'button'; elLaunch.className = 'maya-launch'; elLaunch.setAttribute('aria-label', 'Open MAYA, your marketing assistant'); elLaunch.title = 'Ask MAYA';
    elLaunch.innerHTML = avatarSVG() + '<span class="maya-tag">MAYA</span><span class="maya-badge" hidden></span>';
    elLaunch.addEventListener('click', toggle);
    elBubble = document.createElement('div'); elBubble.className = 'maya-bubble'; elBubble.hidden = true; elBubble.setAttribute('role', 'status');
    elBubble.addEventListener('click', e => { if (e.target.closest('.mb-x')) { elBubble.hidden = true; return; } elBubble.hidden = true; const f = elBubble._then; openPanel(); if (f) f(); });
    elPanel = document.createElement('section');
    elPanel.className = 'maya-panel'; elPanel.hidden = true; elPanel.setAttribute('role', 'dialog'); elPanel.setAttribute('aria-label', 'MAYA — Marketing Assistant');
    elPanel.innerHTML = `
      <div class="maya-head"><div class="mh-av">${avatarSVG()}</div>
        <div class="mh-t"><div class="mh-n">MAYA</div><div class="mh-s"><i></i>Marketing Assistant for Your Activities</div></div>
        <button type="button" data-mh="reset" title="Start over" aria-label="Start a new conversation"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>
        <button type="button" data-mh="close" title="Close" aria-label="Close MAYA"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="maya-log" role="log" aria-live="polite"></div>
      <div class="maya-quick"></div>
      <form class="maya-form" autocomplete="off"><textarea rows="1" placeholder="Ask MAYA… e.g. “where is my calendar?”" aria-label="Message MAYA"></textarea>
        <button type="submit" aria-label="Send"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg></button></form>
      <div class="maya-foot">Works offline · rule-based · no AI model</div>`;
    document.body.appendChild(elPanel); document.body.appendChild(elBubble); document.body.appendChild(elLaunch);
    elLog = qs('.maya-log', elPanel); elInput = qs('textarea', elPanel);
    elLog.addEventListener('click', onLogClick);
    qs('.maya-quick', elPanel).addEventListener('click', onLogClick);
    elPanel.addEventListener('click', e => { const b = e.target.closest('[data-mh]'); if (!b) return; if (b.dataset.mh === 'close') closePanel(); else restart(); });
    qs('form', elPanel).addEventListener('submit', e => { e.preventDefault(); send(); });
    elInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    elInput.addEventListener('input', () => { elInput.style.height = 'auto'; elInput.style.height = Math.min(90, elInput.scrollHeight) + 'px'; if (elInput.value.length === 1) pose('listen', 2500); });
    elPanel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } });
    renderQuick();
  }
  function renderQuick() {
    const q = qs('.maya-quick', elPanel);
    q.innerHTML = chipsHtml([
      { label: '📅 My day', run: () => { addMe('My day'); showToday(); }, echo: false },
      { label: '🧭 Find a page', run: () => { addMe('Find a page'); findMenu(); }, echo: false },
      { label: '🚀 Guide', run: () => { addMe('First-time guide'); guideMenu(); }, echo: false },
      { label: '🛠 Report a problem', run: () => { addMe('Report a problem'); startReport(); }, echo: false }
    ]);
    qsa('.maya-chip', q).forEach(b => { b.dataset.silent = '1'; });
  }
  function updateBadge() {
    const b = qs('.maya-badge', elLaunch);
    const n = S.open ? 0 : S.unread;
    b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n);
    elLaunch.classList.toggle('pulse', !!n);
  }
  function openPanel() {
    if (S.open) return;
    S.open = true; elPanel.hidden = false; elBubble.hidden = true; S.unread = 0; updateBadge();
    elLaunch.setAttribute('aria-expanded', 'true');
    if (!S.started) { S.started = true; welcome(); }
    setTimeout(() => elInput.focus(), 60);
  }
  function closePanel() { S.open = false; elPanel.hidden = true; elLaunch.setAttribute('aria-expanded', 'false'); pose('idle'); elLaunch.focus(); }
  function closePanelOnMobile() { if (window.innerWidth <= 720 && S.open) { S.open = false; elPanel.hidden = true; } }
  function toggle() { if (S.open) closePanel(); else openPanel(); }
  function restart() { S.flow = null; S.acts = {}; elLog.innerHTML = ''; renderQuick(); welcome(true); }
  function bubble(html, then, ms) {
    if (S.open) return;
    elBubble.innerHTML = html + '<button type="button" class="mb-x" aria-label="Dismiss">×</button>';
    elBubble._then = then; elBubble.hidden = false; pose('wave', 3500);
    clearTimeout(elBubble._t); elBubble._t = setTimeout(() => { elBubble.hidden = true; }, ms || 14000);
  }
  function spotlight(sel) {
    const el = typeof sel === 'string' ? qs(sel) : sel;
    if (!el) return false;
    if (el.closest('#sidebar') && window.innerWidth <= 1024) { const app = qs('#app'); if (app) app.classList.add('sidebar-open'); }
    const sec = el.closest('.nav-body');
    if (sec && sec.hidden) { const t = sec.previousElementSibling; if (t) t.click(); }
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el.classList.add('maya-spot'); setTimeout(() => el.classList.remove('maya-spot'), 3400);
    return true;
  }

  function send() {
    const text = elInput.value.trim();
    if (!text) return;
    elInput.value = ''; elInput.style.height = 'auto';
    addMe(text);
    respond(text);
  }

  /* =====================================================================
     6. Conversation
     ===================================================================== */
  function greetWord() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
  function mainChips() {
    return [
      { label: '📅 What\'s on today?', run: showToday },
      { label: '🧭 Find a page', run: findMenu },
      { label: '🚀 I\'m new here', run: guideMenu },
      { label: '🛠 Report a problem', run: startReport, cls: 'warn' }
    ];
  }
  function welcome(again) {
    const n = firstName();
    const met = lsGet('met', false);
    lsSet('met', true);
    pose('wave', 3000);
    say(`<p>${greetWord()}${n ? ', <b>' + escH(n) + '</b>' : ''}! 👋 I'm <b>MAYA</b>, your Marketing Assistant for Your Activities.</p>
      <p>${again ? 'Fresh start — what can I do for you?' : met ? 'Good to see you again. How can I help?' : 'I can show you around the MMS, keep you on track with today\'s work, and pass problems to the System Admin.'}</p>`,
    { chips: mainChips(), pose: 'happy', hold: 2500, fast: true });
  }

  function respond(text) {
    const t = norm(text), toks = t.trim().split(' ').filter(Boolean);
    if (S.flow) {
      if (/^ (cancel|stop|quit|exit|nevermind|never mind|abort) $/.test(t)) { S.flow = null; say('No problem — cancelled. Anything else?', { chips: mainChips(), pose: 'idle' }); return; }
      S.flow.handle(text, t); return;
    }
    const g = glossaryHit(t);
    if (g) return say(`<p>📖 <b>${escH(g.term)}</b> — ${escH(g.meaning)}</p>`, { pose: 'happy', chips: [{ label: '📚 Open the glossary', run: () => go('reference') }] });
    const intents = rankIntents(t, toks), places = rankPlaces(t, toks);
    const bi = intents[0] || { k: '', s: 0 }, bp = places[0] || { s: 0 };
    const navCue = NAV_CUE.test(t);
    pose('think', 900);
    if (navCue && bp.s >= 2) return answerPlace(bp, places);
    if (bi.k === 'report' && bi.s >= 2 && !(navCue && bp.s >= 1.4)) return startReport(text);
    if (bi.s >= 2 && bi.s >= bp.s) return runIntent(bi.k, text);
    if (bp.s >= 2) return answerPlace(bp, places);
    if (bi.s >= 1.2) return runIntent(bi.k, text);
    if (bp.s >= 1.2) return answerPlace(bp, places);
    fallback(places);
  }
  /* "what does ROMI mean?", "define CPL", "what is a Campaign ID" — answered from the app's own glossary */
  function glossaryHit(t) {
    const m = /(?:what does|what do|what is|whats|what are|meaning of|define|definition of|stands for|full form of|explain)\s+(?:a |an |the )?(.+?)\s*(?:mean|means|stand for|stands for)?\s*$/.exec(t.trim());
    if (!m) return null;
    const q = m[1].trim();
    if (!q || q.split(' ').length > 5) return null;
    const s = appState();
    const list = ((s && s.glossary) || []).concat(typeof CONTENT_V2 !== 'undefined' ? CONTENT_V2.glossary || [] : []);
    const nq = norm(q).trim();
    return list.find(x => norm(x.term).trim() === nq)
      || list.find(x => norm(x.term).trim().split(/ \/ | /).indexOf(nq) !== -1 || norm(x.term).indexOf(' ' + nq + ' ') !== -1) || null;
  }
  function runIntent(k, text) {
    switch (k) {
      case 'greet': return say(`${greetWord()}${firstName() ? ', ' + escH(firstName()) : ''}! 😊 What would you like to do?`, { chips: mainChips(), pose: 'wave' });
      case 'thanks': return say('You\'re welcome! I\'m right here in the corner whenever you need me. 💙', { pose: 'happy', chips: [{ label: '📅 My day', run: showToday }] });
      case 'bye': say('Bye for now — good luck with today\'s work! 👋', { pose: 'wave' }); setTimeout(closePanel, 2200); return;
      case 'who': return say('<p>I\'m <b>MAYA</b> — <b>M</b>arketing <b>A</b>ssistant for <b>Y</b>our <b>A</b>ctivities. 🎧</p><p>I run entirely inside this page on rules and your MMS data — no AI model and nothing sent to outside services. I can:</p><ul><li>🧭 tell you where things are in the MMS</li><li>🚀 guide you on your first days</li><li>📅 help with today\'s activities</li><li>🛠 send a problem report to the System Admin</li></ul>', { chips: mainChips(), pose: 'happy' });
      case 'help': return helpMenu();
      case 'guide': return guideMenu();
      case 'role': return explainRole();
      case 'today': return showToday();
      case 'plan': return planDay();
      case 'tomorrow': return showDay(nextWorking(today()), 'Tomorrow');
      case 'week': return showWeek();
      case 'overdue': return showOverdue();
      case 'progress': return showProgress();
      case 'markdone': return showToday(true);
      case 'holiday': return showHolidays();
      case 'report': return startReport(text);
      case 'myreports': return showMyReports();
      case 'adminreports': return showAdminReports();
      case 'tip': return giveTip();
      case 'reset': return restart();
    }
    fallback([]);
  }
  function helpMenu() {
    say(`<p>Here's what I can do — tap one or just type your question:</p>
      <ul><li><b>Find pages</b> — “where do I add evidence?”, “open the RACI”</li>
      <li><b>Guide</b> — “I'm new”, “what can my role see?”</li>
      <li><b>Daily work</b> — “my day”, “plan my day”, “overdue”, “this week”, “hours”</li>
      <li><b>Problems</b> — “report a problem”, “my reports”${admin() && signedIn() ? ', “show reports” (admin)' : ''}</li></ul>`, { chips: mainChips(), pose: 'point' });
  }
  function fallback(places) {
    const guesses = places.filter(x => x.s >= 0.9).slice(0, 3);
    const chips = guesses.map(g => g.kind === 'place'
      ? { label: '📍 ' + viewTitle(g.p.v), run: () => answerPlace(g, []) }
      : { label: '⚡ ' + g.a.t, run: () => answerPlace(g, []) });
    say(`<p>Hmm, I'm not sure I got that. 🤔 ${guesses.length ? 'Did you mean one of these?' : 'Try short phrases like “where is the calendar”, “my day” or “report a problem”.'}</p>`,
      { chips: chips.concat([{ label: '💡 What can you do?', run: helpMenu }, { label: '🛠 Report it as a problem', run: () => startReport(), cls: 'warn' }]), pose: 'concern' });
  }

  /* ---------- 6a. Navigation ---------- */
  function locationOf(v) {
    if (typeof NAV === 'undefined') return '';
    const g = NAV.find(x => (x.items || []).some(it => it.view === v));
    if (g) return g.section + ' › ' + viewTitle(v);
    if (/^fn-/.test(v)) return 'Function Operations › ' + viewTitle(v);
    if (typeof FN_SECTIONS !== 'undefined') { const k = Object.keys(FN_SECTIONS).find(f => FN_SECTIONS[f].some(s => s[0] === v)); if (k) return 'Function Operations › ' + FN_KEYS[k] + ' › ' + viewTitle(v); }
    if (['users', 'settings'].indexOf(v) !== -1) return 'Admin › Admin Panel › ' + viewTitle(v);
    return viewTitle(v);
  }
  function answerPlace(hit, all) {
    const others = (all || []).filter(x => x !== hit && x.s >= 2 && x.s >= hit.s - 1).slice(0, 2);
    const alsoChips = others.map(o => o.kind === 'place' ? { label: 'Or: ' + viewTitle(o.p.v), run: () => answerPlace(o, []) } : { label: 'Or: ' + o.a.t, run: () => answerPlace(o, []) });
    if (hit.kind === 'action') {
      const a = hit.a, ok = a.ok();
      return say(`<p><b>${escH(a.t)}</b></p><p>${escH(a.d)}</p>${ok ? '' : `<p class="m-muted">${escH(a.no || (needsSignIn() ? 'Sign in first, then I can open it for you.' : 'This isn\'t available for your account right now.'))}</p>`}`,
        { chips: (ok ? [{ label: '👉 ' + a.btn, run: () => { a.run(); pose('happy'); }, cls: 'solid' }] : []).concat(alsoChips), pose: 'point' });
    }
    const p = hit.p, v = p.v;
    if (!viewExists(v)) return fallback([]);
    if (!allowed(v)) {
      return say(`<p><b>${escH(viewTitle(v))}</b> — ${escH(p.d)}</p><p class="m-muted">🔒 This page isn't open for your role. Strategic Planning or the System Admin can give access.</p>`,
        { chips: [{ label: '🔑 Ask the admin for access', run: () => startReport('Access to ' + viewTitle(v), { category: 'Access / permission', page: viewTitle(v) }) }, { label: 'What can my role see?', run: explainRole }].concat(alsoChips), pose: 'concern' });
    }
    const navEl = qs('#nav [data-nav="' + v + '"]');
    say(`<span class="m-path">📍 ${escH(locationOf(v))}</span><p><b>${escH(viewTitle(v))}</b> — ${escH(p.d)}</p>`,
      { chips: [{ label: '👉 Take me there', run: () => { go(v); pose('happy'); say('Here you are! 🎉 Anything else on this page?', { fast: true, pose: 'happy' }); }, cls: 'solid' }]
        .concat(navEl ? [{ label: '✨ Show it in the menu', run: () => { spotlight(navEl); say('It\'s glowing in the menu on the left. 👈', { fast: true, pose: 'point' }); } }] : [])
        .concat(alsoChips), pose: 'point' });
  }
  function findMenu() {
    const common = ['dashboard', 'tasks', 'calendar', 'people', 'myfn', 'org', 'mlr', 'governance', 'reference'].filter(allowed);
    say('<p>Where would you like to go? Pick one, or type the name of what you\'re looking for (e.g. “campaign register”, “glossary”).</p>',
      { chips: common.map(v => ({ label: viewTitle(v), run: () => answerPlace({ kind: 'place', p: PLACES.find(p => p.v === v) || { v, d: '' }, s: 9 }, []) })), pose: 'point' });
  }

  /* ---------- 6b. First-time guide ---------- */
  const BASICS = [
    { t: 'Who you are', b: () => signedIn() ? `You're signed in as <b>${escH(meName())}</b> (${escH((typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[myRole()]) || myRole())}). Your name at the top right opens your account, leave and movement.` : needsSignIn() ? 'First, sign in with your company e-mail. Everything you log is then saved to your own account.' : 'Pick your name in “Search employee…” at the top so the MMS loads your job-description tasks.', sel: () => signedIn() ? '#cloudUser' : '#empPicker' },
    { t: 'Your Calendar', b: () => 'Every task from your job description is a scheduled activity. Add more with “+ Activity”: choose the objective, Innovative ✦ or Repetitive, the hours and who signs it off. Aim for 8–10 hours per working day (Sun–Thu).', sel: () => '#nav [data-nav="calendar"]', view: 'calendar' },
    { t: 'Mark Done + evidence', b: () => 'When a task is finished, set it to <b>Done</b> and attach evidence — a link or a short note. Work with evidence, on time and approved first time raises your score.', sel: () => '#nav [data-nav="calendar"]' },
    { t: 'My Tasks & notifications', b: () => 'Tasks your lead assigns arrive in <b>My Tasks</b> — press Receive. Sign-off requests and approvals show under the 🔔 bell at the top.', sel: () => '#nav [data-nav="tasks"]', view: 'tasks' },
    { t: 'Your scorecard', b: () => 'The <b>People Scorecard</b> scores effectiveness and efficiency only from work logged here, from your start day. Keep the calendar honest and up to date!', sel: () => '#nav [data-nav="people"]', view: 'people' }
  ];
  function guideMenu() {
    say(`<p>Welcome aboard! 🚀 How would you like to learn the MMS?</p>`, {
      chips: [
        { label: '🎬 Take the guided tour', run: () => { if (has('tourStart')) { closePanel(); tourStart(); } else basics(0); }, cls: 'solid' },
        { label: '💬 5 basics, here in chat', run: () => basics(0) },
        { label: '🔑 What can my role see?', run: explainRole }
      ], pose: 'wave' });
  }
  function basics(i) {
    const s = BASICS[i];
    if (!s) {
      lsSet('guided', true);
      return say('<p>That\'s the essentials — you\'re ready! 🎉 Tip: ask me <b>“my day”</b> each morning and I\'ll line up your work.</p>', { chips: [{ label: '📅 Show my day', run: showToday }, { label: '🧭 Find a page', run: findMenu }], pose: 'happy', hold: 5000 });
    }
    const sel = s.sel && s.sel();
    say(`<p><b>Step ${i + 1} of ${BASICS.length} · ${escH(s.t)}</b></p><p>${s.b()}</p>`, {
      chips: [{ label: i === BASICS.length - 1 ? 'Finish ✓' : 'Next →', run: () => basics(i + 1), cls: 'solid' }]
        .concat(sel && qs(sel) ? [{ label: '✨ Show me', run: () => { if (s.view && allowed(s.view)) go(s.view); setTimeout(() => spotlight(sel), 250); basicsAgain(i); } }] : [])
        .concat(i > 0 ? [{ label: '← Back', run: () => basics(i - 1) }] : []),
      pose: i % 2 ? 'point' : 'talk' });
  }
  function basicsAgain(i) { say('See it highlighted? 👀', { fast: true, pose: 'point', chips: [{ label: i === BASICS.length - 1 ? 'Finish ✓' : 'Next →', run: () => basics(i + 1), cls: 'solid' }] }); }
  function explainRole() {
    const visible = typeof NAV !== 'undefined' ? NAV.reduce((a, g) => a.concat((g.items || []).map(x => x.view)), []).filter(allowed) : [];
    const fnN = typeof FN_KEYS !== 'undefined' ? Object.keys(FN_KEYS).filter(k => allowed('fn-' + k)).length : 0;
    const role = signedIn() ? ((typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[myRole()]) || myRole()) : (needsSignIn() ? 'not signed in' : 'local single user (everything open)');
    const roleTip = { employee: 'You log and manage your own calendar and see your function.', lead: 'You manage your function\'s team, can assign tasks and edit your function\'s registers.', oversight: 'You see every function for oversight.', leadership: 'You have a read-only view across the department.', admin: 'You can change everything, including users, roles and settings.' }[signedIn() ? myRole() : ''] || '';
    say(`<p>Your role: <b>${escH(role)}</b>${guest() ? ' (guest — read-only)' : ''}.</p>${roleTip ? `<p>${escH(roleTip)}</p>` : ''}
      <p>Pages open for you: ${visible.map(v => escH(viewTitle(v))).join(' · ') || '—'}${fnN ? ` · plus ${fnN} function workspace${fnN > 1 ? 's' : ''}` : ''}.</p>`,
    { chips: [{ label: '🔑 I need more access', run: () => startReport('I need access to more pages', { category: 'Access / permission' }) }, { label: '🧭 Find a page', run: findMenu }], pose: 'talk' });
  }

  /* ---------- 6c. Daily activities ---------- */
  function calList() { const s = appState(); return (s && Array.isArray(s.calendar)) ? s.calendar : []; }
  function occ(ds) {
    if (!has('calOccursOn')) return [];
    const items = calList().filter(c => calOccursOn(c, ds));
    return has('calSortItems') ? calSortItems(items, ds) : items;
  }
  const st = (c, ds) => has('calStatusOn') ? calStatusOn(c, ds) : (c.status || 'not_started');
  const ST_ICON = { not_started: '⚪', in_progress: '🟡', done: '✅', blocked: '⛔' };
  const ST_COL = { not_started: '#94a3b8', in_progress: '#f59e0b', done: '#16a34a', blocked: '#e11d48' };
  const ST_LBL = s => (typeof CAL_STATUS !== 'undefined' && CAL_STATUS[s]) ? CAL_STATUS[s].label : s;
  function canWrite() { return !guest() && (!has('canWriteCalOf') || !has('currentProfileName') || canWriteCalOf(currentProfileName())); }
  function whose() {
    const n = has('currentProfileName') ? currentProfileName() : '';
    const me = signedIn() && cloudObj().me ? cloudObj().me.name : '';
    return n && me && n !== me ? String(n).split(' (')[0] + '\'s' : 'your';
  }
  function dataReady() {
    if (needsSignIn()) { say('Please sign in first — then I can read your calendar. 🔐', { pose: 'concern' }); return false; }
    if (!has('calOccursOn')) { say('I can\'t read the calendar on this page yet. Try again after it finishes loading.', { pose: 'concern' }); return false; }
    if (!calList().length) {
      say(`<p>${whose() === 'your' ? 'Your' : escH(whose())} calendar is empty right now.</p><p>${signedIn() ? 'Add your first activity in Calendar.' : 'Pick your name in “Search employee…” at the top to load your job-description tasks.'}</p>`,
        { chips: [{ label: '➕ Add an activity', run: () => { go('calendar'); clickAfter('[data-action="add-calendar"]'); } }, { label: '🔎 Pick my name', run: () => { spotlight('#empPicker'); const i = qs('#empSearch'); if (i) i.focus(); } }], pose: 'concern' });
      return false;
    }
    return true;
  }
  function taskListHtml(items, ds, withBtns) {
    return '<ul class="maya-tasks">' + items.map(c => {
      const s = st(c, ds);
      const btns = withBtns && canWrite() ? (s === 'done' ? '' :
        (s === 'not_started' ? `<button type="button" data-maya="${act(() => setStatus(c, ds, 'in_progress'))}">Start</button>` : '') +
        `<button type="button" class="ok" data-maya="${act(() => setStatus(c, ds, 'done'))}">Done ✓</button>`) : '';
      return `<li class="${s === 'done' ? 'done' : ''}"><span class="t-dot" style="background:${ST_COL[s] || '#94a3b8'}"></span>
        <span class="t-txt">${c.category === 'Innovative' ? '✦ ' : ''}${escH(c.activity)}<small>${ST_ICON[s] || ''} ${escH(ST_LBL(s))}${c.hours != null && c.hours !== '' ? ' · ' + escH(c.hours) + 'h' : ''}</small></span>${btns}</li>`;
    }).join('') + '</ul>';
  }
  function hoursOf(items) { return items.reduce((a, c) => a + (Number(c.hours) || 0), 0); }
  function showToday(focusDone) {
    if (!dataReady()) return;
    const ds = today();
    if (!workingDay(ds)) {
      const h = holidayOn(ds), nx = nextWorking(ds);
      return say(`<p>Today is ${h ? '<b>' + escH(h.name) + '</b> 🎉 — a public holiday' : 'the weekend 🌴'}, so no tasks are scheduled.</p><p>Next working day: <b>${escH(dayName(nx))}, ${escH(fmtD(nx))}</b> with ${plural(occ(nx).length, 'task')}.</p>`,
        { chips: [{ label: 'Show ' + dayName(nx), run: () => showDay(nx, dayName(nx)) }], pose: 'happy' });
    }
    const items = occ(ds);
    if (!items.length) return say('<p>Nothing is scheduled for today. 🙌 A good moment for innovative work, or to plan ahead.</p>', { chips: [{ label: '➕ Add an activity', run: () => { go('calendar'); clickAfter('[data-action="add-calendar"]'); } }, { label: '📆 This week', run: showWeek }], pose: 'happy' });
    const done = items.filter(c => st(c, ds) === 'done').length, blocked = items.filter(c => st(c, ds) === 'blocked');
    const pct = Math.round(done / items.length * 100), hrs = hoursOf(items);
    const msg = done === items.length ? 'Everything is done — brilliant work! 🏆' : done === 0 ? 'Let\'s get going! 💪' : pct >= 50 ? 'More than halfway there — keep it up! 🚀' : 'Good start — keep going! 👍';
    say(`<p><b>${escH(dayName(ds))}, ${escH(fmtD(ds))}</b> — ${whose() === 'your' ? 'you have' : escH(whose()) + ' calendar has'} ${plural(items.length, 'task')} (${hrs}h planned).</p>
      <div class="maya-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <p class="m-muted">${done}/${items.length} done · ${pct}% · ${msg}</p>
      ${taskListHtml(items, ds, true)}
      ${blocked.length ? `<p>⛔ ${plural(blocked.length, 'task is', 'tasks are')} blocked — if something in the system is stopping you, tell the admin.</p>` : ''}
      ${!canWrite() ? '<p class="m-muted">View only — you can\'t change this calendar.</p>' : ''}`,
    { chips: [{ label: '🗓 Plan my day', run: planDay }, { label: '⏰ Overdue', run: showOverdue }, { label: '📆 This week', run: showWeek }]
      .concat(blocked.length ? [{ label: '🛠 Report a blocker', run: () => startReport('Blocked: ' + blocked[0].activity, { category: 'Something is broken' }), cls: 'warn' }] : []),
    pose: done === items.length ? 'happy' : focusDone ? 'point' : 'talk', hold: 4500 });
  }
  function setStatus(c, ds, val) {
    if (!canWrite()) { say('You can only view this calendar. 🔒', { pose: 'concern' }); return; }
    const prev = st(c, ds);
    const single = (c.frequency || 'once') === 'once' && c.timeline !== 'range';
    try {
      calSetStatus(c, ds, val);
      if (has('save')) save();
      if (has('renderView')) renderView();
      if (has('signoffOnStatus')) signoffOnStatus(c, prev, val, single ? null : ds);
    } catch (e) { say('Sorry, I couldn\'t update that task: ' + escH(e.message || e), { pose: 'concern', chips: [{ label: '🛠 Report this', run: () => startReport('Could not update task status: ' + (e.message || e), { category: 'Something is broken' }) }] }); return; }
    const left = occ(ds).filter(x => st(x, ds) !== 'done').length;
    if (val === 'done') {
      pose('happy', 3500);
      say(left ? `✅ <b>${escH(c.activity)}</b> — done! ${plural(left, 'task')} to go.${c.evidence ? '' : ' 💡 Remember to attach evidence (a link or note) in the Calendar.'}` : `🏆 That was the last one — <b>all of today's tasks are done</b>! Fantastic work${firstName() ? ', ' + escH(firstName()) : ''}!`,
        { pose: 'happy', chips: left ? [{ label: 'Show the rest', run: showToday }] : [{ label: '📆 Look at tomorrow', run: () => showDay(nextWorking(ds), 'Next working day') }] });
    } else say(`🟡 <b>${escH(c.activity)}</b> is now in progress. Focus mode on! 🎧`, { pose: 'talk', fast: true });
    refreshBadge();
  }
  function showDay(ds, label) {
    if (!dataReady()) return;
    const items = occ(ds);
    say(`<p><b>${escH(label)} — ${escH(dayName(ds))}, ${escH(fmtD(ds))}</b>: ${items.length ? plural(items.length, 'task') + ' · ' + hoursOf(items) + 'h planned' : 'nothing scheduled'}.</p>${items.length ? taskListHtml(items, ds, false) : ''}`,
      { chips: [{ label: '📅 Back to today', run: showToday }, { label: '📆 Whole week', run: showWeek }], pose: 'talk' });
  }
  function showWeek() {
    if (!dataReady()) return;
    let ds = today(); if (!workingDay(ds)) ds = nextWorking(ds);
    const rows = [];
    for (let i = 0; i < 5; i++) { const it = occ(ds); const h = hoursOf(it); rows.push(`<li><b>${escH(dayName(ds).slice(0, 3))} ${escH(fmtD(ds))}</b> — ${plural(it.length, 'task')}, ${h}h ${h > TARGET_MAX ? '⚠️ heavy' : h && h < TARGET_MIN ? '· room for more' : h ? '✓' : ''}</li>`); ds = nextWorking(ds); }
    say(`<p>Your next 5 working days:</p><ul>${rows.join('')}</ul><p class="m-muted">Target: ${TARGET_MIN}–${TARGET_MAX} hours per working day (Sun–Thu).</p>`,
      { chips: [{ label: '📅 Today', run: showToday }, { label: '🗓 Open Calendar', run: () => go('calendar') }], pose: 'point' });
  }
  function overdueList() {
    const map = {}; let ds = today(), n = 0;
    for (let i = 0; i < 45 && n < 30; i++) {
      ds = addDays(ds, -1); if (!workingDay(ds)) continue; n++;
      occ(ds).forEach(c => { const s = st(c, ds); if (s !== 'done') { const m = map[c.id || c.activity] || (map[c.id || c.activity] = { c, count: 0, last: ds, blocked: false }); m.count++; if (s === 'blocked') m.blocked = true; } });
    }
    return Object.keys(map).map(k => map[k]).sort((a, b) => b.last.localeCompare(a.last) || b.count - a.count);
  }
  function showOverdue() {
    if (!dataReady()) return;
    const list = overdueList();
    if (!list.length) return say('🎉 Nothing overdue in the last 30 working days. You\'re fully on track!', { pose: 'happy', chips: [{ label: '📅 Today', run: showToday }] });
    const top = list.slice(0, 7);
    say(`<p>⏰ ${plural(list.length, 'activity', 'activities')} have past days not marked Done (last 30 working days):</p>
      <ul>${top.map(m => `<li>${m.blocked ? '⛔ ' : ''}${escH(m.c.activity)} — <b>${m.count}</b> day${m.count > 1 ? 's' : ''}, latest ${escH(fmtD(m.last))}</li>`).join('')}</ul>
      ${list.length > top.length ? `<p class="m-muted">…and ${list.length - top.length} more.</p>` : ''}
      <p class="m-muted">If the work was done, update it in the Calendar (click the day) and add evidence — it counts toward your scorecard.</p>`,
    { chips: [{ label: '🗓 Open Calendar', run: () => go('calendar'), cls: 'solid' }, { label: '📋 My Tasks', run: () => go('tasks') }], pose: 'concern' });
  }
  function showProgress() {
    if (!dataReady()) return;
    const ds = today();
    if (!workingDay(ds)) return showToday();
    const items = occ(ds), done = items.filter(c => st(c, ds) === 'done'), hrs = hoursOf(items), dh = hoursOf(done);
    const verdict = hrs < TARGET_MIN ? `That's below the ${TARGET_MIN}–${TARGET_MAX}h target — consider adding planned or innovative work.` : hrs > TARGET_MAX ? 'That\'s above the 10h target — check whether something can move to another day.' : 'Right inside the 8–10h target. 👌';
    say(`<p>Today: <b>${done.length}/${items.length}</b> tasks done, <b>${dh}h of ${hrs}h</b> planned.</p><p>${verdict}</p>`,
      { chips: [{ label: '📅 Show tasks', run: showToday }, { label: '🗓 Plan my day', run: planDay }], pose: hrs >= TARGET_MIN && hrs <= TARGET_MAX ? 'happy' : 'think' });
  }
  function planDay() {
    if (!dataReady()) return;
    const ds = today();
    if (!workingDay(ds)) return showToday();
    const open = occ(ds).filter(c => st(c, ds) !== 'done');
    if (!open.length) return say('Everything for today is already done. 🏆 Use the spare time for something innovative ✦ or to get ahead on tomorrow.', { pose: 'happy' });
    const rank = c => { const s = st(c, ds); return (s === 'blocked' ? 0 : s === 'in_progress' ? 1 : c.category === 'Innovative' ? 2 : c.frequency === 'once' ? 3 : c.frequency === 'monthly' ? 4 : c.frequency === 'weekly' ? 5 : 6); };
    const ordered = open.slice().sort((a, b) => rank(a) - rank(b));
    const now = new Date(); let mins = Math.max(9 * 60, now.getHours() * 60 + Math.ceil(now.getMinutes() / 15) * 15);
    const fmt = m => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
    const rows = ordered.map(c => {
      if (mins >= 13 * 60 && mins < 14 * 60) mins = 14 * 60;
      const dur = Math.max(15, Math.round((Number(c.hours) || 0.5) * 60));
      const from = mins; mins += dur;
      const why = st(c, ds) === 'blocked' ? 'unblock first' : st(c, ds) === 'in_progress' ? 'finish what you started' : c.category === 'Innovative' ? 'deep work while fresh' : c.frequency === 'once' ? 'one-off with a date' : 'routine';
      return `<li><b>${fmt(from)}–${fmt(mins)}</b> ${c.category === 'Innovative' ? '✦ ' : ''}${escH(c.activity)} <span class="m-muted">(${why})</span></li>`;
    });
    say(`<p>Here's a suggested order for the rest of today 🗓 (lunch 13:00–14:00 kept free):</p><ol>${rows.join('')}</ol>
      <p class="m-muted">Logic: blocked → in progress → innovative ✦ → one-off → monthly → weekly → daily routine.</p>${mins > 18 * 60 ? '<p>⚠️ This runs past 18:00 — some items may need to move to tomorrow.</p>' : ''}`,
    { chips: [{ label: '📅 Tick tasks off', run: showToday }], pose: 'think', hold: 2500 });
  }
  function showHolidays() {
    const s = appState(), td = today();
    const next = ((s && s.holidays) || []).filter(h => h.date >= td).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
    const tw = workingDay(td) ? 'Today is a <b>working day</b>.' : (holidayOn(td) ? 'Today is a <b>holiday</b>: ' + escH(holidayOn(td).name) + '.' : 'Today is the <b>weekend</b>.');
    say(`<p>${tw} The weekend is Friday–Saturday.</p>${next.length ? '<p>Upcoming holidays:</p><ul>' + next.map(h => `<li><b>${escH(fmtD(h.date))}</b> (${escH(dayName(h.date))}) — ${escH(h.name)}</li>`).join('') + '</ul>' : '<p>No upcoming holidays are on the list.</p>'}`, { pose: 'happy' });
  }
  const TIPS = [
    'Log work the same day — evidence added on time counts more on your scorecard. 📈',
    'Do innovative ✦ work in the morning, routine work after lunch.',
    'Break anything over 3 hours into smaller activities; it\'s easier to finish and to sign off.',
    'Attach a link as evidence (Drive, post URL, report) — sign-off people approve faster first time.',
    'Check the 🔔 bell at the start and end of the day so sign-off requests never wait.',
    'Mark a task Blocked rather than leaving it silent — and tell me, so I can pass it to the admin.',
    'Plan the week on Sunday morning: ask me “this week” to see where hours are too heavy or too light.'
  ];
  function giveTip() { say('💡 ' + escH(TIPS[Math.floor(Math.random() * TIPS.length)]), { pose: 'happy', chips: [{ label: 'Another tip', run: giveTip }] }); }

  /* ---------- 6d. Report a problem ---------- */
  const CATS = ['Something is broken', 'Data looks wrong', 'Access / permission', 'Suggestion / idea', 'Other'];
  const URG = [{ k: 'low', l: '🟢 Low — can wait' }, { k: 'normal', l: '🟡 Normal' }, { k: 'urgent', l: '🔴 Urgent — blocks my work' }];
  function currentPage() { const v = (typeof ui !== 'undefined' && ui.view) || ''; return viewExists(v) ? viewTitle(v) : (document.title || ''); }
  function ticketId() { const d = new Date(); return 'MY-' + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(); }
  function startReport(text, pre) {
    pre = pre || {};
    const data = { category: pre.category || '', page: pre.page || currentPage(), description: '', urgency: '' };
    const seed = text && norm(text).trim().split(' ').length > 4 && !/^ (report|report a problem|report problem|problem|issue) $/.test(norm(text)) ? text : '';
    if (seed) data.description = seed;
    if (!data.category && seed) { const t = norm(seed); data.category = /access|permission|cant see|cannot see|not allowed|locked/.test(t) ? 'Access / permission' : /wrong|incorrect|mismatch|missing data|duplicate/.test(t) ? 'Data looks wrong' : /suggest|idea|would be nice|feature|could you add/.test(t) ? 'Suggestion / idea' : 'Something is broken'; }
    S.flow = { name: 'report', data, step: '', handle: reportHandle };
    pose('concern', 2500);
    say('<p>Sorry you\'ve hit a snag. 😟 I\'ll pass it to the <b>System Admin</b> — just a few quick questions. (Type <i>cancel</i> to stop.)</p>', { pose: 'concern', fast: true });
    reportNext();
  }
  function reportNext() {
    const f = S.flow; if (!f) return; const d = f.data;
    if (!d.category) { f.step = 'category'; return say('<p><b>1.</b> What kind of problem is it?</p>', { chips: CATS.map(c => ({ label: c, run: () => { d.category = c; reportNext(); } })), pose: 'listen', hold: 0 }); }
    if (!d.description) { f.step = 'description'; return say(`<p><b>2.</b> Please describe it in your own words — what did you do, what happened, what did you expect?</p><p class="m-muted">Page noted: ${escH(d.page || '—')}</p>`, { pose: 'listen', hold: 0, chips: [{ label: '📍 It\'s on a different page', run: () => { f.step = 'page'; say('Which page is it on? (type its name)', { pose: 'listen', hold: 0 }); }, echo: false }] }); }
    if (!d.urgency) { f.step = 'urgency'; return say('<p><b>3.</b> How urgent is it?</p>', { chips: URG.map(u => ({ label: u.l, run: () => { d.urgency = u.k; reportNext(); } })), pose: 'listen', hold: 0 }); }
    f.step = 'confirm';
    const u = URG.find(x => x.k === d.urgency);
    say(`<p>Here's your report — shall I send it?</p><ul><li><b>Type:</b> ${escH(d.category)}</li><li><b>Page:</b> ${escH(d.page || '—')}</li><li><b>Urgency:</b> ${escH(u ? u.l : d.urgency)}</li><li><b>Details:</b> ${escH(d.description)}</li><li><b>From:</b> ${escH(meName() || 'this browser')}</li></ul>`,
      { chips: [{ label: '📨 Send to admin', run: submitReport, cls: 'solid' }, { label: '✏️ Change details', run: () => { d.description = ''; reportNext(); } }, { label: 'Cancel', run: () => { S.flow = null; say('Okay, not sent. 👍', { fast: true, chips: mainChips() }); } }], pose: 'think', hold: 0 });
  }
  function reportHandle(text, t) {
    const f = S.flow, d = f.data;
    if (f.step === 'category') { d.category = CATS.find(c => norm(c).indexOf(t.trim().split(' ')[0]) !== -1) || (t.length > 15 ? 'Other' : ''); if (!d.category) { d.category = 'Other'; } if (t.trim().split(' ').length > 3) d.description = text; return reportNext(); }
    if (f.step === 'page') { d.page = text.trim(); return reportNext(); }
    if (f.step === 'description') { if (text.trim().length < 6) return say('Could you add a little more detail? A sentence or two is perfect. 🙏', { pose: 'listen', hold: 0 }); d.description = text.trim(); return reportNext(); }
    if (f.step === 'urgency') { d.urgency = /urgent|high|asap|block|critical|emergency/.test(t) ? 'urgent' : /low|later|minor|whenever/.test(t) ? 'low' : 'normal'; return reportNext(); }
    if (f.step === 'confirm') { if (/\b(yes|send|ok|okay|sure|yep|confirm|haan|ha)\b/.test(t)) return submitReport(); if (/\b(no|cancel)\b/.test(t)) { S.flow = null; return say('Okay, not sent. 👍', { chips: mainChips() }); } return say('Should I send it? Tap “Send to admin” or type <i>yes</i>.', { hold: 0 }); }
  }
  function localReports() { return lsGet('reports', []); }
  function saveLocal(r) { const all = localReports(); all.unshift(r); lsSet('reports', all.slice(0, 50)); }
  function adminEmails() {
    const c = cloudObj();
    return ((c && c.roster) || []).filter(e => e.role === 'admin' && e.active !== false && e.email).map(e => e.email);
  }
  function mailtoFor(r) {
    const body = `MAYA problem report ${r.ticket}\n\nType: ${r.category}\nUrgency: ${r.urgency}\nPage: ${r.page}\nFrom: ${r.name || '-'}\nTime: ${new Date(r.created_at).toLocaleString()}\n\n${r.description}\n\nBrowser: ${r.user_agent}`;
    return 'mailto:' + encodeURIComponent(adminEmails().join(',')) + '?subject=' + encodeURIComponent('[MMS] ' + r.category + ' — ' + r.ticket) + '&body=' + encodeURIComponent(body);
  }
  async function submitReport() {
    const f = S.flow; if (!f) return; S.flow = null;
    const d = f.data, c = cloudObj();
    const r = { ticket: ticketId(), category: d.category, urgency: d.urgency || 'normal', page: d.page, description: d.description,
      name: meName(), user_agent: navigator.userAgent.slice(0, 250), created_at: new Date().toISOString(), status: 'open' };
    pose('think', 0);
    let where = 'local';
    if (signedIn() && c.sb) {
      try {
        const res = await c.sb.from('maya_reports').insert([{ ticket: r.ticket, category: r.category, urgency: r.urgency, page: r.page, description: r.description, name: r.name, user_agent: r.user_agent }]).select('id');
        if (!res.error) where = 'cloud';
      } catch (e) { /* fall back to local */ }
    }
    r.where = where; saveLocal(r);
    if (where === 'cloud') {
      say(`<p>📨 Sent! Your ticket is <b>${escH(r.ticket)}</b>. The System Admin will see it in their report list.</p><p class="m-muted">Ask me “my reports” any time to check its status.</p>`,
        { pose: 'happy', chips: [{ label: '📋 My reports', run: showMyReports }, { label: '📧 Also e-mail the admin', run: () => { location.href = mailtoFor(r); } }] });
    } else {
      say(`<p>📝 I saved your report as <b>${escH(r.ticket)}</b>${signedIn() ? ', but I couldn\'t reach the admin\'s report list just now' : ' in this browser'}.</p><p>Send it straight to the admin by e-mail — I've written it for you:</p>`,
        { pose: 'concern', chips: [{ label: '📧 E-mail the admin', run: () => { location.href = mailtoFor(r); }, cls: 'solid' }, { label: '📋 Copy report', run: () => copyReport(r) }] });
    }
  }
  function copyReport(r) {
    const txt = `${r.ticket} · ${r.category} · ${r.urgency}\nPage: ${r.page}\nFrom: ${r.name || '-'}\n${r.description}`;
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => say('Copied to the clipboard. 📋', { fast: true, pose: 'happy' }), () => say('Copy didn\'t work in this browser — please select and copy it from above.', { fast: true }));
  }
  const ST_REP = { open: '🟡 Open', in_progress: '🔵 In progress', resolved: '✅ Resolved' };
  async function showMyReports() {
    let list = [];
    const c = cloudObj();
    if (signedIn() && c.sb) {
      try { const res = await c.sb.from('maya_reports').select('ticket,category,urgency,status,admin_note,created_at').eq('enroll', c.me.enroll).order('created_at', { ascending: false }).limit(8); if (!res.error) list = res.data || []; } catch (e) { /* ignore */ }
    }
    const tickets = new Set(list.map(x => x.ticket));
    localReports().forEach(x => { if (!tickets.has(x.ticket) && list.length < 8) list.push(x); });
    if (!list.length) return say('You haven\'t reported any problems yet. 🙂', { chips: [{ label: '🛠 Report a problem', run: () => startReport() }] });
    say(`<p>Your recent reports:</p><ul>${list.map(x => `<li><b>${escH(x.ticket)}</b> · ${escH(x.category)} — ${escH(ST_REP[x.status] || x.status || 'Open')}${x.where === 'local' ? ' <span class="m-muted">(saved in this browser)</span>' : ''}${x.admin_note ? `<br><span class="m-muted">Admin: ${escH(x.admin_note)}</span>` : ''}</li>`).join('')}</ul>`, { pose: 'talk' });
  }
  async function showAdminReports() {
    const c = cloudObj();
    if (signedIn() && !admin()) return say('Only the System Admin can see everyone\'s reports. You can check yours with “my reports”.', { chips: [{ label: '📋 My reports', run: showMyReports }], pose: 'concern' });
    if (!signedIn() || !c.sb) {
      const l = localReports();
      return say(l.length ? `<p>Reports saved in this browser:</p><ul>${l.slice(0, 10).map(x => `<li><b>${escH(x.ticket)}</b> · ${escH(x.category)} · ${escH(x.urgency)} — ${escH(x.description)}</li>`).join('')}</ul>` : 'No reports are saved in this browser.', { pose: 'talk' });
    }
    let res;
    try { res = await c.sb.from('maya_reports').select('id,ticket,name,category,urgency,page,description,status,created_at').neq('status', 'resolved').order('created_at', { ascending: false }).limit(12); } catch (e) { res = { error: e }; }
    if (res.error) return say('I couldn\'t read the report list. Has <code>supabase/maya.sql</code> been run in Supabase?', { pose: 'concern' });
    const rows = res.data || [];
    if (!rows.length) return say('🎉 No open problem reports. All clear!', { pose: 'happy' });
    const urgentFirst = rows.sort((a, b) => (a.urgency === 'urgent' ? 0 : 1) - (b.urgency === 'urgent' ? 0 : 1));
    say(`<p>${plural(rows.length, 'open report')}:</p><ul class="maya-tasks">${urgentFirst.map(x => `<li><span class="t-dot" style="background:${x.urgency === 'urgent' ? '#e11d48' : x.urgency === 'low' ? '#16a34a' : '#f59e0b'}"></span>
      <span class="t-txt"><b>${escH(x.ticket)}</b> · ${escH(x.category)} — ${escH(x.description)}<small>${escH(x.name || '')} · ${escH(x.page || '')} · ${escH(new Date(x.created_at).toLocaleString())} · ${escH(ST_REP[x.status] || x.status)}</small></span>
      ${x.status === 'open' ? `<button type="button" data-maya="${act(() => adminSet(x, 'in_progress'))}">Take</button>` : ''}<button type="button" class="ok" data-maya="${act(() => adminSet(x, 'resolved'))}">Resolve</button></li>`).join('')}</ul>`, { pose: 'point' });
  }
  async function adminSet(x, status) {
    const c = cloudObj();
    const patch = { status };
    if (status === 'resolved') { patch.resolved_at = new Date().toISOString(); patch.resolved_by = meName(); }
    const res = await c.sb.from('maya_reports').update(patch).eq('id', x.id);
    if (res.error) return say('Couldn\'t update ' + escH(x.ticket) + ': ' + escH(res.error.message), { pose: 'concern' });
    say(`${status === 'resolved' ? '✅' : '🔵'} ${escH(x.ticket)} marked ${status === 'resolved' ? 'resolved' : 'in progress'}.`, { pose: 'happy', fast: true });
    refreshBadge();
  }

  /* =====================================================================
     7. Proactive nudges and launcher badge
     ===================================================================== */
  function todayOpenCount() {
    try { const ds = today(); if (!workingDay(ds) || !has('calOccursOn')) return 0; return occ(ds).filter(c => st(c, ds) !== 'done').length; } catch (e) { return 0; }
  }
  async function adminOpenCount() {
    const c = cloudObj();
    if (!signedIn() || !admin() || !c.sb) return 0;
    try { const r = await c.sb.from('maya_reports').select('id', { count: 'exact', head: true }).eq('status', 'open'); return r.error ? 0 : (r.count || 0); } catch (e) { return 0; }
  }
  function refreshBadge() { if (!S.open) updateBadge(); }
  function tourRunning() { return typeof tour !== 'undefined' && tour.on; }
  function nudge() {
    if (S.open || needsSignIn() || gateUp()) { if (gateUp()) setTimeout(nudge, 4000); return; }
    if (tourRunning() || qs('#modalRoot .modal-overlay')) { setTimeout(nudge, 4000); return; }
    const td = today(), n = firstName();
    if (!lsGet('met', false)) {
      bubble(`Hi${n ? ' <b>' + escH(n) + '</b>' : ''}! I'm <b>MAYA</b> 👋 New to the MMS? I can show you around.`, () => guideMenu(), 16000);
      return;
    }
    if (lsGet('greeted', '') === td) return;
    lsSet('greeted', td);
    const open = todayOpenCount();
    if (workingDay(td) && open) { S.unread = open; updateBadge(); bubble(`${greetWord()}${n ? ', <b>' + escH(n) + '</b>' : ''}! You have <b>${plural(open, 'task')}</b> open today. Want a quick plan?`, () => showToday()); }
    adminOpenCount().then(k => { if (k) { S.unread += k; updateBadge(); setTimeout(() => bubble(`🛠 <b>${plural(k, 'problem report')}</b> from users waiting for you.`, () => showAdminReports()), open ? 15000 : 0); } });
  }

  /* =====================================================================
     8. Boot
     ===================================================================== */
  /* MAYA stays out of the way while the sign-in gate is up */
  function gateUp() { const g = qs('#authGate'); return !!(g && !g.hidden && g.getClientRects().length); }
  function watchGate() {
    const up = gateUp();
    if (up && S.open) closePanel();
    elLaunch.hidden = up;
    if (up) elBubble.hidden = true;
  }
  function boot() {
    build();
    watchGate(); setInterval(watchGate, 1200);
    setTimeout(nudge, 3500);
    document.addEventListener('keydown', e => { if (e.altKey && (e.key === 'm' || e.key === 'M')) { e.preventDefault(); toggle(); } });
  }
  window.MAYA = { open: openPanel, close: closePanel, ask: t => { openPanel(); addMe(t); respond(t); }, pose, report: startReport };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
