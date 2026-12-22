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
     1. Avatar — MAYA's own photo brought to life in a round window.
        One canvas renderer (no video, no API): the head sways and nods on
        the neck, she breathes, blinks with her real eyelid skin, moves her
        eyes, and her jaw opens while she talks. Poses steer the motion:
        idle · talk · wave · think · point · happy · concern · listen
     ===================================================================== */
  const PHOTO = (function () {
    const cs = document.currentScript && document.currentScript.src;
    try { return new URL('maya/maya.jpg', cs || location.href).href; } catch (e) { return 'maya/maya.jpg'; }
  })();
  const LIVE = (function () {
    const N = 256;                                   /* internal canvas size */
    const C0 = { x: 160, y: 90, s: 680 };            /* square crop of the 1024 px photo */
    const k = N / C0.s;
    const P = (x, y) => ({ x: (x - C0.x) * k, y: (y - C0.y) * k });
    /* landmarks measured on maya.jpg (head tilted ~9°) */
    const EYES = [
      { c: P(428, 358), rx: 46 * k, ry: 20 * k },
      { c: P(593, 384), rx: 50 * k, ry: 19 * k }
    ];
    const TILT = 9 * Math.PI / 180;
    const ML = P(412, 508), MR = P(560, 532), MC = P(488, 545), CHIN = (660 - C0.y) * k;
    const PIV = P(495, 790), HEAD = { c: P(495, 410), rx: 320 * k, ry: 410 * k };
    let img = null, B, H, W, M, hd = null, ready = false, raf = 0, last = 0;
    const cur = { tilt: 0, dx: 0, dy: 0, gx: 0, gy: 0, lid: 0, talk: 0, sc: 0 };
    const sac = { gx: 0, gy: 0, next: 0 };
    let blinkAt = 0, blinkT = -1, poseNow = 'idle', poseSince = 0, force = null;   /* force: test hook, e.g. { lid: 1 } */
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };

    function load() {
      img = new Image();
      img.onload = () => {
        B = mk(); B.getContext('2d').drawImage(img, C0.x, C0.y, C0.s, C0.s, 0, 0, N, N);
        H = mk(); const h = H.getContext('2d');
        h.drawImage(B, 0, 0);
        h.globalCompositeOperation = 'destination-in';
        h.save(); h.translate(HEAD.c.x, HEAD.c.y); h.scale(HEAD.rx / HEAD.ry, 1);
        const g = h.createRadialGradient(0, 0, HEAD.ry * .62, 0, 0, HEAD.ry);
        g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        h.fillStyle = g; h.fillRect(-HEAD.ry, -HEAD.ry, HEAD.ry * 2, HEAD.ry * 2); h.restore();
        try { hd = h.getImageData(0, 0, N, N); } catch (e) { hd = null; }   /* opened from file:// — no pixel warps */
        W = mk(); M = mk();
        ready = true; qsa('.maya-av').forEach(a => a.classList.add('live'));
        start();
      };
      img.onerror = () => { qsa('.maya-av').forEach(a => a.classList.add('nolive')); };
      img.src = PHOTO;
    }
    const sm = (a, b, f) => a + (b - a) * f;
    const wob = (t, s) => Math.sin(t * .9 + s) * .6 + Math.sin(t * .37 + s * 2.3) * .4;

    function targets(t, p) {
      const T = { tilt: wob(t, 1) * 1.1, dx: wob(t * .7, 4) * .6, dy: 0, gx: sac.gx, gy: sac.gy, lid: 0, talk: 0, sc: 0 };
      const rx = EYES[0].rx, ry = EYES[0].ry;
      if (t > sac.next) { const away = Math.random() < .35; sac.gx = away ? (Math.random() - .5) * rx * .45 : 0; sac.gy = away ? (Math.random() - .5) * ry * .35 : 0; sac.next = t + 1.4 + Math.random() * 3; }
      switch (p) {
        case 'talk': T.talk = 1; T.dy = Math.sin(t * 5.2) * .7; T.tilt += Math.sin(t * 2.6) * .8; T.gx = 0; T.gy = 0; break;
        case 'listen': T.tilt = -2.6 + wob(t, 2) * .4; T.dx = -1.2; T.gx = rx * .04; T.gy = 0; break;
        case 'think': T.tilt = 3.2; T.dx = .8; T.dy = -.6; T.gx = -rx * .3; T.gy = -ry * .5; break;
        case 'point': T.tilt = -2.2; T.dx = -1.6; T.gx = -rx * .36; T.gy = ry * .08; break;
        case 'happy': T.lid = .34; T.dy = -Math.abs(Math.sin(t * 6)) * 2.2; T.sc = .015; T.gx = 0; T.gy = 0; break;
        case 'concern': T.tilt = 3.6; T.gy = ry * .3; T.gx = rx * .05; T.lid = .2; break;
        case 'wave': T.tilt = -3 + Math.sin(t * 4) * 1.2; T.lid = .16; T.dy = -Math.abs(Math.sin(t * 4)) * 1.2; T.gx = 0; T.gy = 0; break;
      }
      return T;
    }
    function blinkAmt(t) {
      if (blinkT < 0 && t > blinkAt) { blinkT = t; blinkAt = t + 2.2 + Math.random() * 4.2 + (Math.random() < .18 ? -1.9 : 0); }
      if (blinkT < 0) return 0;
      const u = (t - blinkT) / .17;
      if (u >= 1) { blinkT = -1; return 0; }
      return Math.sin(u * Math.PI);
    }
    /* move the iris inside each eye */
    function gaze(ctx, gx, gy) {
      if (!hd || (Math.abs(gx) < .15 && Math.abs(gy) < .15)) return;
      EYES.forEach(e => {
        const x0 = Math.floor(e.c.x - e.rx - 1), y0 = Math.floor(e.c.y - e.ry * 1.6), w = Math.ceil(e.rx * 2 + 2), h = Math.ceil(e.ry * 3.2);
        const out = ctx.getImageData(x0, y0, w, h), o = out.data, s = hd.data;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const X = x0 + i, Y = y0 + j, ux = (X - e.c.x) / (e.rx * .9), uy = (Y - e.c.y) / (e.ry * .95), r2 = ux * ux + uy * uy;
          if (r2 >= 1) continue;
          const f = Math.pow(1 - r2, 1.4), sx = Math.round(X - gx * f), sy = Math.round(Y - gy * f);
          const si = (sy * N + sx) * 4, di = (j * w + i) * 4;
          o[di] = s[si]; o[di + 1] = s[si + 1]; o[di + 2] = s[si + 2];
        }
        ctx.putImageData(out, x0, y0);
      });
    }
    /* close the lids: a lid shaded in her own skin tone (sampled under each eye) slides down, lashes at its edge */
    function skinOf(e) {
      if (e.skin) return e.skin;
      let r = 0, g = 0, b = 0, n = 0;
      if (hd) for (let y = Math.round(e.c.y + e.ry * 1.7); y < e.c.y + e.ry * 2.4; y++) for (let x = Math.round(e.c.x - e.rx * .45); x < e.c.x + e.rx * .45; x++) {
        const i = (y * N + x) * 4; r += hd.data[i]; g += hd.data[i + 1]; b += hd.data[i + 2]; n++;
      }
      e.skin = n ? [r / n, g / n, b / n] : [222, 168, 140];
      return e.skin;
    }
    function lids(ctx, amt) {
      if (amt < .02) return;
      EYES.forEach(e => {
        const [r, g, b] = skinOf(e), c = (f, a) => `rgba(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)},${a})`;
        const top = e.c.y - e.ry * 1.25, cover = amt * e.ry * 2.45, yb = top + cover;
        ctx.save();
        ctx.beginPath(); ctx.ellipse(e.c.x, e.c.y, e.rx * 1.06, e.ry * 1.25, TILT, 0, Math.PI * 2); ctx.clip();
        ctx.filter = 'blur(.6px)';
        const gr = ctx.createLinearGradient(0, top, 0, yb);
        gr.addColorStop(0, c(.86, 1)); gr.addColorStop(.55, c(.97, 1)); gr.addColorStop(1, c(.9, 1));
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.moveTo(e.c.x - e.rx * 1.2, top - 4);
        ctx.lineTo(e.c.x + e.rx * 1.2, top - 4);
        ctx.lineTo(e.c.x + e.rx * 1.2, yb + Math.tan(TILT) * e.rx);
        ctx.quadraticCurveTo(e.c.x, yb + e.ry * .35 * amt, e.c.x - e.rx * 1.2, yb - Math.tan(TILT) * e.rx);
        ctx.closePath(); ctx.fill();
        ctx.filter = 'none';
        if (amt > .25) {
          const sk = Math.tan(TILT) * e.rx;
          ctx.strokeStyle = `rgba(30,15,10,${Math.min(.85, amt)})`; ctx.lineWidth = Math.max(1, e.ry * .2); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(e.c.x - e.rx * .95, yb - sk * .95); ctx.quadraticCurveTo(e.c.x, yb + e.ry * .32 * amt, e.c.x + e.rx * .95, yb + sk * .95); ctx.stroke();
        }
        ctx.restore();
      });
    }
    /* open the jaw: the lower lip and chin slide down, the mouth shows dark inside */
    function jaw(ctx, open) {
      if (!hd || open < .15) return;
      const x0 = Math.floor(ML.x - 3), x1 = Math.ceil(MR.x + 3), mid = (ML.x + MR.x) / 2, half = (MR.x - ML.x) / 2;
      const midY = (ML.y + MR.y) / 2, sag = MC.y - midY;
      const lineAt = x => { const u = (x - mid) / half; return ML.y + (x - ML.x) / (MR.x - ML.x) * (MR.y - ML.y) + sag * Math.max(0, 1 - u * u); };
      const y0 = Math.floor(Math.min(ML.y, MR.y)) - 1, y1 = Math.ceil(CHIN), w = x1 - x0, h = y1 - y0;
      const out = ctx.getImageData(x0, y0, w, h), o = out.data, s = hd.data;
      for (let i = 0; i < w; i++) {
        const X = x0 + i, u = (X - mid) / (half * .92), wx = Math.max(0, 1 - u * u), g = open * wx, ln = lineAt(X), span = CHIN - ln;
        for (let j = 0; j < h; j++) {
          const Y = y0 + j;
          if (Y < ln) continue;
          const di = (j * w + i) * 4;
          if (Y < ln + g) {
            const v = (Y - ln) / Math.max(1, g), shade = 1 - Math.sin(v * Math.PI) * .45;
            o[di] = 92 * shade * (1 - wx * .35); o[di + 1] = 30 * shade; o[di + 2] = 36 * shade;
          } else {
            const sy = Math.round(Y - g * (1 - (Y - ln) / span)), si = (sy * N + X) * 4;
            o[di] = s[si]; o[di + 1] = s[si + 1]; o[di + 2] = s[si + 2];
          }
        }
      }
      ctx.putImageData(out, x0, y0);
    }
    function render(t) {
      const p = poseNow;
      const T = targets(t, p), f = reduce ? 1 : .11;
      Object.keys(cur).forEach(key => { cur[key] = sm(cur[key], T[key], key === 'talk' ? .25 : f); });
      if (force) Object.keys(force).forEach(key => { if (key in cur) cur[key] = force[key]; });
      const w = W.getContext('2d');
      w.clearRect(0, 0, N, N); w.drawImage(H, 0, 0);
      gaze(w, cur.gx, cur.gy);
      const syll = Math.max(0, Math.sin(t * 13) * .6 + Math.sin(t * 21 + 1) * .4 + .15);
      jaw(w, force && force.jaw != null ? force.jaw : cur.talk * syll * 6.2);
      lids(w, Math.min(1, Math.max(cur.lid, reduce || force ? 0 : blinkAmt(t))));
      const m = M.getContext('2d'), br = reduce ? 0 : Math.sin(t * 1.5) * .006;
      m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, N, N);
      m.translate(N / 2, N); m.scale(1 + br * .6 + cur.sc, 1 + br + cur.sc); m.translate(-N / 2, -N);
      m.drawImage(B, 0, 0);
      m.translate(PIV.x + cur.dx, PIV.y + cur.dy); m.rotate(cur.tilt * Math.PI / 180); m.translate(-PIV.x, -PIV.y);
      m.drawImage(W, 0, 0);
      qsa('canvas.mv-c').forEach(c => { if (c.getClientRects().length) { const x = c.getContext('2d'); x.clearRect(0, 0, N, N); x.drawImage(M, 0, 0); } });
    }
    function loop(ms) {
      raf = requestAnimationFrame(loop);
      if (ms - last < 33) return;                     /* ~30 frames a second is plenty */
      last = ms;
      if (document.hidden) return;
      render(ms / 1000);
    }
    function start() { if (!ready || raf) return; if (reduce) { render(0); setInterval(() => render(performance.now() / 1000), 400); return; } raf = requestAnimationFrame(loop); }
    return {
      init: load,
      force(o) { force = o || null; },
      setPose(p) { if (p !== poseNow) { poseNow = p; poseSince = performance.now(); } },
      canvas() { return `<canvas class="mv-c" width="${N}" height="${N}"></canvas>`; }
    };
  })();
  function avatarSVG() {   /* kept name: the markup for one round live avatar */
    return `<span class="maya-av${LIVE ? '' : ''}" data-pose="idle" aria-hidden="true">${LIVE.canvas()}
      <span class="mv-fx"><i class="fx-wave">👋</i><i class="fx-point">👈</i><i class="fx-think"><b></b><b></b><b></b></i><i class="fx-happy">✨</i><i class="fx-happy2">✨</i><i class="fx-talk"><b></b><b></b><b></b></i></span></span>`;
  }
  let poseTimer = null;
  function pose(p, holdMs) {
    qsa('.maya-av').forEach(s => s.setAttribute('data-pose', p));
    LIVE.setPose(p);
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
/* ---- live avatar ---- */
.maya-av { position: relative; display: block; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; container-type: size;
  background: radial-gradient(circle at 35% 30%, #a9dfe6, #5aa6c2 55%, #3f7fa6); }
.maya-av .mv-c { width: 100%; height: 100%; display: block; opacity: 0; transition: opacity .5s ease; }
.maya-av.live .mv-c { opacity: 1; }
.maya-av.nolive::after { content: "M"; position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font: 800 40cqw/1 system-ui, sans-serif; }
.maya-av .mv-fx { position: absolute; inset: 0; pointer-events: none; }
.maya-av .mv-fx > i { position: absolute; display: none; font-style: normal; line-height: 1; filter: drop-shadow(0 1px 2px rgba(0,0,0,.35)); }
.maya-av .fx-wave { left: 4%; bottom: 8%; font-size: 30cqw; transform-origin: 70% 90%; }
.maya-av .fx-point { left: 3%; top: 40%; font-size: 26cqw; }
.maya-av .fx-happy { right: 8%; top: 8%; font-size: 22cqw; } .maya-av .fx-happy2 { left: 10%; top: 18%; font-size: 15cqw; }
.maya-av .fx-think { right: 10%; top: 9%; width: 30cqw; height: 22cqw; }
.maya-av .fx-think b, .maya-av .fx-talk b { position: absolute; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.maya-av .fx-think b:nth-child(1) { width: 6cqw; height: 6cqw; left: 0; bottom: 0; } .maya-av .fx-think b:nth-child(2) { width: 9cqw; height: 9cqw; left: 8cqw; bottom: 6cqw; } .maya-av .fx-think b:nth-child(3) { width: 12cqw; height: 12cqw; left: 18cqw; bottom: 12cqw; }
.maya-av .fx-talk { left: 50%; bottom: 5%; transform: translateX(-50%); width: 24cqw; height: 6cqw; }
.maya-av .fx-talk b { width: 5cqw; height: 5cqw; top: 0; background: rgba(255,255,255,.9); }
.maya-av .fx-talk b:nth-child(1) { left: 0; } .maya-av .fx-talk b:nth-child(2) { left: 9cqw; } .maya-av .fx-talk b:nth-child(3) { left: 18cqw; }
.maya-av[data-pose="wave"] .fx-wave { display: block; animation: mWave .45s ease-in-out infinite alternate; }
.maya-av[data-pose="point"] .fx-point { display: block; animation: mPoint .6s ease-in-out infinite alternate; }
.maya-av[data-pose="think"] .fx-think { display: block; } .maya-av[data-pose="think"] .fx-think b { animation: mDots 1.4s ease-in-out infinite; }
.maya-av[data-pose="think"] .fx-think b:nth-child(2) { animation-delay: .2s; } .maya-av[data-pose="think"] .fx-think b:nth-child(3) { animation-delay: .4s; }
.maya-av[data-pose="happy"] .fx-happy, .maya-av[data-pose="happy"] .fx-happy2 { display: block; animation: mTwinkle .8s ease-in-out infinite alternate; }
.maya-av[data-pose="happy"] .fx-happy2 { animation-delay: .4s; }
.mh-av .maya-av[data-pose="talk"] .fx-talk { display: none; }
.maya-launch .maya-av[data-pose="talk"] .fx-talk { display: block; } .maya-launch .maya-av[data-pose="talk"] .fx-talk b { animation: mDot 1s infinite; }
.maya-launch .maya-av[data-pose="talk"] .fx-talk b:nth-child(2) { animation-delay: .15s; } .maya-launch .maya-av[data-pose="talk"] .fx-talk b:nth-child(3) { animation-delay: .3s; }
@keyframes mWave { from { transform: rotate(-18deg); } to { transform: rotate(18deg); } }
@keyframes mDots { 0%,100% { opacity: .35; } 50% { opacity: 1; } }
@keyframes mPoint { from { transform: translateX(0); } to { transform: translateX(-3cqw); } }
@keyframes mTwinkle { from { transform: scale(.55); opacity: .5; } to { transform: scale(1.15); opacity: 1; } }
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
    LIVE.init();
    watchGate(); setInterval(watchGate, 1200);
    setTimeout(nudge, 3500);
    document.addEventListener('keydown', e => { if (e.altKey && (e.key === 'm' || e.key === 'M')) { e.preventDefault(); toggle(); } });
  }
  window.MAYA = { live: LIVE, open: openPanel, close: closePanel, ask: t => { openPanel(); addMe(t); respond(t); }, pose, report: startReport };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
