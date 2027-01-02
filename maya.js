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
  /* Language: 'en' or 'bn' (the header switch). A Bangla / Banglish message gets a Bangla reply even in English mode. */
  const LANG = { v: lsGet('lang', 'en') === 'bn' ? 'bn' : 'en', msg: false };
  const bn = () => LANG.v === 'bn' || LANG.msg;
  const T = (en, b) => (bn() ? b : en);
  const nB = (n, w) => n + 'টি ' + w;   /* "3টি কাজ" */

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
  /* "Md. First Last" → "First": skip honorific prefixes such as Md / Mohammad / Mr / Dr */
  const firstName = () => { const w = meName().split(' (')[0].split(/\s+/).filter(Boolean); const i = w.findIndex(x => !/^(md|mohammad|mohammed|muhammad|mst|mr|mrs|ms|dr|engr|sk|sheikh)\.?$/i.test(x)); return (i === -1 ? w[0] : w[i]) || ''; };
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
.maya-head .mh-lang { font: 700 12px/1 inherit; width: auto; min-width: 32px; padding: 0 7px; opacity: .75; }
.maya-head .mh-lang.on { background: rgba(255,255,255,.3); opacity: 1; }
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
.maya-fb { display: flex; align-items: center; gap: 4px; margin-top: 6px; padding-top: 5px; border-top: 1px dashed var(--border, #e2e8f0); font-size: 11.5px; color: var(--text-3, #5b6b82); }
.maya-fb span { margin-right: 2px; }
.maya-fb button { border: 1px solid transparent; background: none; border-radius: 8px; padding: 1px 6px; font-size: 14px; line-height: 1.3; cursor: pointer; filter: grayscale(.6); opacity: .8; }
.maya-fb button:hover, .maya-fb button:focus-visible { filter: none; opacity: 1; border-color: var(--border, #e2e8f0); background: var(--surface-2, #f7f9fc); outline: none; }
.maya-quote { border-left: 3px solid var(--primary, #1d4ed8); background: var(--surface-2, #f7f9fc); border-radius: 6px; padding: 6px 9px; margin: 4px 0; }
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
/* voice */
.maya-head .mh-spk .w1, .maya-head .mh-spk .w2 { opacity: .35; }
.maya-head .mh-spk.on { background: rgba(255,255,255,.3); }
.maya-head .mh-spk.on .w1, .maya-head .mh-spk.on .w2 { opacity: 1; }
.maya-form .maya-mic { background: var(--surface-2, #eef2f7); color: var(--text, #0f172a); border: 1px solid var(--border-strong, #cbd5e1); }
.maya-form .maya-attach { background: var(--surface-2, #eef2f7); color: var(--text, #0f172a); border: 1px solid var(--border-strong, #cbd5e1); }
.maya-panel.maya-drop { outline: 3px dashed var(--primary, #1d4ed8); outline-offset: -6px; }
.maya-panel.maya-drop .maya-log::after { content: 'Drop the file here — it stays on this computer'; display: block; text-align: center; padding: 10px; font-weight: 600; color: var(--primary, #1d4ed8); }
.maya-sheet-btn { margin-left: 4px; padding: 0 5px; border: 1px solid var(--border-strong, #cbd5e1); border-radius: 6px; background: var(--surface-2, #eef2f7); cursor: pointer; font-size: 12px; line-height: 18px; }
.maya-form .maya-mic.on { background: #e11d48; color: #fff; border-color: #e11d48; animation: mMic 1.2s ease-out infinite; }
@keyframes mMic { 0% { box-shadow: 0 0 0 0 rgba(225,29,72,.55); } 100% { box-shadow: 0 0 0 12px rgba(225,29,72,0); } }
/* on-screen walkthrough */
.maya-ring { position: fixed; z-index: 2147483000; pointer-events: none; border-radius: 12px; border: 3px solid #f59e0b; box-shadow: 0 0 0 9999px rgba(15,23,42,.42), 0 0 18px 4px rgba(245,158,11,.7); transition: left .25s ease, top .25s ease, width .25s ease, height .25s ease; animation: mRing 1.4s ease-in-out infinite; }
@keyframes mRing { 0%,100% { border-color: #f59e0b; } 50% { border-color: #fde68a; } }
.maya-tip { position: fixed; z-index: 2147483001; background: var(--surface, #fff); color: var(--text, #0f172a); border-radius: 14px; box-shadow: 0 18px 50px rgba(15,23,42,.35); padding: 12px 14px 12px; font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; border: 1px solid var(--border, #e2e8f0); transition: left .25s ease, top .25s ease; animation: mPop .25s ease-out; }
.maya-tip .mt-h { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: var(--text-muted, #64748b); margin-bottom: 6px; }
.maya-tip .mt-av { width: 30px; height: 30px; border-radius: 50%; overflow: hidden; flex: none; background: #dbeafe; }
.maya-tip .mt-av svg, .maya-tip .mt-av canvas, .maya-tip .mt-av img { width: 100%; height: 100%; }
.maya-tip .mt-b { margin: 0 0 10px; }
.maya-tip .mt-btns { display: flex; gap: 6px; justify-content: flex-end; }
.maya-tip .mt-btns button { border: 1px solid var(--border-strong, #cbd5e1); background: var(--surface-2, #f7f9fc); color: inherit; border-radius: 9px; padding: 6px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.maya-tip .mt-btns button.solid { background: var(--primary, #1d4ed8); border-color: var(--primary, #1d4ed8); color: #fff; }
.maya-tip .mt-btns .mt-x { margin-right: auto; }
@media (prefers-reduced-motion: reduce) { .maya-av *, .maya-launch, .maya-panel, .maya-bubble, .maya-ring, .maya-tip, .maya-mic { animation: none !important; transition: none !important; } }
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
    { v: 'mlr', kw: ['marketing led revenue', 'mlr', 'romi', 'revenue report', 'revenue'], d: 'Marketing Led Revenue (ROMI) — reported per brand each month (opens on the 27th, due by the 28th) and signed off by the supervisor.' },
    { v: 'martech', kw: ['martech', 'marketing technology', 'tools', 'tech stack', 'software'], d: 'The MarTech stack: every marketing tool, its owner and adoption status.' },
    { v: 'techbyfunction', kw: ['technology by function', 'tools by function', 'tools for my function'], d: 'Which tools each function is expected to use.' },
    { v: 'governance', kw: ['governance', 'raci', 'policy', 'marketing policy', 'roles and kpis', 'role charter', 'responsible', 'accountable'], d: 'Who is responsible for what: policy, roles & KPIs, role charter and the RACI matrix.' },
    { v: 'evidence', kw: ['evidence', 'documents', 'docs', 'files', 'attachments', 'proof'], d: 'Evidence and documents behind the work.' },
    { v: 'reference', kw: ['glossary', 'reference', 'meaning', 'definition', 'term', 'abbreviation', 'stands for'], d: 'The glossary — what terms like ROMI, CPL, CDP or UTM mean.' },
    { v: 'admin', kw: ['admin panel', 'admin', 'process architecture', 'administration'], d: 'The System Admin\'s panel; Users & Roles and Settings open from here.' },
    { v: 'users', kw: ['users', 'user roles', 'roles', 'permissions', 'add user', 'access rights'], d: 'Users & Roles — who has which role.' },
    { v: 'settings', kw: ['settings', 'preferences', 'holiday list', 'configuration'], d: 'App settings, including the holiday list.' },
    { v: 'gateway', kw: ['brand custodian gateway', 'gateway', 'brand approval', 'custodian'], d: 'The Brand Custodian Gateway per brand.' },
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
    { id: 'extend', kw: ['extend deadline', 'extend the deadline', 'deadline extension', 'change deadline', 'more time to submit'], t: 'Extend a deadline',
      d: 'Give everyone more time for one month\'s KPIs or Marketing Led Revenue: Email Center → Report request → Deadlines → Extend.',
      ok: () => signedIn() && !guest() && cloudObj().me.role === 'admin', run: () => go('requests/reports'), btn: 'Open Deadlines' },
    { id: 'notice', kw: ['email center', 'custom notice', 'send notice', 'send a notice', 'announcement', 'notify everyone', 'notify employees'], t: 'Send a notice',
      d: 'Send a notice to everyone, whole functions or chosen people: Email Center → Custom notice. It reaches their bell and Control Tower at once.',
      ok: () => signedIn() && !guest() && !!(window.NOTICE && NOTICE.canSend()), run: () => go('requests/notice'), btn: 'Open Email Center' },
    { id: 'install', kw: ['install', 'install app', 'install the app', 'install mms', 'download app', 'download the app', 'mobile app', 'phone app', 'desktop app'], t: 'Install the MMS on your PC or phone',
      d: 'Use the MMS like an app, with its own icon and window. It is also under your name (top right) → Install app.',
      ok: () => !!window.MMSPWA && !MMSPWA.installed(), run: () => MMSPWA.install(), btn: 'Install app' },
    { id: 'manual', kw: ['user manual', 'manual', 'my manual', 'know your mms', 'know my mms', 'handbook'], t: 'Know Your MMS, your own manual',
      d: 'Your own user manual: only the pages you have and what you have to do. It is in System Architecture → Know Your MMS.',
      ok: () => allowed('architecture') && !!window.KNOWMMS, run: () => go('architecture/guide'), btn: 'Open my manual' },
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
  function addBotNow(html, chips, fb) {
    const d = document.createElement('div'); d.className = 'maya-msg bot'; d.innerHTML = html; elLog.appendChild(d);
    if (fb) { d.insertAdjacentHTML('beforeend', fbHtml()); d._fb = fb; }
    if (chips && chips.length) { const c = document.createElement('div'); c.className = 'maya-chips'; c.innerHTML = chipsHtml(chips); elLog.appendChild(c); }
    scrollLog();
    if (!S.open) { S.unread++; updateBadge(); }
    return d;
  }
  let queue = Promise.resolve();
  function say(html, opts) {
    opts = opts || {};
    /* The first reply to a typed question gets 👍 / 👎 (not menus, flows or "I didn't get that"). */
    let fb = null;
    if (S.fbQ && !S.flow && !opts.noFb) { fb = { q: S.fbQ, src: opts.fb || S.fbSrc || 'answer' }; }
    S.fbQ = null;
    queue = queue.then(() => new Promise(res => {
      if (!elLog) return res();
      const t = document.createElement('div'); t.className = 'maya-typing'; t.innerHTML = '<i></i><i></i><i></i>'; elLog.appendChild(t); scrollLog();
      pose('talk', 0);
      const plain = html.replace(/<[^>]+>/g, '');
      const wait = opts.fast ? 250 : Math.min(1100, 320 + plain.length * 6);
      setTimeout(() => { t.remove(); addBotNow(html, opts.chips, fb); pose(opts.pose || 'idle', opts.hold); if (!opts.quiet) speak(html); res(); }, wait);
    }));
    return queue;
  }
  function onLogClick(e) {
    const v = e.target.closest('[data-fb]');
    if (v) { vote(v); return; }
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
        <button type="button" data-mh="lang" class="mh-lang" title="বাংলা / English" aria-label="Answer in Bangla" aria-pressed="false">বাং</button>
        <button type="button" data-mh="speak" class="mh-spk" title="Read answers aloud" aria-label="Read answers aloud" aria-pressed="false"${TTS ? '' : ' hidden'}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path class="w1" d="M15.5 8.5a5 5 0 0 1 0 7"/><path class="w2" d="M19 5a10 10 0 0 1 0 14"/></svg></button>
        <button type="button" data-mh="reset" title="Start over" aria-label="Start a new conversation"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>
        <button type="button" data-mh="close" title="Close" aria-label="Close MAYA"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="maya-log" role="log" aria-live="polite"></div>
      <div class="maya-quick"></div>
      <form class="maya-form" autocomplete="off"><textarea rows="1" placeholder="Ask MAYA, or attach a file…" aria-label="Message MAYA"></textarea>
        <input type="file" class="maya-file" hidden aria-hidden="true">
        <button type="button" class="maya-attach" aria-label="Attach a file for MAYA to read" title="Attach Excel, CSV, Word, PDF or an image — it stays on this computer">📎</button>
        <button type="button" class="maya-mic" aria-label="Speak to MAYA" aria-pressed="false" title="Speak (tap again to stop)"${SR ? '' : ' hidden'}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v5"/></svg></button>
        <button type="submit" aria-label="Send"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg></button></form>
      <div class="maya-foot">Works offline · rule-based · no AI model · English, বাংলা, Banglish</div>`;
    document.body.appendChild(elPanel); document.body.appendChild(elBubble); document.body.appendChild(elLaunch);
    elLog = qs('.maya-log', elPanel); elInput = qs('textarea', elPanel);
    elLog.addEventListener('click', onLogClick);
    qs('.maya-quick', elPanel).addEventListener('click', onLogClick);
    elPanel.addEventListener('click', e => { const b = e.target.closest('[data-mh]'); if (!b) return; if (b.dataset.mh === 'close') closePanel(); else if (b.dataset.mh === 'speak') setSpeak(!VOICE.speak); else if (b.dataset.mh === 'lang') { setLang(LANG.v === 'bn' ? 'en' : 'bn'); say(T('Okay — I\'ll answer in <b>English</b> now. 🇬🇧', 'ঠিক আছে — এখন থেকে <b>বাংলায়</b> উত্তর দেব। 🇧🇩'), { fast: true, pose: 'happy', noFb: true, chips: mainChips() }); } else restart(); });
    elMic = qs('.maya-mic', elPanel); elSpk = qs('.mh-spk', elPanel);
    elMic.addEventListener('click', listen);
    const elFile = qs('.maya-file', elPanel);
    elFile.accept = FILES() ? FILES().ACCEPT : '';
    qs('.maya-attach', elPanel).addEventListener('click', () => elFile.click());
    elFile.addEventListener('change', () => { const f = elFile.files && elFile.files[0]; elFile.value = ''; if (f) openFile(f); });
    let dragN = 0;
    elPanel.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].indexOf('Files') !== -1) { dragN++; elPanel.classList.add('maya-drop'); } });
    elPanel.addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; elPanel.classList.remove('maya-drop'); } });
    elPanel.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].indexOf('Files') !== -1) e.preventDefault(); });
    elPanel.addEventListener('drop', e => { dragN = 0; elPanel.classList.remove('maya-drop'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) { e.preventDefault(); openFile(f); } });
    setSpeak(VOICE.speak, true);
    syncLangBtn();
    qs('form', elPanel).addEventListener('submit', e => { e.preventDefault(); send(); });
    elInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    elInput.addEventListener('input', () => { elInput.style.height = 'auto'; elInput.style.height = Math.min(90, elInput.scrollHeight) + 'px'; if (elInput.value.length === 1) pose('listen', 2500); });
    elPanel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } });
    renderQuick();
  }
  function renderQuick() {
    const q = qs('.maya-quick', elPanel);
    q.innerHTML = chipsHtml([
      { label: T('📅 My day', '📅 আমার দিন'), run: () => { addMe(T('My day', 'আমার দিন')); showToday(); }, echo: false },
      { label: T('🧭 Find a page', '🧭 পেজ খুঁজুন'), run: () => { addMe(T('Find a page', 'পেজ খুঁজুন')); findMenu(); }, echo: false },
      { label: T('🚀 Guide', '🚀 গাইড'), run: () => { addMe(T('First-time guide', 'নতুনদের গাইড')); guideMenu(); }, echo: false },
      { label: T('🛠 Report a problem', '🛠 সমস্যা জানান'), run: () => { addMe(T('Report a problem', 'সমস্যা জানাবো')); startReport(); }, echo: false }
    ]);
    qsa('.maya-chip', q).forEach(b => { b.dataset.silent = '1'; });
  }
  function updateBadge() {
    const b = qs('.maya-badge', elLaunch);
    const n = S.open ? 0 : (S.unread || S.attn || 0);
    b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n);
    elLaunch.classList.toggle('pulse', !!n);
  }
  function openPanel() {
    if (S.open) return;
    S.open = true; elPanel.hidden = false; elBubble.hidden = true; S.unread = 0; updateBadge();
    elLaunch.setAttribute('aria-expanded', 'true');
    if (!S.started) { S.started = true; welcome(); }
    loadLearned();
    setTimeout(() => elInput.focus(), 60);
  }
  function closePanel() { hush(); if (VOICE.rec) { try { VOICE.rec.abort(); } catch (e) { /* ignore */ } } S.open = false; elPanel.hidden = true; elLaunch.setAttribute('aria-expanded', 'false'); pose('idle'); elLaunch.focus(); }
  function closePanelOnMobile() { if (window.innerWidth <= 720 && S.open) { S.open = false; elPanel.hidden = true; } }
  function toggle() { if (S.open) closePanel(); else openPanel(); }
  function restart() { S.flow = null; S.acts = {}; S.file = null; S.fileSeq = (S.fileSeq || 0) + 1; S.skipFile = false; elLog.innerHTML = ''; renderQuick(); welcome(true); }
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
    if (VOICE.rec) { try { VOICE.rec.stop(); } catch (e) { /* ignore */ } return; }
    const text = elInput.value.trim();
    if (!text) return;
    elInput.value = ''; elInput.style.height = 'auto';
    addMe(text);
    respond(text);
  }

  /* =====================================================================
     6. Conversation
     ===================================================================== */
  function greetWord() { const h = new Date().getHours(); return h < 12 ? T('Good morning', 'শুভ সকাল') : h < 17 ? T('Good afternoon', 'শুভ অপরাহ্ন') : T('Good evening', 'শুভ সন্ধ্যা'); }
  function mainChips() {
    return [
      { label: T('📅 What\'s on today?', '📅 আজকের কাজ'), run: showToday },
      { label: T('🧭 Find a page', '🧭 পেজ খুঁজুন'), run: findMenu },
      { label: T('🚀 I\'m new here', '🚀 আমি নতুন'), run: guideMenu },
      { label: T('🛠 Report a problem', '🛠 সমস্যা জানান'), run: startReport, cls: 'warn' }
    ].concat(window.SHOWC && SHOWC.mayaMenu && SHOWC.canSendAny() ? [{ label: T('📨 Showcause', '📨 Showcause'), run: () => { const m = SHOWC.mayaMenu(''); say(m.html, { chips: m.chips, noFb: true }); } }] : []).concat(teamOK() ? [{ label: T('📊 Team performance', '📊 টিমের পারফরম্যান্স'), run: () => teamPerformance(' ') }] : []);
  }
  function welcome(again) {
    const n = firstName();
    const met = lsGet('met', false);
    lsSet('met', true);
    pose('wave', 3000);
    say(bn() ? `<p>${greetWord()}${n ? ', <b>' + escH(n) + '</b>' : ''}! 👋 আমি <b>MAYA</b>, আপনার মার্কেটিং অ্যাসিস্ট্যান্ট।</p>
      <p>${again ? 'নতুন করে শুরু — কী করতে পারি?' : met ? 'আবার দেখা হয়ে ভালো লাগলো। কীভাবে সাহায্য করতে পারি?' : 'আমি MMS ঘুরিয়ে দেখাতে পারি, আজকের কাজে সাহায্য করতে পারি, আর সমস্যা হলে System Admin-কে জানাতে পারি।'}</p>`
      : `<p>${greetWord()}${n ? ', <b>' + escH(n) + '</b>' : ''}! 👋 I'm <b>MAYA</b>, your Marketing Assistant for Your Activities.</p>
      <p>${again ? 'Fresh start — what can I do for you?' : met ? 'Good to see you again. How can I help?' : 'I can show you around the MMS, keep you on track with today\'s work, and pass problems to the System Admin.'}</p>`,
    { chips: mainChips(), pose: 'happy', hold: 2500, fast: true });
  }

  const BN_YESNO = { ha: 'yes', haa: 'yes', hya: 'yes', hyaa: 'yes', hae: 'yes', ji: 'yes', jee: 'yes', thik: 'yes', 'thik ache': 'yes', 'হ্যাঁ': 'yes', 'হ্যা': 'yes', 'জি': 'yes', 'ঠিক আছে': 'yes', na: 'no', naa: 'no', 'না': 'no', batil: 'cancel', 'batil koro': 'cancel', 'বাতিল': 'cancel', 'বাতিল করো': 'cancel' };
  function respond(text) {
    const orig = text;
    S.rawText = String(text);   /* flows that keep text as typed (a pasted policy) read this */
    S.seq = (S.seq || 0) + 1;
    const yn = BN_YESNO[nfc(String(text)).trim().toLowerCase()];
    const bn = yn || toEnglish(text);
    if (bn && (!S.flow || yn || bn.split(' ').length <= 4)) text = bn;
    if (!yn) LANG.msg = !!(bn || hasBn(orig));
    const t = norm(text), toks = t.trim().split(' ').filter(Boolean);
    if (S.flow) {
      if (/^ (cancel|stop|quit|exit|nevermind|never mind|abort) $/.test(t)) { S.flow = null; say(T('No problem — cancelled. Anything else?', 'ঠিক আছে — বাতিল করলাম। আর কিছু?'), { chips: mainChips(), pose: 'idle' }); return; }
      S.fbQ = null; S.flow.handle(text, t); return;
    }
    S.fbQ = orig; S.fbSrc = 'answer';
    let feedFn = null; try { feedFn = kbFeed(t, orig); } catch (e) { feedFn = null; }
    if (feedFn) { S.fbSrc = 'file'; S.lastText = orig; return feedFn(); }
    let fileFn = null; try { fileFn = kbFile(text, t, orig); } catch (e) { fileFn = null; }
    if (fileFn && fileFn.sure) { S.fbSrc = 'file'; S.lastText = orig; return fileFn(); }
    const fileLater = fileFn;   /* maybe about the file: MAYA's own answers go first */
    let alertFn = null; try { alertFn = kbAlerts(t, orig); } catch (e) { alertFn = null; }
    if (alertFn) { S.fbSrc = 'alerts'; S.lastText = orig; return alertFn(); }
    loadLearned(); loadPolicies();
    const L = learnedHit(t) || (orig !== text ? learnedHit(norm(orig)) : null);
    if (L && L.s >= .85) { S.lastText = text; return answerLearned(L); }
    const g = glossaryHit(t);
    if (g) { S.fbSrc = 'glossary'; return say(`<p>📖 <b>${escH(g.term)}</b> — ${escH(g.meaning)}</p>`, { pose: 'happy', chips: [{ label: '📚 Open the glossary', run: () => go('reference') }] }); }
    /* showcause: buttons to send one, read and mark the defences, or defend. "what is a showcause" and "where is …" keep their own answers */
    if ((/\bshow ?-?cause[ds]?\b|\bshowcase (him|her|them|someone|an? employee|a team)\b/.test(t) || /শো\s*-?\s*কজ/.test(orig)) && window.SHOWC && SHOWC.mayaMenu && !/\b(what is|whats|meaning|how do|how to|rule|policy)\b/.test(t)) {
      const m = SHOWC.mayaMenu(orig); if (m) { S.fbSrc = 'showcause'; S.lastText = orig; return say(m.html, { chips: m.chips, pose: 'talk', noFb: true }); }
    }
    const intents = rankIntents(t, toks), places = rankPlaces(t, toks);
    const bi = intents[0] || { k: '', s: 0 }, bp = places[0] || { s: 0 };
    const navCue = NAV_CUE.test(t);
    pose('think', 900);
    S.lastText = orig;
    const q0 = { text, t, toks };
    let actFn = null; try { actFn = kbAct(q0, orig); } catch (e) { actFn = null; }
    if (actFn) { S.fbQ = null; return actFn(); }
    let polCmd = null; try { polCmd = kbPolicyLib(q0); } catch (e) { polCmd = null; }
    if (polCmd) { S.fbQ = null; return polCmd(); }
    /* the library: a question an editor linked, one naming a policy, or a full match is answered now; any other match
       waits until MAYA's own answers (reports, tasks, team, search) have had their turn. "where is …" stays navigation. */
    let ph = null;
    if (!(navCue && !POLICY_WORD.test(t))) { try { ph = policyHit(t, orig); } catch (e) { ph = null; } }
    if (ph && (ph.kind === 'link' || ph.full || POLICY_WORD.test(t))) { S.fbSrc = 'policy'; return answerPolicy(ph); }   /* full: every word of the question is in the section */
    let early = null; try { early = kbVoice(q0) || kbWalk(q0) || kbFollowUp(q0) || kbTeam(q0) || kbReports(q0); } catch (e) { early = null; }
    if (early) { S.fbSrc = 'kb'; return early(); }
    let doFn = null; try { doFn = kbDo(q0); } catch (e) { doFn = null; }
    if (doFn) { S.fbQ = null; return doFn(); }
    let srch = null; try { srch = kbSearch(q0) || kbDay(q0); } catch (e) { srch = null; }
    if (srch) return srch();
    if (ph && bi.s < 2) { S.fbSrc = 'policy'; return answerPolicy(ph); }   /* a clear MAYA intent ("report a problem") keeps its action */
    if (navCue && bp.s >= 2) { S.fbSrc = 'place'; return answerPlace(bp, places); }
    if (bi.k === 'report' && bi.s >= 2 && !(navCue && bp.s >= 1.4)) return startReport(text);
    S.fbSrc = 'kb';
    if (!(navCue && bp.s >= 1.4) && kbAnswer(text, t, toks)) return;
    if (fileLater && !(bi.s >= 2 || bp.s >= 2)) { S.fbSrc = 'file'; return fileLater(); }
    S.fbSrc = 'answer';
    if (bi.s < 2 && bp.s < 2 && !navCue) { let web = null; try { web = kbWeb(q0, places); } catch (e) { web = null; } if (web) return web(); }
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
    if (['greet', 'thanks', 'bye', 'help', 'reset', 'report'].indexOf(k) !== -1) S.fbQ = null; else S.fbSrc = 'intent:' + k;
    switch (k) {
      case 'greet': return say(`${greetWord()}${firstName() ? ', ' + escH(firstName()) : ''}! 😊 ${T('What would you like to do?', 'কী করতে চান?')}`, { chips: mainChips(), pose: 'wave' });
      case 'thanks': return say(T('You\'re welcome! I\'m right here in the corner whenever you need me. 💙', 'আপনাকেও ধন্যবাদ! দরকার হলে আমি এই কোণেই আছি। 💙'), { pose: 'happy', chips: [{ label: T('📅 My day', '📅 আমার দিন'), run: showToday }] });
      case 'bye': say(T('Bye for now — good luck with today\'s work! 👋', 'আজকের মতো বিদায় — কাজের জন্য শুভকামনা! 👋'), { pose: 'wave' }); setTimeout(closePanel, 2200); return;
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
    if (bn()) return say(`<p>আমি যা যা পারি — একটায় ট্যাপ করুন বা প্রশ্ন লিখুন:</p>
      <ul><li><b>পেজ খোঁজা</b> — “evidence কোথায় দেবো?”, “ক্যালেন্ডার কোথায়”</li>
      <li><b>দৈনিক কাজ</b> — “আজ আমার কাজ কী”, “কাল কী কাজ”, “বাকি কাজ”, “এই সপ্তাহ”</li>
      <li><b>আমার হয়ে করে দেওয়া</b> — “কাল ৩টায় ২ ঘণ্টার budget review add করো”, “vendor follow-up শেষ”</li>
      <li><b>মিটিং</b> — “কাল বিকেল ৩টায় brand ar rahim er sathe meeting dako”</li>
      ${teamOK() ? '<li><b>টিমের পারফরম্যান্স</b> — “সবার performance কেমন”, “আজ সবার কাজের অগ্রগতি”, “evidence ছাড়া কাজ”</li>' : '<li><b>আমার স্কোর</b> — “my performance”, “evidence ছাড়া আমার কাজ”</li>'}
      <li><b>সাধারণ প্রশ্ন</b> — “inflation কী?” — উত্তর না জানলে উইকিপিডিয়া থেকে খুঁজে দেবো</li>
      <li><b>রিপোর্ট</b> — “নভেম্বরে সবচেয়ে বেশি ROMI কোন ব্র্যান্ড”, “কারা রিপোর্ট জমা দেয়নি”</li>
      <li><b>ফাইল পড়া</b> — 📎 চেপে বা টেনে এনে Excel, CSV, Word, PDF বা ছবি দিন, অথবা Google Sheet-এর লিংক পেস্ট করুন (“Anyone with the link”) — তারপর “মোট revenue”, “ব্র্যান্ড অনুযায়ী গড়”, “budget সম্পর্কে কী বলে”। ফাইল এই কম্পিউটারেই থাকে</li>
      <li><b>অ্যালার্ট</b> — সকালের ব্রিফ, রিপোর্ট ও KPI-র শেষ তারিখ, টিমের সাপ্তাহিক নোট আর হিসাবের বড় পরিবর্তন 🔔 বেলের “MAYA” ট্যাবে দিই; বলুন “আমার অ্যালার্ট” বা “সকালের ব্রিফ বন্ধ করো”</li>
      <li><b>ফাইল থেকে MMS-এ</b> — কাজ আর তারিখসহ প্ল্যান দিয়ে বলুন “এটা ক্যালেন্ডারে যোগ করো”; আগে তালিকা দেখাব। ব্র্যান্ড-ভিত্তিক বিক্রির শিট দিয়ে বলুন “রিপোর্টের সাথে মিলাও”। Brand: “রিপোর্টে বসাও” বললে মোট বিক্রি, GP % আর নতুন গ্রাহক খসড়ায় বসাব</li>
      <li><b>আমার হয়ে করে দাও</b> — একসাথে অনেক: “mark all today's tasks done”, “move all overdue to tomorrow”; KPI অনুমোদন: “KPI অনুমোদন”; রেটিং: “rate Rahim 4 4 5 3 4”; সাইন-অফ: “আমার সাইন-অফ”, “my sign-offs”; ছুটি ও মুভমেন্ট: “৫ ও ৬ জানুয়ারি ছুটি চাই”, “আগামীকাল আউট স্টেশন গাজীপুর”, “cancel my leave”; আগে দেখাব, আপনি পাঠান চাপলে পাঠাব</li>
      <li><b>ভয়েস</b> — 🎙 চেপে বলুন, 🔈 চাপলে আমি পড়ে শোনাবো</li>
      <li><b>সমস্যা</b> — “সমস্যা জানাবো”, “আমার রিপোর্টের কী হলো”</li></ul>
      <p class="m-muted">উপরের <b>বাং</b> বোতাম চেপে বাংলা / English বদলান।</p>`, { chips: mainChips(), pose: 'point' });
    say(`<p>Here's what I can do — tap one or just type your question:</p>
      <ul><li><b>Find pages</b> — “where do I add evidence?”, “open the RACI”</li>
      <li><b>Guide</b> — “I'm new”, “what can my role see?”</li>
      <li><b>Daily work</b> — “my day”, “brief me”, “plan my day”, “overdue”, “this week”, “my busiest day”, “tasks without evidence”</li>
      <li><b>Meetings</b> — “call a meeting with Brand and Rahim tomorrow at 3pm”, “my meetings”</li>
      <li><b>Do it for me</b> — “add budget review on Sunday for 2 hours”, “mark vendor follow-up done”, “start budget planning”, “move the agency review to next Monday”</li>
      <li><b>People</b> — “who is my supervisor”, “who is in Creative”, “tell me about &lt;name&gt;”</li>
      <li><b>Roles & processes</b> — “who is accountable for …”, “KPIs of a brand manager”, “what is C3”, “reserved decisions”</li>
      <li><b>Brands & status</b> — “custodian for AAFL”, “open risks”, “our objectives”, “who owns Power BI”</li>
      <li><b>Rules & dates</b> — “can I use currency?”, “level 2 crisis”, “is 16 Dec a holiday?”, “working days left”</li>
      ${teamOK() ? '<li><b>Team performance</b> (Strategic Planning & CBDO) — “team performance”, “who needs attention”, “brand team progress today”, “how is &lt;name&gt; doing”, “activities without evidence this week” → ↩ Ask for evidence, “evidence requests”</li>' : '<li><b>Your score</b> — “my performance”, “my work without evidence”, “evidence requests for me”</li>'}
      <li><b>Monthly reports</b> — “highest ROMI brand in November”, “which brands have not submitted”, “total marketing led revenue this quarter”, “ROMI of &lt;brand&gt;”, “are we on track”, “why did ROMI drop”, “compare &lt;brand&gt; with &lt;brand&gt;”</li>
      <li><b>Read a file</b> — tap 📎 or drop an Excel, CSV, Word, PDF or image (scans too), or paste a Google Sheet link shared as “Anyone with the link”; then ask “total revenue”, “average ROMI by brand”, “top 5”, “what does it say about budget”. The file never leaves this computer</li>
      <li><b>Alerts</b> — I put your morning brief, report and KPI deadlines, your team's weekly note and big changes in the figures in the 🔔 bell under “MAYA”; say “my alerts”, or “stop the morning brief”</li>
      <li><b>Files into the MMS</b> — give me a plan with activities and dates and say “add this to my calendar”; you see the list first. Give me a sales sheet by brand and say “check this against the reports”. Brand: say “fill my report from this” to put total sales, GP % and new customers into your draft</li>
      <li><b>Do it for me</b> — many at once: “mark all today's tasks done”, “start all today's tasks”, “move all overdue to tomorrow”; KPI approvals: “KPI approvals”; rate a team member: “rate Rahim 4 4 5 3 4”; sign-offs: “my sign-offs”, “approve all sign-offs”; leave and movement: “leave on 5 and 6 Jan for a family event”, “official tour to Chattogram on Monday 9am to 6pm”, “cancel my leave”; I show it first and send it when you tap Send</li>
      <li><b>Evidence breakdown</b> — “evidence breakdown this month”, “my evidence breakdown”</li>
      <li><b>General questions</b> — “what is inflation?” — if nothing in the MMS answers, I look it up on Wikipedia (people, brands and your work are never sent out)</li>
      <li><b>বাংলা</b> — tap <b>বাং</b> at the top and I'll answer in Bangla</li>
      <li><b>Show me how</b> — “show me how to add an activity”, “walk me through calling a meeting”: I light up each button on screen</li>
      <li><b>Search your work</b> — “find activities about Eid in March”, “what did I do last week?”, “search vendor”</li>
      <li><b>Voice</b> — tap 🎙 to speak, 🔈 to hear my answers (“voice Bangla” for Bangla)</li>
      <li><b>বাংলা / Banglish</b> — “amar aj ki kaj”, “আজ আমার কাজ কী”, “calendar kothay”</li>
      <li><b>Problems</b> — “report a problem”, “what happened to my report?”${admin() && signedIn() ? ', “show reports” (admin)' : ''}</li>
      ${admin() ? '<li><b>Teach me</b> (admin) — “teach”, “unanswered questions”, “what have you learned”, “answer ratings”</li>' : ''}
      ${editor() ? '<li><b>Policy library</b> (admins and Strategic Planning) — “add a policy”, “list policies”, “update the leave policy”, “ignored questions”</li>' : ''}</ul>
      <p class="m-muted">Tap 👍 or 👎 under an answer to tell me if it helped.</p>`, { chips: mainChips(), pose: 'point' });
  }
  function fallback(places) {
    S.fbQ = null;
    if (S.lastText) { logUnanswered(S.lastText); S.lastText = ''; }
    const guesses = places.filter(x => x.s >= 0.9).slice(0, 3);
    const chips = guesses.map(g => g.kind === 'place'
      ? { label: '📍 ' + viewTitle(g.p.v), run: () => answerPlace(g, []) }
      : { label: '⚡ ' + g.a.t, run: () => answerPlace(g, []) });
    say(bn() ? `<p>দুঃখিত, ঠিক বুঝতে পারিনি। 🤔 ${guesses.length ? 'এগুলোর কোনোটা কি?' : 'ছোট করে লিখুন — যেমন “ক্যালেন্ডার কোথায়”, “আজ আমার কাজ কী” বা “সমস্যা জানাবো”।'}</p>`
      : `<p>Hmm, I'm not sure I got that. 🤔 ${guesses.length ? 'Did you mean one of these?' : 'Try short phrases like “where is the calendar”, “my day” or “report a problem”.'}</p>`,
      { chips: chips.concat([{ label: T('💡 What can you do?', '💡 তুমি কী কী পারো?'), run: helpMenu }, { label: T('🛠 Report it as a problem', '🛠 সমস্যা হিসেবে জানান'), run: () => startReport(), cls: 'warn' }]), pose: 'concern' });
  }

  /* =====================================================================
     6e. Knowledge answers — logic over the MMS's own data
         1 people · 2 roles & RACI · 3 processes & how-to · 4 brands
         5 status & numbers · 6 my work insights · 7 policy & rules
         8 dates · 9 follow-ups and questions MAYA could not answer
     ===================================================================== */
  const ST = () => appState() || {};
  const arr = k => (Array.isArray(ST()[k]) ? ST()[k] : []);
  const short = n => String(n || '').split(' (')[0];
  const words = t => t.trim().split(' ').filter(w => w && !STOP.has(w) && w.length > 1);
  const overlap = (qw, text) => { const tw = norm(text).trim().split(' '); let s = 0; qw.forEach(w => { if (tw.indexOf(w) !== -1) s += w.length > 3 ? 1.2 : .6; else if (w.length >= 5 && tw.some(x => x.length >= 5 && (x.indexOf(w.slice(0, 5)) === 0))) s += .7; }); return s; };
  function listHtml(items, max) { const n = max || 8; return '<ul>' + items.slice(0, n).map(x => '<li>' + x + '</li>').join('') + '</ul>' + (items.length > n ? `<p class="m-muted">…and ${items.length - n} more.</p>` : ''); }
  function moreChip(items, title) {
    if (items.length <= 8) return [];
    return [{ label: 'Show all ' + items.length, run: () => say(`<p>${escH(title)} — all ${items.length}:</p>` + listHtml(items, 999), { pose: 'talk' }) }];
  }
  function ans(html, opts) { S.lastAns = () => say(html, opts); S.lastChips = (opts && opts.chips) || []; return say(html, opts); }

  /* ---------- 1. People ---------- */
  const NAME_COMMON = new Set(['md', 'mohammad', 'mohammed', 'muhammad', 'mohd', 'sheikh', 'sk', 'al', 'abu', 'abdul', 'and', 'of', 'the', 'head', 'manager', 'officer', 'lead', 'executive', 'senior', 'junior', 'assistant', 'chief', 'director', 'ceo', 'cbdo', 'brand', 'digital', 'creative']);
  let PEOPLE = null;
  function people() {
    if (PEOPLE && PEOPLE._n === ((cloudObj() && cloudObj().roster) || []).length) return PEOPLE;
    const map = {};
    if (typeof EMPLOYEE_DATA !== 'undefined') Object.keys(EMPLOYEE_DATA).forEach(n => { const p = EMPLOYEE_DATA[n].profile || {}; map[short(n)] = { name: short(n), full: n, p, cal: EMPLOYEE_DATA[n].calendar || [] }; });
    const c = cloudObj();
    ((c && c.roster) || []).forEach(e => { if (!e || e.active === false || !e.name) return; const k = short(e.name); const x = map[k] || (map[k] = { name: k, full: e.name, p: {}, cal: [] }); x.r = e; });
    const list = Object.keys(map).map(k => map[k]);
    list.forEach(x => { x.toks = norm(x.name).trim().split(' ').filter(w => w.length >= 3 && !NAME_COMMON.has(w)); });
    list._n = ((c && c.roster) || []).length;
    PEOPLE = list; return list;
  }
  const pDesig = x => x.p.designation || (x.r && x.r.designation) || '';
  const pSection = x => x.p.section || (x.r && typeof FN_KEYS !== 'undefined' && FN_KEYS[x.r.function_key]) || '';
  const pSuper = x => x.p.supervisor || (x.r && x.r.supervisor) || '';
  function canSeePerson(x) { return !signedIn() || (has('canViewPerson') && (canViewPerson(x.full) || canViewPerson(x.name))); }
  function findPeople(toks) {
    const hits = [];
    people().forEach(x => { let s = 0; toks.forEach(w => { if (w.length >= 3 && !NAME_COMMON.has(w) && x.toks.indexOf(w) !== -1) s += 1; }); if (s) hits.push({ x, s }); });
    if (!hits.length) return [];
    const top = Math.max.apply(null, hits.map(h => h.s));
    return hits.filter(h => h.s === top).map(h => h.x);
  }
  function mePerson() {
    const n = signedIn() && cloudObj().me ? short(cloudObj().me.name) : short((ST().profile || {}).name || (has('currentProfileName') ? currentProfileName() : ''));
    return n ? people().find(x => x.name === n) || { name: n, full: n, p: ST().profile || {}, cal: [] } : null;
  }
  function personCard(x) {
    const open = canSeePerson(x), sup = pSuper(x);
    const team = people().filter(y => short(pSuper(y)) === x.name);
    return ans(`<p>👤 <b>${escH(x.name)}</b>${pDesig(x) ? ' — ' + escH(pDesig(x)) : ''}</p>
      <ul>${pSection(x) ? `<li>Function: ${escH(pSection(x))}</li>` : ''}${x.p.sbu ? `<li>Brand: ${escH(x.p.sbu)}</li>` : ''}
      ${open && sup ? `<li>Reports to: ${escH(short(sup))}</li>` : ''}${open && team.length ? `<li>Team: ${team.length} direct report${team.length > 1 ? 's' : ''}</li>` : ''}
      ${open && x.p.location ? `<li>Location: ${escH(x.p.location)}</li>` : ''}</ul>
      ${open && x.p.purpose ? `<p class="m-muted">${escH(String(x.p.purpose).slice(0, 220))}${String(x.p.purpose).length > 220 ? '…' : ''}</p>` : ''}
      ${open ? '' : '<p class="m-muted">More details are limited by your role.</p>'}`,
    { pose: 'talk', chips: (open && has('selectProfile') && EMPLOYEE_DATA && EMPLOYEE_DATA[x.full] && !signedIn() ? [{ label: '📅 Open ' + x.name.split(' ')[0] + '\'s calendar', run: () => { selectProfile(x.full); go('calendar'); } }] : [])
      .concat(open && team.length ? [{ label: '👥 Team of ' + x.name.split(' ')[0], run: () => teamOf(x) }] : []).concat(open && sup ? [{ label: '⬆ ' + short(sup), run: () => { const s = people().find(y => y.name === short(sup)); if (s) personCard(s); else say(escH(sup), {}); } }] : []) });
  }
  function teamOf(x) {
    const team = people().filter(y => short(pSuper(y)) === x.name);
    if (!team.length) return ans(`${escH(x.name)} has no direct reports on file.`, { pose: 'talk' });
    const items = team.map(y => `<b>${escH(y.name)}</b> — ${escH(pDesig(y))}`);
    return ans(`<p>👥 ${escH(x.name)}'s direct reports (${team.length}):</p>` + listHtml(items), { pose: 'point', chips: moreChip(items, x.name + '\'s team') });
  }
  function sectionFor(t) {
    const map = { brand: 'Brand / Portfolio Management', portfolio: 'Brand / Portfolio Management', custodian: 'Brand / Portfolio Management', creative: 'Creative', design: 'Creative', designer: 'Creative', motion: 'Motion & Cinematography', video: 'Motion & Cinematography', cinematography: 'Motion & Cinematography',
      digital: 'Digital Management', ads: 'Digital Management', social: 'Digital Management', ooh: 'OOH & Activation', activation: 'OOH & Activation', posm: 'OOH & Activation', pr: 'PR & Media Management', media: 'PR & Media Management', press: 'PR & Media Management',
      crm: 'CRM, E-Commerce & Contact Center', ecommerce: 'CRM, E-Commerce & Contact Center', 'e-commerce': 'CRM, E-Commerce & Contact Center', contact: 'CRM, E-Commerce & Contact Center', partnership: 'Networking & Partnerships', partnerships: 'Networking & Partnerships', networking: 'Networking & Partnerships', bd: 'Networking & Partnerships',
      strategic: 'Strategic Planning & Analysis', planning: 'Strategic Planning & Analysis', analysis: 'Strategic Planning & Analysis', analytics: 'Strategic Planning & Analysis', cbdo: 'Office of the CBDO' };
    const w = t.trim().split(' ').find(x => map[x]);
    return w ? map[w] : '';
  }
  const isHead = x => /head|lead|chief|cbdo|manager/i.test(pDesig(x));
  function membersOf(sec, headsOnly) {
    let list = people().filter(x => pSection(x) === sec);
    if (!list.length) return ans(`I couldn't find anyone listed in ${escH(sec)}.`, {});
    list = list.sort((a, b) => (isHead(b) - isHead(a)) || a.name.localeCompare(b.name));
    if (headsOnly) { const h = list.filter(isHead); if (h.length) list = h; }
    const items = list.map(y => `<b>${escH(y.name)}</b> — ${escH(pDesig(y))}`);
    return ans(`<p>👥 <b>${escH(sec)}</b>${headsOnly ? ' — who leads it' : ''} (${list.length}):</p>` + listHtml(items), { pose: 'point', chips: moreChip(items, sec) });
  }
  function headcount() {
    const by = {}; people().forEach(x => { const s = pSection(x) || 'Other'; by[s] = (by[s] || 0) + 1; });
    const items = Object.keys(by).sort((a, b) => by[b] - by[a]).map(k => `${escH(k)}: <b>${by[k]}</b>`);
    return ans(`<p>The Marketing team has <b>${people().length}</b> people on file:</p>` + listHtml(items, 12), { pose: 'talk' });
  }
  function mySignoffs() {
    const m = {}; calList().forEach(c => { if (c.signoff) m[c.signoff] = (m[c.signoff] || 0) + 1; });
    const keys = Object.keys(m).sort((a, b) => m[b] - m[a]);
    if (!keys.length) return ans('None of your activities name a sign-off person yet. Set one on each activity in the Calendar.', { chips: [{ label: '🗓 Open Calendar', run: () => go('calendar') }] });
    return ans('<p>Your activities are signed off by:</p>' + listHtml(keys.map(k => `<b>${escH(short(k))}</b> — ${plural(m[k], 'activity', 'activities')}`)), { pose: 'talk' });
  }
  function kbPeople(q) {
    const t = q.t;
    if (/\b(how many people|headcount|team size|how many (employees|members|staff))\b/.test(t) && !sectionFor(t)) return () => headcount();
    if (/\b(my (supervisor|boss|manager|line manager|reporting manager)|who (do|should) i report to|whom do i report)\b/.test(t)) return () => { const m = mePerson(); if (!m || !pSuper(m)) return ans('I don\'t have a supervisor on file for you. ' + (signedIn() ? 'The System Admin can set it in Users & Roles.' : 'Pick your name at the top first.'), { pose: 'concern' }); const s = people().find(y => y.name === short(pSuper(m))); return s ? personCard(s) : ans(`You report to <b>${escH(pSuper(m))}</b>.`, {}); };
    if (/\b(who reports to me|my (team|direct reports|reportees|subordinates))\b/.test(t)) return () => { const m = mePerson(); if (!m) return ans('Pick your name at the top first.', {}); return people().some(y => short(pSuper(y)) === m.name) ? teamOf(m) : ans('You have no direct reports on file.', { pose: 'talk' }); };
    if (/\b(who (signs|approves) (off )?my|my sign ?off|signoff person)\b/.test(t)) return () => mySignoffs();
    const names = findPeople(q.toks);
    const personCue = /\b(who is|whos|about|tell me|what does|profile|contact|designation|works|work)\b/.test(t) || q.toks.filter(w => !STOP.has(w)).length <= 3;
    if (names.length && personCue) {
      if (names.length > 1) return () => ans(`<p>I found ${names.length} people with that name — which one?</p>`, { chips: names.slice(0, 6).map(x => ({ label: x.name, run: () => personCard(x) })), pose: 'think' });
      const x = names[0];
      if (/\b(supervisor|boss|reports to|report to|manager of)\b/.test(t)) return () => { const s = pSuper(x); if (!s || !canSeePerson(x)) return ans(`I can't show ${escH(x.name)}'s reporting line.`, {}); const sp = people().find(y => y.name === short(s)); return sp ? personCard(sp) : ans(`${escH(x.name)} reports to <b>${escH(s)}</b>.`, {}); };
      if (/\b(team|reports|reportees|subordinates)\b/.test(t)) return () => teamOf(x);
      return () => personCard(x);
    }
    const sec = sectionFor(t);
    if (sec && /\b(who|team|members|people|staff|works in|in the|how many|list)\b/.test(t) && !/\b(process|raci|responsible|accountable|kpi|tool|tools|martech)\b/.test(t)) {
      if (/\bhow many\b/.test(t)) return () => ans(`<b>${escH(sec)}</b> has <b>${people().filter(x => pSection(x) === sec).length}</b> people on file.`, { chips: [{ label: 'List them', run: () => membersOf(sec) }] });
      return () => membersOf(sec, /\b(head|lead|leads|in charge|handles|handle|boss)\b/.test(t));
    }
    if (sec && /\b(who (handles|does|runs|leads|manages)|in charge of|contact for)\b/.test(t)) return () => membersOf(sec, true);
    return null;
  }

  /* ---------- 2. Roles, authority, reserved decisions, RACI ---------- */
  function codeLabel(code) { const r = ((ST().raci || {}).roleCodes || []).find(x => x.code === code); return r ? r.label : code; }
  const RACI_L = { R: 'Responsible (does the work)', A: 'Accountable (owns / signs off)', C: 'Consulted', I: 'Informed' };
  function raciStep(qw) {
    let best = null;
    (((ST().raci || {}).tables) || []).forEach(tb => (tb.steps || []).forEach(st => { const s = overlap(qw, st.step) + overlap(qw, tb.title) * .35; if (!best || s > best.s) best = { tb, st, s }; }));
    return best && best.s >= 1.2 ? best : null;
  }
  function raciAnswer(b, want) {
    const by = { R: [], A: [], C: [], I: [] };
    Object.keys(b.st.roles || {}).forEach(code => { const v = String(b.st.roles[code] || '').replace(/[^RACI]/g, ''); v.split('').forEach(l => { if (by[l]) by[l].push(codeLabel(code)); }); });
    const order = want ? [want].concat(['A', 'R', 'C', 'I'].filter(x => x !== want)) : ['A', 'R', 'C', 'I'];
    return ans(`<span class="m-path">${escH(b.tb.title)}</span><p><b>${escH(b.st.step.replace(/^\d+\.\s*/, ''))}</b></p><ul>${order.filter(l => by[l].length).map(l => `<li><b>${l}</b> — ${escH(RACI_L[l])}: ${escH(by[l].join(', '))}</li>`).join('')}</ul>`,
      { pose: 'point', chips: [{ label: '📋 Open the RACI', run: () => go('governance/raci') }] });
  }
  function roleMatch(qw) {
    let best = null;
    arr('roles').forEach(r => { const s = overlap(qw, r.role + ' ' + r.code) + (qw.indexOf(String(r.code).toLowerCase()) !== -1 ? 2 : 0); if (!best || s > best.s) best = { r, s }; });
    return best && best.s >= 1.2 ? best.r : null;
  }
  function kbRoles(q) {
    const t = q.t, qw = words(t);
    const raciCue = /\b(responsible|accountable|consulted|informed|raci|who (approves|signs off|owns|does|decides)|sign ?off on|approval for)\b/.test(t) && !/\bprocess\b|\w-to-\w|\b[cs][1-6]\b/.test(t);
    if (raciCue) {
      const want = /accountable|approves|signs off|owns|decides|sign ?off/.test(t) ? 'A' : /responsible|does/.test(t) ? 'R' : /consulted/.test(t) ? 'C' : /informed/.test(t) ? 'I' : '';
      const cw = qw.filter(w => ['responsible', 'accountable', 'consulted', 'informed', 'raci', 'approves', 'owns', 'decides', 'signs', 'sign', 'off', 'who'].indexOf(w) === -1);
      const b = raciStep(cw);
      if (b) return () => raciAnswer(b, want);
      const tb = (((ST().raci || {}).tables) || []).find(x => cw.some(w => /^[cs][1-6]$/.test(w) && norm(x.title).indexOf(w) !== -1));
      if (tb) return () => ans(`<span class="m-path">${escH(tb.title)}</span>` + listHtml(tb.steps.map(st => { const a = Object.keys(st.roles).filter(c => /A/.test(st.roles[c])).map(codeLabel), r = Object.keys(st.roles).filter(c => /R/.test(st.roles[c])).map(codeLabel); return `${escH(st.step)} — <b>A:</b> ${escH(a.join(', '))} · <b>R:</b> ${escH(r.join(', '))}`; }), 12), { pose: 'point' });
    }
    if (/\b(reserved|who decides|decision rights|escalat)/.test(t)) {
      const list = arr('reserved');
      const hit = list.map(r => ({ r, s: overlap(qw, r.matter) })).sort((a, b) => b.s - a.s)[0];
      if (hit && hit.s >= 1.2 && !/\b(which|list|all)\b/.test(t)) return () => ans(`<p><b>${escH(hit.r.matter)}</b></p><p>Decided by: <b>${escH(hit.r.reserved)}</b><br><span class="m-muted">${escH(hit.r.rule)}</span></p>`, { pose: 'talk' });
      return () => ans('<p>⚖️ Decisions reserved above Marketing:</p>' + listHtml(list.map(r => `${escH(r.matter)} → <b>${escH(r.reserved)}</b>`), 10), { pose: 'talk' });
    }
    if (/\b(authority|can (a|an|the)? ?[a-z ]*(approve|sign|decide)|allowed to approve|approval limit|mandate)\b/.test(t)) {
      const list = arr('authorities');
      const hit = list.map(a => ({ a, s: overlap(qw, a.role) })).sort((x, y) => y.s - x.s)[0];
      if (hit && hit.s >= 1) return () => ans(`<p><b>${escH(hit.a.role)}</b></p><ul><li>Responsibility: ${escH(hit.a.responsibility)}</li><li>Authority: ${escH(hit.a.authority)}</li></ul>`, { pose: 'talk', chips: [{ label: '📋 Role charter', run: () => go('governance') }] });
    }
    if (/\b(kpi|kpis|role|roles|responsibilit|duties|job of|what does (a|an|the))\b/.test(t)) {
      if (/\b(list|all) roles\b|\bwhat roles\b/.test(t)) return () => ans('<p>Roles in the Marketing system:</p>' + listHtml(arr('roles').map(r => `<b>${escH(r.code)}</b> — ${escH(r.role)}`), 20), { pose: 'talk' });
      const r = roleMatch(qw);
      if (r) return () => ans(`<p>🎯 <b>${escH(r.role)}</b> (${escH(r.code)})</p><ul><li>Responsibility: ${escH(r.responsibility)}</li><li>KPIs: ${escH(r.kpi)}</li><li>Sign-off: ${escH(r.signoff)}</li></ul>`, { pose: 'talk', chips: [{ label: '📋 Roles & KPIs', run: () => go('governance') }] });
      const fn = (typeof FUNCTIONS !== 'undefined' ? FUNCTIONS : []).map(f => ({ f, s: overlap(qw, f.name + ' ' + f.owner) })).sort((a, b) => b.s - a.s)[0];
      if (fn && fn.s >= 1.2) return () => ans(`<p>🎯 <b>${escH(fn.f.name)}</b> — owner: ${escH(fn.f.owner)}</p><p>KPIs:</p>${listHtml(fn.f.kpis.map(escH))}<p>Daily work:</p>${listHtml(fn.f.daily.map(escH), 6)}`, { pose: 'talk' });
    }
    return null;
  }

  /* ---------- 3. Processes and how-to ---------- */
  function procCard(p) {
    return ans(`<span class="m-path">${escH(p.type === 'core' ? 'Core process' : 'Support process')} · ${escH(p.pillar || '')}</span>
      <p>⚙️ <b>${escH(p.code)} ${escH(p.name)}</b></p><p>${escH(p.purpose)}</p>
      <ul><li>Owner: ${escH(p.owner)}</li><li>Deputy: ${escH(p.deputy)}</li><li>Process manager: ${escH(p.processManager)}</li><li>Gate: ${escH(p.gate)}</li><li>KPIs: ${escH(p.kpi)}</li><li>Record: ${escH(p.record)}</li>${p.charter ? `<li>Charter: ${escH(p.charter)}</li>` : ''}</ul>`,
    { pose: 'talk', chips: (((ST().raci || {}).tables) || []).filter(tb => norm(tb.title).indexOf(' ' + String(p.code).toLowerCase() + ' ') !== -1).slice(0, 1).map(tb => ({ label: '📋 RACI for ' + p.code, run: () => ans(`<span class="m-path">${escH(tb.title)}</span>` + listHtml(tb.steps.map(st => `${escH(st.step)} — <b>A:</b> ${escH(Object.keys(st.roles).filter(c => /A/.test(st.roles[c])).map(codeLabel).join(', '))}`), 12), { pose: 'point' }) })) });
  }
  const FAQ = [
    { k: ['campaign id', 'scheme id', 'get a campaign id', 'new campaign'], a: 'Every campaign needs a <b>Campaign ID</b> and every trade scheme a <b>Scheme ID</b> from the Campaign & Scheme Register — no Campaign ID, no activation; no Scheme ID, no settlement. Put the Campaign ID in every UTM link too.', v: 'campaigns' },
    { k: ['what evidence', 'evidence counts', 'valid evidence', 'what is evidence', 'add evidence', 'attach evidence', 'proof of work'], a: 'Evidence is a <b>link or short note</b> that proves the work: a Drive file, post URL, report, photo of the POSM, press clipping. Add it on the activity in the Calendar when you mark it Done. Work with evidence, on time and approved first time raises your score.', v: 'calendar' },
    { k: ['sign off work', 'signoff work', 'sign-off process', 'how does sign off', 'approval process', 'how to approve'], a: 'When you mark an activity Done, its <b>sign-off person</b> gets a request under the 🔔 bell. They approve, ask for a revision, or ask for evidence. Approved first time counts best on the scorecard.', v: 'tasks' },
    { k: ['score calculated', 'how is my score', 'scorecard work', 'how scoring works', 'improve my score', 'raise my score'], a: 'The People Scorecard uses only work logged in the MMS from your start day: <b>effectiveness</b> (done, on time, with evidence, approved first time, assigned tasks delivered) and <b>efficiency</b> (hours planned vs the 8–10h day). Log daily, add evidence, and finish assigned tasks.', v: 'people' },
    { k: ['receive task', 'assigned task', 'task assigned to me', 'accept task'], a: 'Tasks assigned to you arrive in <b>My Tasks</b> and under the 🔔 bell. Press <b>Receive</b> to put them into your calendar.', v: 'tasks' },
    { k: ['innovative', 'repetitive', 'difference between innovative'], a: '<b>Innovative ✦</b> work is new ideas, methods and initiatives; <b>Repetitive</b> work is recurring operations, coordination and reporting. Each activity in the Calendar is one or the other.', v: 'calendar' },
    { k: ['change password', 'reset password', 'forgot password'], a: 'Sign out, then on the sign-in screen use <b>Forgot password?</b> — or <b>Email me a one-time code</b>. If your account is locked, report it to the admin.' },
    { k: ['request access', 'need access', 'get access'], a: 'Access follows your role. Tell me what you need and I\'ll send an access request to the System Admin.', act: () => startReport('I need access', { category: 'Access / permission' }) },
    { k: ['delete activity', 'remove task', 'delete task', 'edit task', 'edit activity', 'change task'], a: 'Open the activity in the <b>Calendar</b> (or <b>My Tasks</b>) and use the ✏️ edit or 🗑 delete button on its row.', v: 'calendar' },
    { k: ['recurring', 'repeat task', 'weekly task', 'monthly task', 'frequency'], a: 'When you add an activity, choose its <b>frequency</b>: one-time, daily, weekly (pick the weekdays) or monthly. Tasks never land on Friday, Saturday or a public holiday — they shift to the next working day.', v: 'calendar' },
    { k: ['mlr due', 'marketing led revenue due', 'submit mlr', 'romi report', 'revenue report due', 'when is mlr'], a: 'Marketing Led Revenue is reported <b>per brand each month: a month’s report opens on the 27th and is due by the 28th</b>, then signed off by your supervisor. The Brand Custodians report offline and digital together, and PR reports its own. Digital and the other functions get the sum of the brands they are responsible for.', v: 'mlr' },
    { k: ['offline', 'internet', 'works offline', 'save data', 'where is data saved'], a: signedIn() ? 'Your work saves to the company database as you go — the indicator at the top shows the save state.' : 'In local mode your work is saved in this browser. Signed in, it saves to the company database.' },
    { k: ['notification', 'desktop notification', 'alerts'], a: 'Sign-off requests, approvals and assigned tasks appear under the 🔔 bell. Allow desktop notifications to get them even when the tab is in the background.' }
  ];
  function kbProcess(q) {
    const t = q.t, qw = words(t), procs = arr('processes');
    if (/\b(list|all|what are the|how many) (the )?processes\b|\bprocess architecture\b/.test(t)) return () => ans(`<p>⚙️ The ${procs.length} Marketing processes:</p>` + listHtml(procs.map(p => `<b>${escH(p.code)}</b> ${escH(p.name)} — ${escH(short(p.owner))}`), 12), { pose: 'point' });
    const code = (t.match(/\b([cs][1-6])\b/) || [])[1];
    if (code) { const p = procs.find(x => String(x.code).toLowerCase() === code); if (p) return () => procCard(p); }
    if (/\bprocess\b|\bgate\b|\b(owner|owns|deputy) of\b|-to-/.test(t) || qw.some(w => /^\w+-to-\w+$/.test(w))) {
      const hit = procs.map(p => ({ p, s: overlap(qw.filter(w => w !== 'process'), p.name + ' ' + p.code) })).sort((a, b) => b.s - a.s)[0];
      if (hit && hit.s >= 1.2) return () => procCard(hit.p);
    }
    if (/\b(how|what|when|can|do|does|should|is)\b/.test(t)) {
      const f = FAQ.map(x => ({ x, s: scoreKw(t, q.toks, x.k) })).sort((a, b) => b.s - a.s)[0];
      if (f && f.s >= 3.5) return () => { if (f.x.act) { say(f.x.a, { pose: 'talk' }); return f.x.act(); } return ans(`<p>${f.x.a}</p>`, { pose: 'talk', chips: f.x.v && allowed(f.x.v) ? [{ label: '👉 Open ' + viewTitle(f.x.v), run: () => go(f.x.v) }] : [] }); };
    }
    return null;
  }

  /* ---------- 4. Brands and SKUs ---------- */
  const isActiveGw = s => String(s.gateway || '').toLowerCase() === 'active';
  function sbuCard(s) {
    const yes = v => v ? '✅' : '⬜';
    return ans(`<p>🏢 <b>${escH(s.name)}</b> — ${escH(s.sector)}</p><ul><li>Brand Custodian: <b>${escH(s.custodian || '—')}</b></li><li>Gateway: ${isActiveGw(s) ? '🟢 Active' : '🟡 ' + escH(s.gateway || '—')} · gate ${escH(s.gate || '—')}</li>
      <li>${yes(s.guide)} Brand guide · ${yes(s.icp)} ICP · ${yes(s.kb)} Knowledge base · ${yes(s.audit)} Audit</li><li>KPI template: ${escH(s.kpiTemplate || '—')}</li></ul>`,
    { pose: 'talk', chips: [{ label: '🏛 Open the Gateway', run: () => go('gateway') }] });
  }
  function kbSbu(q) {
    const t = q.t, sb = window.gwVisible ? window.gwVisible(arr('sbus')) : arr('sbus');   /* a Brand Custodian: their own brands */
    if (!sb.length) return null;
    /* a brand that has SKUs: list them */
    const inSbu = window.buOf ? sb.filter(s => { const n = norm(window.buOf(s).name).trim(); return n.length >= 3 && t.indexOf(' ' + n + ' ') !== -1; }) : [];
    if (inSbu.length > 1) return () => ans(`<p>🏢 ${escH(window.buOf(inSbu[0]).name)} has ${inSbu.length} SKUs:</p>` + listHtml(inSbu.map(s => `<b>${escH(s.name)}</b> — ${escH(s.custodian || 'no custodian')} · ${isActiveGw(s) ? '🟢' : '🟡'}`)), { pose: 'point' });
    const hit = inSbu[0] || sb.find(s => { const n = norm(s.name).trim(); return n.length >= 3 && (t.indexOf(' ' + n + ' ') !== -1); });
    if (hit) return () => sbuCard(hit);
    if (/\b(sbu|sbus|gateway|gateways|brands|business units)\b/.test(t)) {
      if (/\b(not active|inactive|pending|to activate|not yet)\b/.test(t)) { const l = sb.filter(s => !isActiveGw(s)); return () => ans(`<p>🟡 ${l.length} brand gateway${l.length !== 1 ? 's are' : ' is'} not active yet:</p>` + listHtml(l.map(s => `<b>${escH(s.name)}</b> — ${escH(s.gateway)} · ${escH(s.custodian || 'no custodian')}`)), { pose: 'concern' }); }
      if (/\b(active|how many|count|status)\b/.test(t)) { const a = sb.filter(isActiveGw); return () => ans(`<p>🏛 <b>${a.length} of ${sb.length}</b> brand gateways are active (${Math.round(a.length / sb.length * 100)}%).</p>` + (a.length < sb.length ? `<p>Not yet: ${sb.filter(s => !isActiveGw(s)).map(s => escH(s.name)).join(', ')}</p>` : ''), { pose: 'talk' }); }
      if (/\b(list|all|which|our)\b/.test(t)) return () => ans(`<p>🏢 ${sb.length} brands:</p>` + listHtml(sb.map(s => `<b>${escH(s.name)}</b> — ${escH(s.sector)} · ${isActiveGw(s) ? '🟢' : '🟡'}`), 15), { pose: 'point' });
    }
    if (/\bcustodian\b/.test(t)) {
      const nm = findPeople(q.toks);
      if (nm.length === 1) { const mine = sb.filter(s => { const e = window.gwIds && nm[0].r; return e ? window.gwIds(s).indexOf(e.enroll) !== -1 : norm(s.custodian).indexOf(' ' + nm[0].toks[0]) !== -1; }); if (mine.length) return () => ans(`<p>${escH(nm[0].name)} is Brand Custodian for:</p>` + listHtml(mine.map(s => `<b>${escH(s.name)}</b> — ${escH(s.sector)}`)), { pose: 'talk' }); }
    }
    return null;
  }

  /* ---------- 5. Status and numbers ---------- */
  function kbStatus(q) {
    const t = q.t, qw = words(t);
    if (/\b(risk|risks|opportunit)/.test(t) && !/\bcrisis\b/.test(t)) {
      let l = arr('risks'); const opp = /opportunit/.test(t);
      l = l.filter(r => opp ? r.category === 'Opportunity' : r.category !== 'Opportunity');
      const open = l.filter(r => !/closed/i.test(r.status));
      const high = /\b(high|top|critical|major|biggest)\b/.test(t);
      const sel = high ? open.filter(r => r.impact === 'High' || r.likelihood === 'High') : open;
      const sort = sel.slice().sort((a, b) => ((b.impact === 'High') + (b.likelihood === 'High')) - ((a.impact === 'High') + (a.likelihood === 'High')));
      const items = sort.map(r => `${r.impact === 'High' && r.likelihood === 'High' ? '🔴' : r.impact === 'High' || r.likelihood === 'High' ? '🟠' : '🟡'} ${escH(r.risk)}<br><span class="m-muted">L ${escH(r.likelihood)} · I ${escH(r.impact)} · ${escH(short(r.owner))}</span>`);
      return () => ans(`<p>${opp ? '🌱' : '⚠️'} <b>${sel.length}</b> ${high ? 'high-rated ' : ''}open ${opp ? 'opportunit' + (sel.length === 1 ? 'y' : 'ies') : 'risk' + (sel.length === 1 ? '' : 's')} (of ${l.length}):</p>` + listHtml(items, 6), { pose: high ? 'concern' : 'talk', chips: moreChip(items, 'Open risks').concat([{ label: '📊 Objectives & Risks', run: () => go('objectives') }]) });
    }
    if (/\b(objective|objectives|targets|goals)\b/.test(t)) return () => ans('<p>🎯 Marketing objectives:</p>' + listHtml(arr('objectives').map(o => `<b>${escH(o.name)}</b> — target ${escH(o.target)}${escH(o.unit || '')}<br><span class="m-muted">${escH(o.statement)}</span>`)), { pose: 'point', chips: [{ label: '📊 Control Tower', run: () => go('dashboard') }] });
    if (/\b(nonconformit\w*|non-conformit\w*|ncs?|corrective actions?|capa)\b/.test(t)) {
      const l = arr('nonconformities').filter(n => !/closed/i.test(n.status));
      const items = l.sort((a, b) => (b.severity === 'high') - (a.severity === 'high')).map(n => `${n.severity === 'high' ? '🔴' : '🟡'} ${escH(n.title)}<br><span class="m-muted">${escH(short(n.owner))} · ${escH(n.correction || '')}</span>`);
      return () => ans(`<p>🧾 <b>${l.length}</b> open nonconformit${l.length === 1 ? 'y' : 'ies'}:</p>` + listHtml(items, 5), { pose: 'concern', chips: moreChip(items, 'Open nonconformities') });
    }
    if (/\b(sign ?offs?|approvals?) (pending|waiting|open|status)|\bpending (sign ?offs?|approvals?)\b|\bsystem sign ?off/.test(t)) {
      const l = arr('signoffs').filter(s => !/signed|approved|done/i.test(s.status));
      return () => ans(`<p>✍️ <b>${l.length}</b> system sign-offs pending:</p>` + listHtml(l.map(s => `${escH(s.item)} — <span class="m-muted">${escH(s.approver)} · ${escH(s.status)}</span>`)), { pose: 'talk' });
    }
    if (/\b(award|awards)\b/.test(t)) {
      const l = arr('awards'), subs = arr('submissions');
      const sbuHit = arr('sbus').find(s => t.indexOf(' ' + norm(s.name).trim() + ' ') !== -1);
      const sel = sbuHit ? l.filter(a => /cross-sector|all/i.test(a.sectorFit + ' ' + a.targetSbus) || norm(a.targetSbus + ' ' + a.sectorFit).indexOf(norm(sbuHit.sector).trim().split(' ')[0]) !== -1) : l;
      const by = {}; l.forEach(a => { by[a.screening] = (by[a.screening] || 0) + 1; });
      const items = sel.map(a => `<b>${escH(a.name)}</b> — ${escH(a.body)} <span class="m-muted">(${escH(a.sectorFit)})</span>`);
      return () => ans(`<p>🏆 ${sbuHit ? `${sel.length} awards fit ${escH(sbuHit.name)}` : `${l.length} awards in the registry`} · screening: ${Object.keys(by).map(k => escH(k) + ' ' + by[k]).join(', ')} · ${subs.length} submission${subs.length === 1 ? '' : 's'}.</p>` + listHtml(items, 6), { pose: 'happy', chips: moreChip(items, 'Awards').concat([{ label: '🏆 Award Registry', run: () => go('registry') }]) });
    }
    const toolCue = /\b(martech|tool|tools|software|platform|stack|adoption)\b/.test(t);
    if (toolCue || /\b(who owns|owner of|who uses|which team uses|what is|which category)\b/.test(t)) {
      const mt = arr('martech');
      const tq = qw.filter(w => ['tool', 'tools', 'who', 'owns', 'owner', 'use', 'uses', 'used', 'team', 'which', 'category', 'martech'].indexOf(w) === -1);
      const toolHit = []; mt.forEach(m => (m.tools || []).forEach(tool => { const sc = overlap(tq, tool); if (sc >= (toolCue ? 1.2 : 1.75)) toolHit.push({ m, tool, s: sc }); }));
      toolHit.sort((x, y) => y.s - x.s);
      if (toolHit.length && !/\b(adoption|how many)\b/.test(t)) { const h = toolHit[0]; return () => ans(`<p>🧰 <b>${escH(h.tool)}</b> is in <b>${escH(h.m.cat)}</b> (${escH(h.m.adopt)}).</p><ul><li>Used by: ${escH((h.m.fn || []).join(', '))}</li><li>Owner: ${escH(h.m.owner || 'not named yet')}</li><li>KPI: ${escH(h.m.kpi)}</li><li>Process: ${escH(h.m.proc)}</li></ul>`, { pose: 'talk', chips: [{ label: '🧰 MarTech Stack', run: () => go('martech') }] }); }
      const sec = toolCue ? sectionFor(t) : '';
      if (sec) {
        const kw = norm(sec).trim().split(' ')[0];
        const hasKw = f => norm(f).indexOf(' ' + kw) !== -1;
        const fnName = (typeof FUNCTIONS !== 'undefined' ? FUNCTIONS : []).map(f => f.name).find(hasKw) || sec;
        const l = mt.filter(m => (m.fn || []).some(f => hasKw(f) || /all functions/i.test(f)));
        return () => ans(`<p>🧰 Tools for <b>${escH(fnName)}</b>:</p>` + listHtml(l.map(m => `<b>${escH(m.cat)}</b> — ${escH((m.tools || []).join(', '))}`), 10), { pose: 'point', chips: [{ label: '🧰 MarTech Stack', run: () => go('martech') }] });
      }
      if (toolCue) { const by = {}; mt.forEach(m => { by[m.adopt] = (by[m.adopt] || 0) + 1; }); const noOwner = mt.filter(m => !m.owner).length; return () => ans(`<p>🧰 MarTech: <b>${mt.length}</b> categories — ${Object.keys(by).map(k => escH(k) + ' ' + by[k]).join(' · ')}.</p><p>${noOwner ? `⚠️ ${noOwner} categor${noOwner === 1 ? 'y has' : 'ies have'} no named owner yet.` : 'Every category has an owner. ✅'}</p>`, { pose: 'talk', chips: [{ label: '🧰 MarTech Stack', run: () => go('martech') }] }); }
    }
    if (/\b(how many|count|number of)\b/.test(t)) {
      const C = [['campaign', 'campaigns', 'campaigns registered'], ['evidence', 'evidence', 'evidence documents'], ['stakeholder', 'stakeholders', 'stakeholder groups'], ['role', 'roles', 'roles mapped'], ['process', 'processes', 'processes'], ['holiday', 'holidays', 'holidays on the list'], ['incident', 'incidents', 'crisis incidents logged'], ['coverage', 'coverage', 'coverage entries']];
      const c = C.find(x => t.indexOf(' ' + x[0]) !== -1);
      if (c) return () => ans(`There ${arr(c[1]).length === 1 ? 'is' : 'are'} <b>${arr(c[1]).length}</b> ${escH(c[2])}.`, { pose: 'talk' });
    }
    return null;
  }

  /* ---------- 6. My work insights ---------- */
  function nextOcc(c, from, days) { let ds = from; for (let i = 0; i < days; i++) { if (workingDay(ds) && has('calOccursOn') && calOccursOn(c, ds)) return ds; ds = addDays(ds, 1); } return ''; }
  function kbMine(q) {
    const t = q.t, mineCue = /\b(my|i|me|mine)\b/.test(t);
    if (!mineCue) return null;
    if (/\b(innovative|repetitive|mix|split|balance|ratio)\b/.test(t)) return () => {
      if (!dataReady()) return;
      const l = calList(), inn = l.filter(c => c.category === 'Innovative'), hr = x => x.reduce((a, c) => a + (Number(c.hours) || 0), 0);
      const pct = Math.round(inn.length / l.length * 100);
      return ans(`<p>✦ <b>${inn.length}</b> innovative and <b>${l.length - inn.length}</b> repetitive activities — <b>${pct}%</b> innovative (${hr(inn)}h vs ${hr(l) - hr(inn)}h by planned hours).</p><p>${pct < 15 ? '💡 That\'s light on innovative work — try adding one improvement idea a week.' : pct > 50 ? 'A strong innovation share — make sure routine work is still covered.' : 'A healthy balance. 👍'}</p>`, { pose: pct < 15 ? 'think' : 'happy' });
    };
    if (/\b(busiest|heaviest|lightest|free(st)? day|least busy)\b/.test(t)) return () => {
      if (!dataReady()) return;
      let ds = today(); if (!workingDay(ds)) ds = nextWorking(ds); const days = [];
      for (let i = 0; i < 10; i++) { const it = occ(ds); days.push({ ds, n: it.length, h: hoursOf(it) }); ds = nextWorking(ds); }
      const light = /lightest|free|least/.test(t); days.sort((a, b) => light ? (a.h - b.h || a.n - b.n) : (b.h - a.h || b.n - a.n));
      const d = days[0];
      return ans(`<p>Your ${light ? 'lightest' : 'busiest'} day in the next 10 working days is <b>${escH(dayName(d.ds))}, ${escH(fmtD(d.ds))}</b>: ${plural(d.n, 'task')}, ${d.h}h planned.</p>`, { pose: 'point', chips: [{ label: 'Show that day', run: () => showDay(d.ds, light ? 'Lightest day' : 'Busiest day') }] });
    };
    if (/\b(without|no|missing) evidence\b|\bevidence missing\b/.test(t)) return () => {
      if (!dataReady()) return;
      const l = calList().filter(c => !c.evidence && ((c.doneOn && Object.keys(c.doneOn).length) || c.status === 'done'));
      if (!l.length) return ans('🎉 Every activity you\'ve marked Done has evidence attached.', { pose: 'happy' });
      const items = l.map(c => `${escH(c.activity)}${c.doneOn ? ` <span class="m-muted">(done ${Object.keys(c.doneOn).length}×)</span>` : ''}`);
      return ans(`<p>📎 <b>${l.length}</b> done activit${l.length === 1 ? 'y has' : 'ies have'} no evidence yet:</p>` + listHtml(items, 6) + '<p class="m-muted">Add a link or note in the Calendar — evidence lifts your scorecard.</p>', { pose: 'concern', chips: moreChip(items, 'No evidence').concat([{ label: '🗓 Open Calendar', run: () => go('calendar') }]) });
    };
    if (/\b(next|when).*(due|deadline|monthly|weekly|report)\b|\b(monthly|weekly) (task|tasks|report|reports|deadline)/.test(t)) return () => {
      if (!dataReady()) return;
      const freq = /weekly/.test(t) ? 'weekly' : /monthly/.test(t) ? 'monthly' : '';
      const qw = words(t).filter(w => ['next', 'when', 'due', 'deadline', 'monthly', 'weekly', 'task', 'tasks', 'my'].indexOf(w) === -1);
      let l = calList().filter(c => !freq ? (c.frequency === 'monthly' || c.frequency === 'weekly' || c.frequency === 'once') : c.frequency === freq);
      if (qw.length) { const m = l.filter(c => overlap(qw, c.activity) >= 1); if (m.length) l = m; }
      const nx = l.map(c => ({ c, ds: nextOcc(c, today(), 70) })).filter(x => x.ds).sort((a, b) => a.ds.localeCompare(b.ds));
      if (!nx.length) return ans('Nothing like that is coming up in the next 10 weeks.', {});
      return ans('<p>📌 Coming up next:</p>' + listHtml(nx.map(x => `<b>${escH(fmtD(x.ds))}</b> (${escH(dayName(x.ds).slice(0, 3))}) — ${escH(x.c.activity)}`), 6), { pose: 'point' });
    };
    if (/\b(how many (tasks|activities)|my (tasks|activities) (count|total)|total (tasks|activities))\b/.test(t)) return () => {
      if (!dataReady()) return;
      const by = {}; calList().forEach(c => { const f = c.frequency || 'once'; by[f] = (by[f] || 0) + 1; });
      return ans(`<p>You have <b>${calList().length}</b> activities: ${Object.keys(by).map(k => `${escH((FREQ_L[k] || k))} ${by[k]}`).join(' · ')}.</p>`, { pose: 'talk' });
    };
    if (/\b(objective|objectives)\b/.test(t)) return () => {
      if (!dataReady()) return;
      const by = {}; calList().forEach(c => { const o = c.objective || 'Not set'; by[o] = (by[o] || 0) + 1; });
      return ans('<p>Your activities by objective:</p>' + listHtml(Object.keys(by).map(k => `${escH(k)}: <b>${by[k]}</b>`)), { pose: 'talk' });
    };
    if (q.date && /\b(was i|did i|doing|work on|worked|tasks on|what (do|did) i have)\b/.test(t)) return () => showDay(q.date, 'Your day');
    return null;
  }
  const FREQ_L = { once: 'One-time', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

  /* ---------- 7. Policy, rules, organisation ---------- */
  function kbPolicy(q) {
    const t = q.t, qw = words(t), oc = ST().orgContext || {};
    if (/\bmission\b/.test(t) && oc.mission) return () => ans(`<p>🎯 <b>Mission:</b> ${escH(oc.mission)}</p>`, { pose: 'happy' });
    if (/\bvision\b/.test(t) && oc.vision) return () => ans(`<p>🔭 <b>Vision:</b> ${escH(oc.vision)}</p>`, { pose: 'happy' });
    if (/\b(our )?values\b/.test(t) && oc.values) return () => ans(`<p>💙 <b>Our values:</b> ${escH(oc.values)}</p>`, { pose: 'happy' });
    if (/\bpillars?\b/.test(t) && oc.pillars) return () => ans(`<p>🏛 <b>Strategic pillars:</b> ${escH(oc.pillars)}</p>`, { pose: 'talk' });
    if (/\b(businesses|sectors|how many businesses|scope)\b/.test(t) && oc.businesses) return () => ans(`<p>🏢 ${escH(oc.businesses)}</p>${oc.inScope ? `<p class="m-muted">In scope: ${escH(oc.inScope)}</p>` : ''}`, { pose: 'talk' });
    if (/\b(purpose of (the )?(system|mms)|why (this|the) (system|mms)|what is (the )?mms)\b/.test(t) && (ST().purpose || {}).statement) return () => ans(`<p>${escH(ST().purpose.statement)}</p>`, { pose: 'talk' });
    if (/\bcrisis\b|\b(l[1-4]|level [1-4])\b|spokesperson|who speaks/.test(t)) {
      const lv = arr('levels'), n = (t.match(/\b(?:l|level )([1-4])\b/) || [])[1];
      const one = n ? lv.find(l => String(l.level).toUpperCase() === 'L' + n) : null;
      if (one) return () => ans(`<p>🚨 <b>${escH(one.level)}</b> — ${escH(one.trigger)}</p><ul><li>Authority: ${escH(one.authority)}</li><li>Response: ${escH(one.response)}</li><li>Spokesperson: ${escH(one.spokesperson)}</li><li>Evidence: ${escH(one.evidence)}</li></ul>`, { pose: 'concern', chips: [{ label: '🚨 Crisis Center', run: () => go('crisis') }] });
      return () => ans('<p>🚨 Crisis levels:</p>' + listHtml(lv.map(l => `<b>${escH(l.level)}</b> — ${escH(l.trigger)}<br><span class="m-muted">${escH(l.authority)} · ${escH(l.response)} · speaks: ${escH(l.spokesperson)}</span>`)), { pose: 'concern', chips: [{ label: '🚨 Crisis Center', run: () => go('crisis') }] });
    }
    if (/\b(guardrail|guardrails|currency|money|taka|bdt|amount|rules?)\b/.test(t) && /\b(can|may|allowed|guardrail|guardrails|rule|rules|use|put|show)\b/.test(t)) {
      const g = arr('guardrails');
      const hit = g.map(x => ({ x, s: overlap(qw, x.guardrail + ' ' + x.how) + (/currency|money|taka|bdt|amount/.test(t) && /currency/i.test(x.guardrail) ? 3 : 0) })).sort((a, b) => b.s - a.s)[0];
      if (hit && hit.s >= 2 && !/\b(all|list|what are)\b/.test(t)) return () => ans(`<p>🛡 Guardrail ${escH(hit.x.no)}: <b>${escH(hit.x.guardrail)}</b></p><p>${escH(hit.x.how)}</p>${/currency/i.test(hit.x.guardrail) ? '<p class="m-muted">The one approved exception is the Marketing Led Revenue report, seen only by the reporting team, approvers, Strategic Planning and management.</p>' : ''}`, { pose: 'concern' });
      return () => ans('<p>🛡 The system guardrails:</p>' + listHtml(g.map(x => `<b>${escH(x.guardrail)}</b> — ${escH(x.how)}`)), { pose: 'talk' });
    }
    if (POLICY_WORD.test(t) || /policy|policies/.test(t)) {
      const gov = () => ans(govHtml(), { pose: 'talk', chips: [{ label: '📜 Open the policy', run: () => go('governance') }] });
      if (/\b(marketing|governance) polic/.test(t) || !POLICY_WORD.test(t)) return gov;
      const bare = /^ (the |our |all |company |a )?(policy|policies|sop|sops|procedure|procedures) $/.test(t), asked = S.lastText || q.text;
      return async () => {
        const P = await loadPolicies();
        if (!P.ok || !P.policies.length) return gov();   /* no library yet: today's answer */
        if (bare) return showPolicies();
        logUnanswered(asked);
        return ans('<p>I couldn\'t find that in the policies I have.</p><p class="m-muted">I\'ve noted the question so the admins can add the answer.</p>', { pose: 'concern', chips: [{ label: '📚 Policy library', run: showPolicies }, { label: '📜 Marketing policy commitments', run: gov }] });
      };
    }
    if (/\btargets? (are )?set|who sets targets|target policy\b/.test(t)) return () => ans('<p>🎯 How targets work:</p>' + listHtml(arr('targetPolicy').map(p => escH(typeof p === 'string' ? p : JSON.stringify(p)))), { pose: 'talk' });
    return null;
  }

  /* ---------- 8. Dates ---------- */
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  function parseDateQ(t) {
    const td = parseD(today()), Y = td.getFullYear();
    let m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    const mk2 = (y, mo, d) => { if (mo < 0 || d < 1 || d > 31) return ''; return iso(new Date(y, mo, d)); };
    m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: (\d{4}))?\b/);
    if (m) return mk2(m[3] ? +m[3] : Y, MON.indexOf(m[2]), +m[1]);
    m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?\b/);
    if (m) return mk2(m[3] ? +m[3] : Y, MON.indexOf(m[1]), +m[2]);
    if (/\btoday\b/.test(t)) return today();
    if (/\btomorrow\b/.test(t)) return addDays(today(), 1);
    if (/\byesterday\b/.test(t)) return addDays(today(), -1);
    m = t.match(/\b(last|next|this|coming)? ?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
    if (m) { const want = WD.indexOf(m[2]), cur = td.getDay(); let d = (want - cur + 7) % 7; if (m[1] === 'last') d = d === 0 ? -7 : d - 7; else if (m[1] === 'next' && d === 0) d = 7; return addDays(today(), d); }
    return '';
  }
  function holidaySearch(qw) {
    const hs = (ST().holidays || []).filter(h => h.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
    const keep = qw.filter(w => ['when', 'next', 'is', 'holiday', 'day', 'date', 'the', 'coming', 'upcoming'].indexOf(w) === -1);
    if (!keep.length) return null;
    const hit = h => { const n = norm(h.name); return keep.some(w => w.length >= 3 && n.indexOf(' ' + w) !== -1) || overlap(keep, h.name) >= 1; };
    return hs.find(hit) || ((ST().holidays || []).some(hit) ? { none: true, name: keep.join(' ') } : null);
  }
  function workingDaysBetween(a, b) { let n = 0, ds = a; while (ds <= b) { if (workingDay(ds)) n++; ds = addDays(ds, 1); } return n; }
  function kbDates(q) {
    const t = q.t, qw = words(t);
    if (/\bworking days\b/.test(t) && /\b(left|remaining|in|this month|how many)\b/.test(t)) {
      const td = parseD(today());
      let y = td.getFullYear(), m = td.getMonth(), left = /\b(left|remaining)\b/.test(t);
      const mi = MON.findIndex(x => new RegExp('\\b' + x).test(t)); if (mi !== -1 && !/this month/.test(t)) { m = mi; if (mi < td.getMonth()) y++; left = left && mi === td.getMonth(); }
      const first = iso(new Date(y, m, 1)), last = iso(new Date(y, m + 1, 0)), from = left ? today() : first;
      const n = workingDaysBetween(from, last), hol = (ST().holidays || []).filter(h => h.date >= from && h.date <= last);
      const label = new Date(y, m, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      return () => ans(`<p>📅 <b>${n}</b> working day${n === 1 ? '' : 's'} ${left ? 'left in' : 'in'} ${escH(label)}${left ? ' (counting today)' : ''}.</p>${hol.length ? '<p class="m-muted">Holidays: ' + hol.map(h => escH(fmtD(h.date) + ' ' + h.name)).join('; ') + '</p>' : ''}`, { pose: 'talk' });
    }
    if (/\b(when is|next|date of|upcoming)\b/.test(t) && /\b(eid|puja|victory|independence|boishakh|new year|shaheed|mother language|milad|barat|qadr|ashura|christmas|may day|uprising|holiday)\b/.test(t)) {
      const h = holidaySearch(qw);
      if (h && h.none) return () => ans(`<p>📅 The next <b>${escH(h.name)}</b> isn't in the holiday list yet — moon-dependent dates are added when the company notice for that year is issued.</p>`, { pose: 'think', chips: [{ label: '📅 Upcoming holidays', run: () => showHolidays() }] });
      if (h) return () => ans(`<p>📅 <b>${escH(h.name)}</b> is on <b>${escH(dayName(h.date))}, ${escH(fmtD(h.date))}</b> — in ${Math.round((parseD(h.date) - parseD(today())) / 864e5)} days.</p>`, { pose: 'happy' });
    }
    const ds = q.date;
    if (ds && /\bnext working day\b/.test(t)) return () => ans(`The next working day after ${escH(fmtD(ds))} is <b>${escH(dayName(nextWorking(ds)))}, ${escH(fmtD(nextWorking(ds)))}</b>.`, { pose: 'talk' });
    if (/\bnext working day\b/.test(t)) return () => ans(`The next working day is <b>${escH(dayName(nextWorking(today())))}, ${escH(fmtD(nextWorking(today())))}</b>.`, { pose: 'talk' });
    if (ds && /\b(holiday|working|work day|workday|off|weekend|open|office)\b/.test(t)) return () => {
      const h = holidayOn(ds), wd = parseD(ds).getDay();
      const txt = h ? `🎉 a public holiday — <b>${escH(h.name)}</b>` : (wd === 5 || wd === 6) ? '🌴 the weekend' : '💼 a <b>working day</b>';
      return ans(`<p><b>${escH(dayName(ds))}, ${escH(fmtD(ds))}</b> is ${txt}.</p>${!workingDay(ds) ? `<p class="m-muted">Next working day: ${escH(dayName(nextWorking(ds)))}, ${escH(fmtD(nextWorking(ds)))}</p>` : ''}`, { pose: 'talk' });
    };
    if (ds && /\b(what day|which day|day is)\b/.test(t)) return () => ans(`${escH(fmtD(ds))} is a <b>${escH(dayName(ds))}</b>.`, { pose: 'talk' });
    if (/\b(what is (the )?date|todays date|what day is (it )?today|date today)\b/.test(t)) return () => ans(`Today is <b>${escH(dayName(today()))}, ${escH(fmtD(today()))}</b>${workingDay(today()) ? ' — a working day.' : '.'}`, { pose: 'talk' });
    if (/\b(what time|time now|current time)\b/.test(t)) return () => ans(`It's <b>${escH(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</b>.`, { pose: 'talk' });
    return null;
  }

  /* ---------- 9. Follow-ups and the "couldn't answer" log ---------- */
  function kbFollow(q) {
    const t = q.t.trim();
    if (/^(more|show more|show all|see more|tell me more|continue|go on)$/.test(t)) {
      const c = (S.lastChips || []).find(x => /^Show all|Show the rest|Another/.test(x.label));
      return () => c ? c.run() : say('That\'s everything I have on that. Ask me something else? 🙂', { pose: 'talk' });
    }
    if (/^(again|repeat|say (that|it) again|repeat that)$/.test(t)) return () => S.lastAns ? S.lastAns() : say('Nothing to repeat yet.', {});
    if (/^(yes|yeah|yep|ok|okay|sure|please|do it|go ahead|haan|ji)$/.test(t) && (S.lastChips || []).length) return () => S.lastChips[0].run();
    if (/^(no|nope|nah|not now|no thanks|na)$/.test(t)) return () => say('Okay! I\'m here if you need anything. 🙂', { pose: 'idle', chips: mainChips() });
    if (/\b(ignored questions|show (the )?ignored|un ?ignore\w*)\b/.test(q.t)) return () => { S.fbQ = null; showIgnored(); };
    if (/\b(unanswered|couldnt answer|could not answer|questions you missed|what did people ask|what did you miss)\b/.test(q.t)) return () => { S.fbQ = null; showUnanswered(); };
    if (/^(teach|teach you|teach maya|teach mode|train|train you|add an answer|add answer|new answer)$/.test(t)) return () => startTeach();
    if (/\b(what (have you|did you) learn\w*|learned answers|learnt answers|taught answers|your answers|answers (i|we) taught)\b/.test(q.t)) return () => { S.fbQ = null; showLearned(); };
    if (/\b(answer ratings|ratings|feedback|thumbs down|thumbs up|rated answers|bad answers|how helpful)\b/.test(q.t)) return () => { S.fbQ = null; showFeedback(); };
    return null;
  }
  /* Who can work the unanswered list and the policy library: the System Admin and Strategic Planning */
  const LEARNJ = () => window.MAYALEARN || null;
  const qk = v => (LEARNJ() ? LEARNJ().qkey(v) : norm(v).trim());
  const myEnroll = () => ((cloudObj() || {}).me || {}).enroll || null;
  const editor = () => signedIn() && !guest() && !!(cloudObj() && cloudObj().me) && (cloudObj().me.function_key === 'sp' || cloudObj().me.role === 'admin');
  /* the older maya.sql: maya_questions without the columns supabase/maya_learning.sql adds */
  const oldCols = e => !!e && (e.code === '42703' || e.code === 'PGRST204' || /column/i.test(e.message || ''));
  const shortQ = k => (k.length > 34 ? k.slice(0, 32) + '…' : k);
  async function logUnanswered(text) {
    const l = lsGet('unanswered', []); l.unshift({ q: String(text).slice(0, 300), at: new Date().toISOString(), page: currentPage() }); lsSet('unanswered', l.slice(0, 100));
    const c = cloudObj();
    if (signedIn() && c.sb) {
      try {
        const row = { question: String(text).slice(0, 300), page: currentPage(), qkey: qk(text) };
        const r = await c.sb.from('maya_questions').insert([row]);
        if (r && r.error && oldCols(r.error)) { delete row.qkey; await c.sb.from('maya_questions').insert([row]); }
      } catch (e) { /* table may not exist yet */ }
    }
  }
  /* open questions → { rows: [question], cloud: true when they came from the database } */
  async function unansweredRows() {
    let rows = [], fromCloud = false;
    const c = cloudObj();
    if (signedIn() && c.sb && (editor() || admin())) {
      try {
        let r = await c.sb.from('maya_questions').select('id,question,status,created_at').eq('status', 'open').order('created_at', { ascending: false }).limit(300);
        if (r.error && oldCols(r.error)) r = await c.sb.from('maya_questions').select('question,created_at').order('created_at', { ascending: false }).limit(300);
        if (!r.error) { rows = (r.data || []).map(x => x.question); fromCloud = true; }
      } catch (e) { /* table may not exist yet */ }
    }
    if (!fromCloud) rows = lsGet('unanswered', []).map(x => x.q);
    return { rows, cloud: fromCloud };
  }
  async function showUnanswered() {
    const U = await unansweredRows(), rows = U.rows;
    const canAct = editor() || (!signedIn() && admin());
    const extra = (admin() ? [{ label: '➕ Teach me something', run: () => startTeach() }] : []).concat(admin() && U.cloud ? [{ label: '👎 Answer ratings', run: showFeedback }] : []);
    if (!rows.length) return ans('No unanswered questions logged yet. 🎉', { pose: 'happy', chips: extra });
    const by = {}, raw = {}; rows.forEach(r => { const k = norm(r).trim(); if (!k) return; by[k] = (by[k] || 0) + 1; if (!raw[k]) raw[k] = r; });
    const keys = Object.keys(by).sort((a, b) => by[b] - by[a]);
    const items = keys.map(k => `“${escH(k)}”${by[k] > 1 ? ` <b>×${by[k]}</b>` : ''}`);
    const chips = canAct ? keys.slice(0, 5).map(k => ({ label: '❓ “' + shortQ(k) + '”', run: () => questionMenu(raw[k]) })) : [];
    return ans(`<p>📝 Questions I couldn't answer${U.cloud ? ' (all users)' : ' (this browser)'}: ${rows.length} in total.</p>` + listHtml(items, 10)
      + (canAct ? '<p class="m-muted">Tap one to answer it' + (editor() ? ', point it to a policy, or ignore it' : '') + '.</p>' : ''), { pose: 'think', chips: chips.concat(extra).concat(moreChip(items, 'Unanswered questions')) });
  }
  function questionMenu(question) {
    const chips = [];
    if (admin()) chips.push({ label: '✏️ Answer it', run: () => startTeach(question) });
    if (editor()) chips.push({ label: '📜 It\'s in a policy', run: () => linkFlow(question) }, { label: '🙈 Ignore', run: () => ignoreWording(question) });
    chips.push({ label: '📝 Back to the list', run: showUnanswered });
    return say(`<p>What should I do with <b>“${escH(question)}”</b>?</p>`, { pose: 'think', hold: 0, chips });
  }
  async function ignoreWording(question) {
    if (!editor()) return say('Only the System Admin and the Strategic Planning team can ignore questions.', { pose: 'concern' });
    const sb = cloudLearn();
    const r = await sb.from('maya_ignored').insert([{ qkey: qk(question), question: String(question).slice(0, 300) }]);
    if (r.error && r.error.code !== '23505') return say(`I couldn't ignore it: ${escH(r.error.message)}. Has <code>supabase/maya_learning.sql</code> been run?`, { pose: 'concern' });
    await settleAsked(question, { status: 'ignored' });
    say(`<p>🙈 Ignored: <b>“${escH(question)}”</b>. I won't list it again, even when someone asks it the same way.</p>`,
      { pose: 'idle', chips: [{ label: '📝 Next unanswered question', run: showUnanswered }, { label: '🙈 Ignored questions', run: showIgnored }] });
  }
  async function showIgnored() {
    if (!editor()) return say('Only the System Admin and the Strategic Planning team can see ignored questions.', { pose: 'concern' });
    const r = await cloudLearn().from('maya_ignored').select('qkey,question,created_at').order('created_at', { ascending: false }).limit(200);
    if (r.error) return say(`I couldn't load them: ${escH(r.error.message)}. Has <code>supabase/maya_learning.sql</code> been run?`, { pose: 'concern' });
    const rows = r.data || [];
    if (!rows.length) return ans('No ignored questions. 🙂', { pose: 'happy', chips: [{ label: '📝 Unanswered questions', run: showUnanswered }] });
    const items = rows.map(x => `“${escH(x.question || x.qkey)}”`);
    const chips = rows.slice(0, 5).map(x => ({ label: '↩️ Un-ignore “' + shortQ(x.question || x.qkey) + '”', run: () => unignore(x.qkey, x.question || x.qkey) }));
    return ans(`<p>🙈 Questions I've been told to ignore (${rows.length}):</p>` + listHtml(items, 10), { pose: 'talk', chips: chips.concat(moreChip(items, 'Ignored questions')) });
  }
  async function unignore(key, question) {
    if (!editor()) return;
    const sb = cloudLearn();
    const r = await sb.from('maya_ignored').delete().eq('qkey', key);
    if (r.error) return say(`I couldn't do that: ${escH(r.error.message)}`, { pose: 'concern' });
    try { await sb.from('maya_questions').update({ status: 'open', settled_by: null, settled_at: null }).eq('qkey', key).eq('status', 'ignored'); } catch (e) { /* ignore */ }
    say(`↩️ <b>“${escH(question)}”</b> is back on the unanswered list.`, { pose: 'idle', fast: true, chips: [{ label: '📝 Unanswered questions', run: showUnanswered }] });
  }


  /* ---------- 10. Answers taught by admins ("teach") ---------- */
  const LEARN = { rows: [], at: 0, busy: null };
  const cloudLearn = () => { const c = cloudObj(); return signedIn() && c && c.sb ? c.sb : null; };
  function loadLearned(force) {
    if (!force && LEARN.busy) return LEARN.busy;
    if (!force && Date.now() - LEARN.at < 5 * 60 * 1000 && LEARN.at) return Promise.resolve(LEARN.rows);
    const sb = cloudLearn();
    LEARN.busy = (async () => {
      let rows = null;
      if (sb) { try { const r = await sb.from('maya_answers').select('id,question,keywords,answer,updated_at').order('updated_at', { ascending: false }).limit(500); if (!r.error) rows = r.data || []; } catch (e) { /* table may not exist yet */ } }
      if (!rows) rows = lsGet('learned', []);
      LEARN.rows = rows.map(prepLearned); LEARN.at = Date.now(); LEARN.busy = null;
      return LEARN.rows;
    })();
    return LEARN.busy;
  }
  function prepLearned(r) {
    const phrases = [r.question].concat(String(r.keywords || '').split(/[,;\n]+/)).map(x => norm(x).trim()).filter(Boolean);
    return Object.assign({}, r, { phrases, pw: phrases.map(p => words(' ' + p + ' ')) });
  }
  /* How well a question matches a taught phrase, 0–1: the share of meaningful
     words the two have in common (exact, or a close spelling). */
  function phraseScore(qw, qt, phrase, pw) {
    if (qt === phrase) return 1;
    if (!pw.length || !qw.length) return 0;
    let hit = 0;
    pw.forEach(w => { if (qw.some(x => x === w || tokMatch(x, w) >= 1.2)) hit++; });
    if (!hit) return 0;
    const sc = hit / Math.max(pw.length, qw.length);
    if (pw.length === 1 && qw.length > 2) return Math.min(sc, .5);
    if (pw.length >= 2 && hit < 2) return Math.min(sc, .5);
    return sc;
  }
  function learnedHit(t) {
    if (!LEARN.rows.length) return null;
    const qt = t.trim(), qw = words(t);
    let best = null;
    LEARN.rows.forEach(r => r.phrases.forEach((p, i) => { const s = phraseScore(qw, qt, p, r.pw[i]); if (s > 0 && (!best || s > best.s)) best = { r, s }; }));
    return best && best.s >= .6 ? best : null;
  }
  function learnedHtml(text) {
    const safe = escH(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return safe.split(/\n{2,}/).map(p => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('');
  }
  function answerLearned(hit) {
    const r = hit.r;
    const chips = admin() ? [{ label: '✏️ Edit this answer', run: () => startTeach(r.question, r) }] : [];
    return ans(learnedHtml(r.answer) + '<p class="m-muted">✍️ Answer from the MMS admin team</p>', { pose: 'happy', chips, fb: 'learned' });
  }
  function kbLearned(q) { const h = learnedHit(q.t); return h ? () => answerLearned(h) : null; }

  /* ---------- 10b. The policy library (supabase/maya_learning.sql part B) ----------
     Editors (the System Admin and Strategic Planning) add policies as text sections.
     MAYA quotes a section word for word, always with its source line, and never rewords it.
     The database decides who may read each policy; the cache is kept per signed-in person. */
  const POL = { key: '', at: 0, busy: null, ok: false, missing: false, policies: [], sections: [], links: [] };
  const SQL_MSG = 'The policy library needs the database — has <code>supabase/maya_learning.sql</code> been run?';
  const ONLY_ED = 'Only the System Admin and the Strategic Planning team can add or change policies.';
  const POLICY_WORD = /\b(policy|policies|sop|sops|procedure|procedures)\b/;
  const AUD = [['all', 'Everyone signed in'], ['staff', 'Staff only'], ['editors', 'Admins and Strategic Planning']];
  const AUD_L = { all: 'Everyone signed in', staff: 'Staff only', editors: 'Admins and Strategic Planning' };
  const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dMonY = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${+m[3]} ${MONS[+m[2] - 1]} ${m[1]}` : escH(String(v || '')); };
  const polWho = () => { const me = (cloudObj() || {}).me || {}; return signedIn() ? [me.enroll, me.role, me.function_key].join('|') : ''; };
  const tableMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));
  function loadPolicies(force) {
    const who = polWho();
    if (!force && POL.busy && POL.key === who) return POL.busy;
    if (!force && POL.key === who && POL.at && Date.now() - POL.at < 5 * 60 * 1000) return Promise.resolve(POL);
    const sb = cloudLearn();
    POL.key = who;
    const job = (async () => {
      const out = { ok: false, missing: false, policies: [], sections: [], links: [] };
      if (sb && who) {
        try {
          const p = await sb.from('maya_policies').select('id,title,owner,version,effective_on,audience,updated_at').limit(500);
          if (p.error) out.missing = tableMissing(p.error);
          else {
            const pols = (p.data || []).slice().sort((a, b) => String(a.title).localeCompare(String(b.title)));
            const byId = {}; pols.forEach(x => { byId[x.id] = x; });
            const ids = pols.map(x => x.id), secs = [];
            let bad = null;
            for (let i = 0; i < ids.length && !bad; i += 5) {   /* ≤200 sections a policy: 5 policies stay under the 1000-row page */
              const s = await sb.from('maya_policy_sections').select('id,policy_id,ord,heading,body').in('policy_id', ids.slice(i, i + 5)).limit(1000);
              if (s.error) bad = s.error; else secs.push(...(s.data || []));
            }
            const l = bad ? null : await sb.from('maya_policy_links').select('id,policy_id,heading,qkey,question').limit(1000);
            if (bad || l.error) out.missing = tableMissing(bad || l.error);
            else {
              out.ok = true; out.policies = pols;
              out.sections = secs.filter(x => byId[x.policy_id]).sort((a, b) => a.policy_id - b.policy_id || a.ord - b.ord).map(x => Object.assign({}, x, { policy: byId[x.policy_id] }));
              out.links = (l.data || []).filter(x => byId[x.policy_id]).map(x => { const qt = norm(x.question).trim(); return Object.assign({}, x, { qt, qw: words(' ' + qt + ' ') }); });
            }
          }
        } catch (e) { /* not reachable: keep today's answers */ }
      }
      if (POL.key === who) Object.assign(POL, out, { at: Date.now(), busy: null });
      return out;
    })();
    POL.busy = job;
    return job;
  }
  const polReady = () => POL.ok && POL.key === polWho() && POL.key !== '';
  /* a question → the section that answers it: a question an editor linked first, then a confident match */
  function policyHit(t, orig) {
    const L = LEARNJ();
    if (!L || !polReady() || !POL.sections.length) return null;
    const tries = [t].concat(orig && norm(orig) !== t ? [norm(orig)] : []);
    let best = null;
    tries.forEach(x => { const qt = x.trim(), qw = words(x); POL.links.forEach(l => { const s = phraseScore(qw, qt, l.qt, l.qw); if (s >= .85 && (!best || s > best.s)) best = { l, s }; }); });
    if (best) {
      const hk = L.headKey(best.l.heading);
      const sec = POL.sections.find(x => x.policy_id === best.l.policy_id && L.headKey(x.heading) === hk);
      if (sec) return { kind: 'link', section: sec, policy: sec.policy, para: L.bestPara(sec.body, best.l.question) };
    }
    const m1 = L.matchSection(t, POL.sections);
    const m2 = orig && orig.trim() !== t.trim() ? L.matchSection(orig, POL.sections) : null;
    const m = m1 && m2 ? (m2.score >= m1.score ? m2 : m1) : (m1 || m2);
    return m ? { kind: 'match', section: m.section, policy: m.section.policy, para: m.para, full: m.cover === 1 && m.words >= 2 } : null;
  }
  const quoteHtml = v => '<div class="maya-quote">' + escH(String(v || '')).split(/\n{2,}/).map(x => '<p>' + x.replace(/\n/g, '<br>') + '</p>').join('') + '</div>';
  function polSource(sec) {
    const p = sec.policy || {}, eff = String(p.effective_on || '').slice(0, 10);
    return `<p class="m-muted">📜 ${escH(p.title)} · ${escH(sec.heading)} · ${escH(p.version)}, effective ${dMonY(eff)}</p>`
      + (eff > today() ? `<p class="m-muted">Takes effect on ${dMonY(eff)}.</p>` : '');
  }
  function answerPolicy(hit) {
    const sec = hit.section, para = hit.para || sec.body;
    const chips = [];
    if (para.length < String(sec.body).length) chips.push({ label: '📖 Show the whole section', run: () => say(quoteHtml(sec.body) + polSource(sec), { pose: 'talk', noFb: true }) });
    chips.push({ label: '📚 Policy library', run: showPolicies });
    return ans(quoteHtml(para) + polSource(sec), { pose: 'talk', chips, fb: 'policy' });
  }
  function govHtml() { return '<p>📜 Marketing policy commitments:</p>' + listHtml(arr('policy').map(p => escH(typeof p === 'string' ? p : (p.text || p.statement || JSON.stringify(p))))); }
  async function showPolicies() {
    if (!signedIn()) return say('Sign in to see the policy library.', { pose: 'talk', noFb: true });
    const P = await loadPolicies(true);
    if (!P.ok) return say(SQL_MSG, { pose: 'concern', noFb: true });
    const items = P.policies.map(p => `<b>${escH(p.title)}</b> · ${escH(p.version)}, effective ${dMonY(p.effective_on)}${editor() && p.audience !== 'all' ? ` <span class="m-muted">(${AUD_L[p.audience] || escH(p.audience)})</span>` : ''}`);
    const chips = editor() ? [{ label: '➕ Add a policy', run: () => startPolicy('add') }] : [];
    const head = items.length ? `<p>📚 The policy library (${items.length}):</p>` + listHtml(items, 10) + '<p class="m-muted">Ask me about any of them, e.g. “how many days of leave do I get”.</p>'
      : `<p>📚 The policy library is empty.${editor() ? ' Add one with “add a policy”.' : ''}</p>`;
    return ans(head + (arr('policy').length ? govHtml() : ''), { pose: 'talk', chips: chips.concat(moreChip(items, 'Policy library')) });
  }
  /* "add a policy", "update the leave policy", "remove the travel policy", "list policies" */
  function polByName(name) {
    const nk = qk(String(name).replace(/\s+(policy|sop|procedure)\s*$/i, '')).trim();
    if (!nk || !polReady()) return null;
    const ps = POL.policies, base = p => qk(p.title).replace(/ (policy|sop|procedure)$/, '');
    return ps.find(p => qk(p.title) === nk) || ps.find(p => base(p) === nk) || ps.find(p => qk(p.title).indexOf(nk) !== -1) || null;
  }
  function kbPolicyLib(q) {
    const t = q.t.trim();
    if (/^(add|new|create|upload) (a |an |the )?(new )?(policy|sop|procedure)( to the (policy )?library)?$|^add (this |it )?to the policy library$/.test(t)) return () => startPolicy('add');
    if (/^(list|show|see|open) (me )?(the |all |our )?(policies|policy library|sops)$|^(the )?policy library$|^(what|which) policies( do (we|you) have| are there)?$|^all policies$/.test(t)) return () => showPolicies();
    if (!editor()) return null;   /* "update the task" from staff is not about the library */
    let m = /^(?:remove|delete) (?:the )?(.+?) (?:policy|sop|procedure)$/.exec(t);
    if (m) { const name = m[1]; return () => withPolicy(name, removePolicy); }
    m = /^(?:update|new version of|upload a new version of|revise) (?:the )?(.+)$/.exec(t);
    if (m && (/ (policy|sop|procedure)$/.test(m[1]) || polByName(m[1]))) { const name = m[1]; return () => withPolicy(name, p => startPolicy('update', p)); }
    return null;
  }
  async function withPolicy(name, fn) {
    if (!editor()) return say(ONLY_ED, { pose: 'concern', noFb: true });
    const P = await loadPolicies(true);
    if (!P.ok) return say(SQL_MSG, { pose: 'concern', noFb: true });
    const p = polByName(name);
    if (!p) return say(`I couldn't find a policy called “${escH(name)}”.`, { pose: 'think', noFb: true, chips: [{ label: '📚 Policy library', run: showPolicies }] });
    return fn(p);
  }
  async function startPolicy(mode, policy) {
    if (!editor()) return say(ONLY_ED, { pose: 'concern', noFb: true });
    const P = await loadPolicies(true);
    if (!P.ok) return say(SQL_MSG, { pose: 'concern', noFb: true });
    const d = { mode, id: policy ? policy.id : null, title: policy ? policy.title : '', owner: policy ? (policy.owner || '') : null, version: '', effective_on: '', audience: policy ? policy.audience : '', sections: null };
    const m = S.file && S.file.model;
    if (m && m.kind === 'doc') useDoc(d, m);
    S.flow = { name: 'policy', data: d, step: '', handle: policyHandle };
    say(mode === 'update' ? `<p>📜 <b>A new version of ${escH(d.title)}.</b> I'll keep its title, owner and readers. (Type <i>cancel</i> to stop.)</p>` : '<p>📜 <b>A new policy.</b> I keep the text only — never the file. (Type <i>cancel</i> to stop.)</p>', { pose: 'listen', fast: true, noFb: true });
    policyNext();
  }
  function useDoc(d, m) {
    const secs = LEARNJ().splitSections(m, d.title);
    if (!secs.length) return false;
    d.sections = secs;
    if (!d.title && m.name) d.title = String(m.name).replace(/\.[^.]+$/, '').slice(0, 200);
    return true;
  }
  function policyNext() {
    const f = S.flow; if (!f || f.name !== 'policy') return; const d = f.data, ask = (h, o) => say(h, Object.assign({ pose: 'listen', hold: 0, noFb: true }, o || {}));
    if (!d.sections) { f.step = 'text'; return ask('<p>Drop a Word or PDF file, or paste the text of the policy.</p><p class="m-muted">I split it into sections by its headings.</p>'); }
    if (!d.title) { f.step = 'title'; return ask('<p>What is the policy called?</p>'); }
    if (d.owner == null) { f.step = 'owner'; return ask('<p>Who owns it — a team or a person? Type <i>skip</i> to leave it blank.</p>'); }
    if (!d.version) { f.step = 'version'; return ask('<p>Which version is this, e.g. <i>v1</i> or <i>2.0</i>?</p>'); }
    if (!d.effective_on) { f.step = 'date'; return ask('<p>When does it take effect? e.g. <i>1 Jan 2027</i></p>'); }
    if (!d.audience) { f.step = 'readers'; return ask('<p>Who can read it?</p>', { chips: AUD.map(([k, l]) => ({ label: l, run: () => { if (S.flow !== f) return; d.audience = k; policyNext(); } })) }); }
    f.step = 'confirm';
    const heads = d.sections.slice(0, 10).map(x => escH(x.heading));
    return say(`<p>Here's what I'll save:</p><ul><li><b>${escH(d.title)}</b> · ${escH(d.version)}, effective ${dMonY(d.effective_on)}</li>${d.owner ? `<li>Owner: ${escH(d.owner)}</li>` : ''}<li>Readers: ${AUD_L[d.audience]}</li><li>${plural(d.sections.length, 'section')}:</li></ul>`
      + listHtml(heads, 10) + (d.sections.length > 10 ? `<p class="m-muted">…and ${d.sections.length - 10} more.</p>` : '') + '<p class="m-muted">If a heading looks wrong, change the text and try again.</p>',
      { pose: 'talk', hold: 0, noFb: true, chips: [{ label: '💾 Save', cls: 'solid', run: () => { if (S.flow === f) savePolicy(); } }, { label: '✏️ Change the text', run: () => { if (S.flow !== f) return; d.sections = null; policyNext(); } }, { label: 'Cancel', run: () => { if (S.flow !== f) return; S.flow = null; say('Cancelled — nothing was saved.', { pose: 'idle', noFb: true }); } }] });
  }
  function policyHandle(text, t) {
    const f = S.flow, d = f.data, v = String(S.rawText != null ? S.rawText : text).trim(), again = h => say(h, { pose: 'concern', hold: 0, noFb: true });
    if (f.step === 'text') {
      const secs = v.length >= 10 ? LEARNJ().splitSections(v, d.title) : [];
      if (!secs.length) return again('That looks too short for a policy. Paste its text, or drop a Word or PDF file.');
      d.sections = secs; return policyNext();
    }
    if (f.step === 'title') {
      if (v.length < 2 || v.length > 200) return again('A title needs 2 to 200 characters.');
      if (POL.policies.some(p => qk(p.title) === qk(v))) return again(`There's already a policy called “${escH(v)}”. Give this one another name, or type <i>cancel</i> and say “update the ${escH(v)}”.`);
      d.title = v; return policyNext();
    }
    if (f.step === 'owner') { d.owner = /^(skip|none|no|-)$/i.test(v) ? '' : v.slice(0, 200); return policyNext(); }
    if (f.step === 'version') { if (!v || v.length > 40) return again('Keep the version short — up to 40 characters, e.g. <i>v2</i>.'); d.version = v; return policyNext(); }
    if (f.step === 'date') { const iso = LEARNJ().parseEffective(v); if (!iso) return again('I couldn\'t read that date. Try <i>1 Jan 2027</i> or <i>2027-01-01</i>.'); d.effective_on = iso; return policyNext(); }
    if (f.step === 'readers') { const k = /\b(every|everyone|all)\b/.test(t) ? 'all' : /\bstaff\b/.test(t) ? 'staff' : /\b(admin|admins|strategic|planning|editors?)\b/.test(t) ? 'editors' : ''; if (!k) return policyNext(); d.audience = k; return policyNext(); }
    if (f.step === 'confirm') { if (/^ (yes|save|ok|okay|confirm|go ahead) $/.test(t)) return savePolicy(); return policyNext(); }
  }
  async function savePolicy() {
    const f = S.flow; if (!f || f.name !== 'policy') return; const d = f.data;
    if (!editor()) { S.flow = null; return say(ONLY_ED, { pose: 'concern', noFb: true }); }
    const sb = cloudLearn(); if (!sb) return say(SQL_MSG, { pose: 'concern', noFb: true });
    S.flow = null;
    const rows = id => d.sections.map((x, i) => ({ policy_id: id, ord: i + 1, heading: String(x.heading).slice(0, 300), body: String(x.body).slice(0, 8000) }));
    let rel = null;
    try {
      if (d.mode === 'add') {
        const r = await sb.from('maya_policies').insert([{ title: d.title, owner: d.owner || null, version: d.version, effective_on: d.effective_on, audience: d.audience }]).select('id');
        if (r.error) throw r.error;
        const id = r.data && r.data[0] && r.data[0].id; if (!id) throw new Error('the database returned no id');
        const s2 = await sb.from('maya_policy_sections').insert(rows(id));
        if (s2.error) { await sb.from('maya_policies').delete().eq('id', id); throw s2.error; }
      } else {
        const old = await sb.from('maya_policy_sections').select('id').eq('policy_id', d.id).limit(1000);
        if (old.error) throw old.error;
        rel = await relink(d.id, d.sections);   /* before the new sections replace the old ones */
        const s2 = await sb.from('maya_policy_sections').insert(rows(d.id)); if (s2.error) throw s2.error;
        const ids = (old.data || []).map(x => x.id);
        if (ids.length) { const del = await sb.from('maya_policy_sections').delete().in('id', ids); if (del.error) throw del.error; }
        const u = await sb.from('maya_policies').update({ version: d.version, effective_on: d.effective_on, updated_at: new Date().toISOString() }).eq('id', d.id); if (u.error) throw u.error;
      }
    } catch (e) {
      S.flow = f;
      return say(`I couldn't save it: ${escH((e && e.message) || String(e))}.${tableMissing(e) ? ' ' + SQL_MSG : ''}`, { pose: 'concern', noFb: true, chips: [{ label: '💾 Try again', run: () => { if (S.flow === f) savePolicy(); } }] });
    }
    await loadPolicies(true);
    say(`<p>✅ Saved <b>${escH(d.title)}</b> ${escH(d.version)}, effective ${dMonY(d.effective_on)} — ${plural(d.sections.length, 'section')}.</p>`
      + (rel && rel.reopened ? `<p>${plural(rel.reopened, 'linked question')} pointed to a section this version no longer has, so I put ${rel.reopened === 1 ? 'it' : 'them'} back on the unanswered list.</p>` : ''),
      { pose: 'happy', noFb: true, chips: [{ label: '📚 Policy library', run: showPolicies }].concat(rel && rel.reopened ? [{ label: '📝 Unanswered questions', run: showUnanswered }] : []) });
  }
  /* A new version: links keep pointing at the same heading (numbering aside); a heading that's gone reopens its questions. */
  async function relink(policyId, newSections) {
    const out = { kept: 0, reopened: 0 }, sb = cloudLearn(), L = LEARNJ();
    if (!sb || !L) return out;
    const r = await sb.from('maya_policy_links').select('id,heading,question,qkey').eq('policy_id', policyId).limit(1000);
    if (r.error) return out;
    const have = {}; newSections.forEach(x => { const k = L.headKey(x.heading); if (!(k in have)) have[k] = x.heading; });
    for (const l of r.data || []) {
      const k = L.headKey(l.heading);
      if (k in have) { out.kept++; if (have[k] !== l.heading) await sb.from('maya_policy_links').update({ heading: have[k] }).eq('id', l.id); continue; }
      await sb.from('maya_policy_links').delete().eq('id', l.id);
      await settleAsked(l.question, { status: 'open', policy_id: null, policy_heading: null, settled_by: null, settled_at: null }, ['linked']);
      out.reopened++;
    }
    return out;
  }
  function removePolicy(p) {
    if (!editor()) return say(ONLY_ED, { pose: 'concern', noFb: true });
    return say(`<p>Remove <b>${escH(p.title)}</b> from the policy library? Questions linked to it go back on the unanswered list.</p>`, { pose: 'concern', hold: 0, noFb: true, chips: [
      { label: '🗑 Remove ' + p.title, run: async () => {
        const sb = cloudLearn(); if (!sb) return say(SQL_MSG, { pose: 'concern', noFb: true });
        try {
          const lk = await sb.from('maya_policy_links').select('question').eq('policy_id', p.id).limit(1000);
          for (const l of (lk.data || [])) await settleAsked(l.question, { status: 'open', policy_id: null, policy_heading: null, settled_by: null, settled_at: null }, ['linked']);
          try { await sb.from('maya_questions').update({ status: 'open', policy_id: null, policy_heading: null, settled_by: null, settled_at: null }).eq('policy_id', p.id).eq('status', 'linked'); } catch (e) { /* ignore */ }
          const del = await sb.from('maya_policies').delete().eq('id', p.id); if (del.error) throw del.error;
        } catch (e) { return say(`I couldn't remove it: ${escH((e && e.message) || String(e))}`, { pose: 'concern', noFb: true }); }
        await loadPolicies(true);
        say(`🗑 Removed <b>${escH(p.title)}</b>. Any questions linked to it are back on the unanswered list.`, { pose: 'idle', noFb: true, chips: [{ label: '📚 Policy library', run: showPolicies }] });
      } },
      { label: 'Cancel', run: () => say('Okay — I kept it.', { pose: 'idle', fast: true, noFb: true }) }] });
  }
  /* "It's in a policy": point an unanswered question at a section; everyone who asks it then gets that quote */
  async function linkFlow(question) {
    if (!editor()) return say(ONLY_ED, { pose: 'concern', noFb: true });
    const P = await loadPolicies(true);
    if (!P.ok) return say(SQL_MSG, { pose: 'concern', noFb: true });
    if (!P.policies.length) return say('There are no policies in the library yet. Add one with “add a policy”.', { pose: 'talk', noFb: true });
    const chips = P.policies.slice(0, 8).map(p => ({ label: '📜 ' + p.title, run: () => linkSection(question, p, 0) }));
    return say(`<p>Which policy answers <b>“${escH(question)}”</b>?</p>${P.policies.length > 8 ? '<p class="m-muted">Showing the first 8.</p>' : ''}`, { pose: 'think', hold: 0, noFb: true, chips });
  }
  function linkSection(question, p, from) {
    const secs = POL.sections.filter(x => x.policy_id === p.id);
    if (!secs.length) return say(`<b>${escH(p.title)}</b> has no sections.`, { pose: 'concern', noFb: true });
    const chips = secs.slice(from, from + 10).map(x => ({ label: '§ ' + (x.heading.length > 40 ? x.heading.slice(0, 38) + '…' : x.heading), run: () => linkConfirm(question, p, x) }));
    if (secs.length > from + 10) chips.push({ label: 'More…', run: () => linkSection(question, p, from + 10) });
    return say(`<p>Which section of <b>${escH(p.title)}</b>?</p>`, { pose: 'think', hold: 0, noFb: true, chips });
  }
  function linkConfirm(question, p, sec) {
    const narrow = p.audience && p.audience !== 'all' ? `<p class="m-muted">⚠️ Only ${escH((AUD_L[p.audience] || p.audience).toLowerCase())} can read this policy — anyone else who asks won't see the answer.</p>` : '';
    return say(`<p>When someone asks <b>“${escH(question)}”</b>, I'll quote:</p>` + quoteHtml(LEARNJ().bestPara(sec.body, question)) + polSource(sec) + narrow, { pose: 'talk', hold: 0, noFb: true, chips: [
      { label: '🔗 Link', cls: 'solid', run: async () => {
        const sb = cloudLearn(); if (!sb) return say(SQL_MSG, { pose: 'concern', noFb: true });
        const key = qk(question), row = { policy_id: p.id, heading: sec.heading, qkey: key, question: String(question).slice(0, 300) };
        let r = await sb.from('maya_policy_links').insert([row]);
        if (r.error && r.error.code === '23505') r = await sb.from('maya_policy_links').update({ heading: sec.heading, question: row.question }).eq('policy_id', p.id).eq('qkey', key);
        if (r.error) return say(`I couldn't link it: ${escH(r.error.message)}${tableMissing(r.error) ? '. ' + SQL_MSG : ''}`, { pose: 'concern', noFb: true });
        await settleAsked(question, { status: 'linked', policy_id: p.id, policy_heading: sec.heading });
        await loadPolicies(true);
        say(`<p>🔗 Linked. Everyone who asks <b>“${escH(question)}”</b> now gets <b>${escH(p.title)} › ${escH(sec.heading)}</b>.</p>`, { pose: 'happy', noFb: true, chips: [{ label: '📝 Next unanswered question', run: showUnanswered }] });
      } },
      { label: 'Cancel', run: () => questionMenu(question) }] });
  }

  function startTeach(question, existing) {
    if (!admin()) return say('Only the System Admin can teach me new answers. If I got something wrong, tap 👎 under my answer and the admin will see it. 🙏', { pose: 'concern' });
    const d = { question: question ? String(question).trim() : '', answer: '', keywords: existing ? existing.keywords || '' : null, id: existing ? existing.id : null };
    if (!d.id && d.question) { const same = LEARN.rows.find(r => norm(r.question).trim() === norm(d.question).trim()); if (same) { d.id = same.id; if (d.keywords == null) d.keywords = same.keywords || ''; } }
    S.flow = { name: 'teach', data: d, step: '', handle: teachHandle };
    say('<p>✍️ <b>Teach mode.</b> I\'ll remember what you tell me and give that answer to everyone who asks. (Type <i>cancel</i> to stop.)</p>', { pose: 'listen', fast: true });
    teachNext();
  }
  function teachNext() {
    const f = S.flow; if (!f || f.name !== 'teach') return; const d = f.data;
    if (!d.question) { f.step = 'question'; return say('<p><b>1.</b> What question should I answer? Type it the way people would ask it.</p>', { pose: 'listen', hold: 0 }); }
    if (!d.answer) { f.step = 'answer'; return say(`<p><b>2.</b> What should I reply to <b>“${escH(d.question)}”</b>?</p><p class="m-muted">Plain text. Links (https://…) become clickable. Press Shift+Enter for a new line.</p>`, { pose: 'listen', hold: 0 }); }
    if (d.keywords == null) { f.step = 'keywords'; return say('<p><b>3.</b> Any other ways people might ask it? Separate them with commas, e.g. <i>leave policy, how many days off, annual leave</i>.</p>', { pose: 'listen', hold: 0, chips: [{ label: 'Skip', run: () => { d.keywords = ''; teachNext(); } }] }); }
    f.step = 'confirm';
    say(`<p>Here's what I'll learn:</p><ul><li><b>Question:</b> ${escH(d.question)}</li>${d.keywords ? `<li><b>Also when asked:</b> ${escH(d.keywords)}</li>` : ''}</ul><div class="maya-quote">${learnedHtml(d.answer)}</div>`,
      { pose: 'think', hold: 0, chips: [{ label: '💾 Save answer', run: saveTeach, cls: 'solid' }, { label: '✏️ Rewrite the answer', run: () => { d.answer = ''; teachNext(); } }, { label: 'Cancel', run: () => { S.flow = null; say('Okay, nothing saved. 👍', { fast: true }); } }] });
  }
  function teachHandle(text, t) {
    const f = S.flow, d = f.data, v = String(text).trim();
    if (f.step === 'question') { if (v.length < 2) return say('Please type the question. 🙂', { hold: 0 }); d.question = v.slice(0, 300); return teachNext(); }
    if (f.step === 'answer') { if (!v) return say('Please type the answer. 🙂', { hold: 0 }); d.answer = v.slice(0, 2000); return teachNext(); }
    if (f.step === 'keywords') { d.keywords = /^ (skip|no|none|nope|na) $/.test(t) ? '' : v.slice(0, 600); return teachNext(); }
    if (f.step === 'confirm') { if (/\b(yes|save|ok|okay|sure|yep|confirm|haan|ha)\b/.test(t)) return saveTeach(); if (/\b(no|cancel)\b/.test(t)) { S.flow = null; return say('Okay, nothing saved. 👍'); } return say('Shall I save it? Tap “Save answer” or type <i>yes</i>.', { hold: 0 }); }
  }
  async function saveTeach() {
    const f = S.flow; if (!f || f.name !== 'teach') return; S.flow = null;
    const d = f.data, sb = cloudLearn();
    const row = { question: d.question, keywords: d.keywords || null, answer: d.answer };
    if (sb) {
      const now = new Date().toISOString();
      const res = d.id ? await sb.from('maya_answers').update(Object.assign({ updated_at: now }, row)).eq('id', d.id) : await sb.from('maya_answers').insert([row]).select('id');
      if (!res.error && !d.id && res.data && res.data[0]) d.id = res.data[0].id;
      if (res.error) { S.flow = f; return say(`I couldn't save it: ${escH(res.error.message)}. Has the latest <code>supabase/maya.sql</code> been run?`, { pose: 'concern', chips: [{ label: 'Try again', run: saveTeach }] }); }
    } else {
      const l = lsGet('learned', []);
      const i = d.id ? l.findIndex(x => x.id === d.id) : -1;
      const rec = Object.assign({ id: d.id || 'l' + Date.now().toString(36), updated_at: new Date().toISOString() }, row);
      if (i !== -1) l[i] = rec; else l.unshift(rec);
      lsSet('learned', l.slice(0, 300));
    }
    await settleAsked(d.question, { status: 'answered', answer_id: sb && d.id ? d.id : null });
    await loadLearned(true);
    say(`<p>✅ Learned! From now on, when someone asks <b>“${escH(d.question)}”</b>${d.keywords ? ' or something similar' : ''}, I'll give that answer.${sb ? '' : ' <span class="m-muted">(Saved in this browser only: sign in to share it with everyone.)</span>'}</p>`,
      { pose: 'happy', chips: [{ label: '📝 Next unanswered question', run: showUnanswered }, { label: '📚 What I\'ve learned', run: showLearned }] });
  }
  /* A question (and the same wording asked again) is settled: answered, linked to a policy, ignored, or back to open.
     from: the statuses it may be settled from. With the older maya.sql (no status column) an answered question is deleted, as before. */
  async function settleAsked(question, patch, from) {
    const k = norm(question).trim(), key = qk(question), okFrom = from || ['open'];
    lsSet('unanswered', lsGet('unanswered', []).filter(x => norm(x.q).trim() !== k));
    const sb = cloudLearn();
    if (!sb || !(editor() || admin())) return;
    try {
      /* filtered by the server: a page holds at most 1000 rows and the log keeps every question */
      const r = await sb.from('maya_questions').select('id,question,qkey,status').eq('qkey', key).in('status', okFrom).limit(1000);
      if (r.error && oldCols(r.error)) {
        if (!admin() || patch.status === 'open') return;
        const r2 = await sb.from('maya_questions').select('id,question').limit(1000);
        const ids = (r2.data || []).filter(x => norm(x.question).trim() === k).map(x => x.id);
        if (ids.length) await sb.from('maya_questions').delete().in('id', ids);
        return;
      }
      if (r.error) return;
      const ids = (r.data || []).map(x => x.id);
      /* rows logged before supabase/maya_learning.sql have no qkey */
      const r2 = await sb.from('maya_questions').select('id,question,qkey,status').is('qkey', null).in('status', okFrom).limit(1000);
      if (!r2.error) (r2.data || []).forEach(x => { if (norm(x.question).trim() === k && ids.indexOf(x.id) === -1) ids.push(x.id); });
      if (ids.length) await sb.from('maya_questions').update(Object.assign({ settled_by: myEnroll(), settled_at: new Date().toISOString() }, patch)).in('id', ids);
    } catch (e) { /* ignore */ }
  }

  async function showLearned() {
    const rows = await loadLearned(true);
    if (!rows.length) return ans('I haven\'t been taught any answers yet.' + (admin() ? ' Type <i>teach</i> to add one.' : ''), { pose: 'talk', chips: admin() ? [{ label: '➕ Teach me something', run: () => startTeach() }] : [] });
    const items = rows.map(r => `<b>${escH(r.question)}</b>${r.keywords ? ` <span class="m-muted">(also: ${escH(r.keywords)})</span>` : ''}`);
    const chips = admin() ? rows.slice(0, 4).map(r => ({ label: '🗑 Forget “' + (r.question.length > 28 ? r.question.slice(0, 26) + '…' : r.question) + '”', run: () => forgetLearned(r) }))
      .concat([{ label: '➕ Teach something new', run: () => startTeach() }]) : [];
    return ans(`<p>📚 Answers I've been taught (${rows.length}):</p>` + listHtml(items, 10) + (admin() ? '<p class="m-muted">To change one, ask me the question and tap “Edit this answer”.</p>' : ''), { pose: 'talk', chips: chips.concat(moreChip(items, 'Taught answers')) });
  }
  async function forgetLearned(r) {
    if (!admin()) return;
    const sb = cloudLearn();
    if (sb) { const res = await sb.from('maya_answers').delete().eq('id', r.id); if (res.error) return say('I couldn\'t remove it: ' + escH(res.error.message), { pose: 'concern' }); }
    else lsSet('learned', lsGet('learned', []).filter(x => x.id !== r.id));
    await loadLearned(true);
    say(`🗑 Forgotten: “${escH(r.question)}”.`, { pose: 'idle', fast: true, chips: [{ label: '📚 What I\'ve learned', run: showLearned }] });
  }

  /* ---------- 11. 👍 / 👎 on answers ---------- */
  function fbHtml() { return '<div class="maya-fb" role="group" aria-label="Was this helpful?"><span>Helpful?</span><button type="button" data-fb="1" aria-label="Helpful" title="Helpful">👍</button><button type="button" data-fb="-1" aria-label="Not helpful" title="Not helpful">👎</button></div>'; }
  async function vote(btn) {
    const box = btn.closest('.maya-fb'), msg = btn.closest('.maya-msg');
    if (!box || box.dataset.done) return;
    box.dataset.done = '1';
    const v = Number(btn.dataset.fb) > 0 ? 1 : -1, meta = (msg && msg._fb) || {};
    box.innerHTML = '<span>' + (v > 0 ? '👍 Thanks!' : '👎 Noted, thanks.') + '</span>';
    const answerText = msg ? msg.innerText.replace(/👍 Thanks!|👎 Noted, thanks\./g, '').replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    const rec = { question: String(meta.q || '').slice(0, 300), answer: answerText, vote: v, source: meta.src || '', page: currentPage() };
    const l = lsGet('feedback', []); l.unshift(Object.assign({ at: new Date().toISOString() }, rec)); lsSet('feedback', l.slice(0, 300));
    const c = cloudObj();
    if (signedIn() && c.sb) { try { await c.sb.from('maya_feedback').insert([rec]); } catch (e) { /* table may not exist yet */ } }
    if (v < 0) {
      if (meta.q && meta.src !== 'fallback') logUnanswered(meta.q);
      say('Sorry that didn\'t help. 😔 I\'ve noted it so the admin can teach me a better answer. Try asking in different words, or report it.', { pose: 'concern', chips: [{ label: '🛠 Tell the admin', run: () => startReport(meta.q ? 'MAYA gave an unhelpful answer to: "' + meta.q + '"' : '', { category: 'Suggestion / idea' }), cls: 'warn' }] });
    }
  }
  async function showFeedback() {
    let rows = null;
    const c = cloudObj();
    if (signedIn() && c.sb) {
      if (!admin()) return say('Only the System Admin can see answer ratings. Thanks for rating my answers, though! 💙', { pose: 'happy' });
      try { const r = await c.sb.from('maya_feedback').select('question,vote,source,created_at').order('created_at', { ascending: false }).limit(1000); if (!r.error) rows = r.data || []; } catch (e) { /* ignore */ }
    }
    if (!rows) rows = lsGet('feedback', []);
    if (!rows.length) return ans('No ratings yet. Ratings appear as 👍 / 👎 under my answers.', { pose: 'talk' });
    const up = rows.filter(r => r.vote > 0).length, down = rows.length - up;
    const bad = {}, raw = {}; rows.filter(r => r.vote < 0 && r.question).forEach(r => { const k = norm(r.question).trim(); bad[k] = (bad[k] || 0) + 1; raw[k] = raw[k] || r.question; });
    const keys = Object.keys(bad).sort((a, b) => bad[b] - bad[a]);
    const items = keys.map(k => `“${escH(k)}”${bad[k] > 1 ? ` <b>×${bad[k]}</b>` : ''}`);
    const pct = Math.round(up * 100 / rows.length);
    const chips = admin() ? keys.slice(0, 4).map(k => ({ label: '✏️ Answer “' + (k.length > 34 ? k.slice(0, 32) + '…' : k) + '”', run: () => startTeach(raw[k]) })) : [];
    return ans(`<p>📊 Answer ratings${signedIn() ? ' (all users)' : ' (this browser)'}: <b>${pct}% helpful</b>. That's 👍 ${up} · 👎 ${down} from ${plural(rows.length, 'rating')}.</p>`
      + (items.length ? '<p>Questions people rated 👎:</p>' + listHtml(items, 8) : '<p>No 👎 ratings. 🎉</p>'),
      { pose: pct >= 70 ? 'happy' : 'think', chips: chips.concat([{ label: '📝 Unanswered questions', run: showUnanswered }]).concat(moreChip(items, 'Questions rated 👎')) });
  }

  const KB = [kbFollow, kbDo, kbMeet, kbBrief, kbLearned, kbDates, kbMine, kbSbu, kbPeople, kbRoles, kbProcess, kbStatus, kbPolicy];
  function kbAnswer(text, t, toks) {
    const q = { text, t, toks, date: parseDateQ(t) };
    for (const h of KB) { let fn = null; try { fn = h(q); } catch (e) { fn = null; } if (fn) { pose('think', 700); fn(); return true; } }
    return false;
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
        { label: '💬 5 basics, here in chat', run: () => basics(0) }].concat(allowed('architecture') && window.KNOWMMS ? [{ label: '📘 My own manual', run: () => go('architecture/guide') }] : [], [
        { label: '🎯 Show me how to…', run: walkMenu },
        { label: '🔑 What can my role see?', run: explainRole }
      ]), pose: 'wave' });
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
      return say(bn() ? `<p>আজ ${h ? '<b>' + escH(h.name) + '</b> 🎉 — সরকারি ছুটি' : 'সাপ্তাহিক ছুটি 🌴'}, তাই কোনো কাজ নেই।</p><p>পরের কর্মদিবস: <b>${escH(dayName(nx))}, ${escH(fmtD(nx))}</b> — ${nB(occ(nx).length, 'কাজ')}।</p>`
        : `<p>Today is ${h ? '<b>' + escH(h.name) + '</b> 🎉 — a public holiday' : 'the weekend 🌴'}, so no tasks are scheduled.</p><p>Next working day: <b>${escH(dayName(nx))}, ${escH(fmtD(nx))}</b> with ${plural(occ(nx).length, 'task')}.</p>`,
        { chips: [{ label: T('Show ' + dayName(nx), dayName(nx) + ' দেখুন'), run: () => showDay(nx, dayName(nx)) }], pose: 'happy' });
    }
    const items = occ(ds);
    if (!items.length) return say(T('<p>Nothing is scheduled for today. 🙌 A good moment for innovative work, or to plan ahead.</p>', '<p>আজ কোনো কাজ নির্ধারিত নেই। 🙌 নতুন কিছু ভাবার বা সামনের পরিকল্পনা করার ভালো সময়।</p>'), { chips: [{ label: '➕ Add an activity', run: () => { go('calendar'); clickAfter('[data-action="add-calendar"]'); } }, { label: '📆 This week', run: showWeek }], pose: 'happy' });
    const done = items.filter(c => st(c, ds) === 'done').length, blocked = items.filter(c => st(c, ds) === 'blocked');
    const pct = Math.round(done / items.length * 100), hrs = hoursOf(items);
    const msg = done === items.length ? T('Everything is done — brilliant work! 🏆', 'সব কাজ শেষ — দারুণ! 🏆') : done === 0 ? T('Let\'s get going! 💪', 'চলুন শুরু করি! 💪') : pct >= 50 ? T('More than halfway there — keep it up! 🚀', 'অর্ধেকের বেশি শেষ — চালিয়ে যান! 🚀') : T('Good start — keep going! 👍', 'ভালো শুরু — চালিয়ে যান! 👍');
    say(`<p><b>${escH(dayName(ds))}, ${escH(fmtD(ds))}</b> — ${bn() ? `আজ ${whose() === 'your' ? 'আপনার' : escH(whose())} ${nB(items.length, 'কাজ')} (${hrs} ঘণ্টা পরিকল্পিত)।` : `${whose() === 'your' ? 'you have' : escH(whose()) + ' calendar has'} ${plural(items.length, 'task')} (${hrs}h planned).`}</p>
      <div class="maya-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <p class="m-muted">${done}/${items.length} ${T('done', 'শেষ')} · ${pct}% · ${msg}</p>
      ${taskListHtml(items, ds, true)}
      ${blocked.length ? `<p>⛔ ${plural(blocked.length, 'task is', 'tasks are')} blocked — if something in the system is stopping you, tell the admin.</p>` : ''}
      ${!canWrite() ? '<p class="m-muted">View only — you can\'t change this calendar.</p>' : ''}`,
    { chips: [{ label: T('🗓 Plan my day', '🗓 দিনের পরিকল্পনা'), run: planDay }, { label: T('⏰ Overdue', '⏰ বাকি কাজ'), run: showOverdue }, { label: T('📆 This week', '📆 এই সপ্তাহ'), run: showWeek }]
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
  /* the morning brief's numbers for a day, from the signed-in person's own calendar (maya/alerts.js) */
  function briefData(ds) {
    if (!has('calOccursOn')) return null;
    const working = workingDay(ds);
    const open = working ? occ(ds).filter(c => st(c, ds) !== 'done').length : 0;
    const late = {}, noEv = {};
    let d = ds, n = 0;
    for (let i = 0; i < 45 && n < 30; i++) {
      d = addDays(d, -1); if (!workingDay(d)) continue; n++;
      occ(d).forEach(c => {
        const k = c.id || c.activity, s = st(c, d);
        if (s !== 'done') late[k] = 1;
        else if (n <= 5 && !String(c.evidence || '').trim()) noEv[k] = 1;
      });
    }
    const meetings = meetOn() ? MEET.meetings().filter(m => m.date === ds && !m.cancelled && m.myStatus !== 'declined').length : 0;
    return { working, open, overdue: Object.keys(late).length, noEvidence: Object.keys(noEv).length, meetings };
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
  async function showMyReports(viaFollow) {
    if (!viaFollow && signedIn() && cloudObj().sb) return followUp('');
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
    try { res = await c.sb.from('maya_reports').select('id,ticket,name,category,urgency,page,description,status,admin_note,created_at').neq('status', 'resolved').order('created_at', { ascending: false }).limit(12); } catch (e) { res = { error: e }; }
    if (res.error) return say('I couldn\'t read the report list. Has <code>supabase/maya.sql</code> been run in Supabase?', { pose: 'concern' });
    const rows = res.data || [];
    if (!rows.length) return say('🎉 No open problem reports. All clear!', { pose: 'happy' });
    const urgentFirst = rows.sort((a, b) => (a.urgency === 'urgent' ? 0 : 1) - (b.urgency === 'urgent' ? 0 : 1));
    say(`<p>${plural(rows.length, 'open report')}:</p><ul class="maya-tasks">${urgentFirst.map(x => `<li><span class="t-dot" style="background:${x.urgency === 'urgent' ? '#e11d48' : x.urgency === 'low' ? '#16a34a' : '#f59e0b'}"></span>
      <span class="t-txt"><b>${escH(x.ticket)}</b> · ${escH(x.category)} — ${escH(x.description)}<small>${escH(x.name || '')} · ${escH(x.page || '')} · ${escH(new Date(x.created_at).toLocaleString())} · ${escH(ST_REP[x.status] || x.status)}${x.admin_note ? ' · 💬 ' + escH(x.admin_note) : ''}</small></span>
      <button type="button" data-maya="${act(() => startReply(x))}">Reply</button>${x.status === 'open' ? `<button type="button" data-maya="${act(() => adminSet(x, 'in_progress'))}">Take</button>` : ''}<button type="button" class="ok" data-maya="${act(() => adminSet(x, 'resolved'))}">Resolve</button></li>`).join('')}</ul>`, { pose: 'point' });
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
     6f. Doing things — add an activity, mark one done, move one
         "add a meeting with the Brand team on Sunday at 11am for 2 hours"
         "mark the vendor follow-up done" · "start budget planning"
         "move the agency review to next Monday"
     ===================================================================== */
  const MATCH_FILLER = new Set(['task', 'tasks', 'activity', 'activities', 'my', 'the', 'as', 'done', 'mark', 'complete', 'completed', 'finished', 'today', 'todays', 'one', 'it', 'that', 'this', 'please']);
  /* today's (and recent overdue) activities whose name fits the words typed */
  function findTasks(phrase, pool) {
    const qw = words(norm(phrase)).filter(w => !MATCH_FILLER.has(w));
    if (!qw.length) return [];
    const out = [];
    pool.forEach(o => {
      const tw = norm(o.c.activity).trim().split(' ');
      let hit = 0; qw.forEach(w => { if (tw.some(x => x === w || tokMatch(x, w) >= 1.2)) hit++; });
      const sc = hit / qw.length;
      if (hit && sc >= .5) out.push(Object.assign({ sc }, o));
    });
    out.sort((a, b) => b.sc - a.sc);
    return out.filter(x => x.sc >= out[0].sc - .01);
  }
  function todayPool() { const ds = today(); return workingDay(ds) ? occ(ds).map(c => ({ c, ds })) : []; }
  function overduePool() { return overdueList().map(m => ({ c: m.c, ds: m.last })); }
  function writable() {
    if (needsSignIn()) { say('Please sign in first, then I can change your calendar. 🔐', { pose: 'concern' }); return false; }
    if (!has('calOccursOn') || !appState() || !Array.isArray(appState().calendar)) { say('I can\'t reach the calendar on this page yet. Try again once it has loaded.', { pose: 'concern' }); return false; }
    if (!canWrite()) { say('You can only view this calendar, so I can\'t change it for you. 🔒', { pose: 'concern' }); return false; }
    return true;
  }
  function persist() { if (has('save')) save(); if (has('renderView')) renderView(); refreshAttention(); }

  /* ---- add ---- */
  const ADD_RE = /^(?:please\s+|pls\s+|can you\s+|could you\s+|maya\s+)*(?:add|create|schedule|book|log|put|set up|plan in)\s+(.*)$/i;
  const NOT_ACT = /^(?:an?\s+|the\s+|new\s+|my\s+)?(evidence|campaign|user|employee|holiday|glossary|term|kpi|role|risk|brand custodian|sbu|charter|process|objective|link|tool|answer)\b/i;
  const ACT_NOUN = /\b(activity|task|meeting|call|visit|review|session|workshop|event|presentation|training|follow[- ]?up|catch[- ]?up|check[- ]?in|appointment|deadline|reminder|discussion|briefing|interview|report|survey|shoot|launch|planning|sync)\b/i;
  function parseAdd(raw) {
    const m = ADD_RE.exec(String(raw).trim());
    if (!m) return null;
    let rest = m[1].trim();
    if (!rest || NOT_ACT.test(rest)) return null;
    const t = norm(rest);
    const date = parseDateQ(t);
    if (!date && !ACT_NOUN.test(rest)) return null;   /* "add more detail" etc. — not an activity */
    const d = { activity: '', date, hours: null, time: '', category: /\binnovative\b/i.test(rest) ? 'Innovative' : 'Repetitive' };
    let h = /\bfor\s+(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i.exec(rest) || /\b(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/i.exec(rest);
    if (h) { d.hours = Math.min(12, Math.max(.25, parseFloat(h[1]))); rest = rest.replace(h[0], ' '); }
    else if (/\b(?:for\s+)?(?:half an hour|30\s*min(?:ute)?s?)\b/i.test(rest)) { d.hours = .5; rest = rest.replace(/\b(?:for\s+)?(?:half an hour|30\s*min(?:ute)?s?)\b/i, ' '); }
    const tm = /\bat\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i.exec(rest);
    if (tm) { let hh = +tm[1]; const ap = (tm[3] || '').toLowerCase(); if (ap === 'pm' && hh < 12) hh += 12; if (ap === 'am' && hh === 12) hh = 0; if (!ap && hh >= 1 && hh <= 6) hh += 12; if (hh < 24) d.time = pad(hh) + ':' + (tm[2] || '00'); rest = rest.replace(tm[0], ' '); }
    rest = rest
      .replace(/\b(?:on\s+)?(?:\d{4}-\d{2}-\d{2})\b/i, ' ')
      .replace(/\b(?:on\s+)?(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?\b/i, ' ')
      .replace(/\b(?:on\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+\d{4})?\b/i, ' ')
      .replace(/\b(?:on\s+|for\s+)?(?:(?:next|this|coming)\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i, ' ')
      .replace(/\b(?:for\s+|on\s+)?(?:today|tomorrow)\b/i, ' ')
      .replace(/\b(?:in|to|on|into)\s+(?:my\s+|the\s+)?(?:calendar|diary|schedule|tasks)\b/i, ' ')
      .replace(/\binnovative\b/i, ' ')
      .replace(/^(?:an?|new|the|my)\s+/i, '')
      .replace(/^(?:activity|task)\s*(?:called|named|for|about|:|-)?\s*/i, '')
      .replace(/^(?:called|named)\s+/i, '')
      .replace(/[\s,.;:–-]+$/, '').replace(/\s+/g, ' ').trim();
    if (/^(activity|task|an? (activity|task))?$/i.test(rest)) rest = '';
    d.activity = rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : '';
    return d;
  }
  function startAdd(d) {
    if (!writable()) return;
    S.flow = { name: 'add', data: d, step: '', handle: addHandle };
    addNext();
  }
  function hoursChips(d) { return [0.5, 1, 2, 3].map(h => ({ label: h + 'h', run: () => { d.hours = h; addNext(); } })); }
  function addNext() {
    const f = S.flow; if (!f || f.name !== 'add') return; const d = f.data;
    if (!d.activity) { f.step = 'activity'; return say('<p>Sure! What\'s the activity? (Type <i>cancel</i> to stop.)</p>', { pose: 'listen', hold: 0 }); }
    if (!d.date) {
      f.step = 'date'; const nx = workingDay(today()) ? today() : nextWorking(today()), n2 = nextWorking(nx);
      return say(`<p>Which day is <b>${escH(d.activity)}</b>? You can also type a date, e.g. <i>24 Dec</i> or <i>next Monday</i>.</p>`, { pose: 'listen', hold: 0,
        chips: [{ label: dayName(nx) + ' ' + fmtD(nx), run: () => { d.date = nx; addNext(); } }, { label: dayName(n2) + ' ' + fmtD(n2), run: () => { d.date = n2; addNext(); } }] });
    }
    if (d.hours == null) { f.step = 'hours'; return say('<p>About how many hours will it take?</p>', { pose: 'listen', hold: 0, chips: hoursChips(d) }); }
    f.step = 'confirm';
    const shown = workingDay(d.date) ? d.date : nextWorking(addDays(d.date, -1));
    const shift = shown !== d.date ? `<li class="m-muted">${escH(fmtD(d.date))} is ${holidayOn(d.date) ? 'a holiday' : 'the weekend'}, so it will show on <b>${escH(dayName(shown))}, ${escH(fmtD(shown))}</b>.</li>` : '';
    say(`<p>Add this to ${escH(whose())} calendar?</p><ul><li><b>${d.category === 'Innovative' ? '✦ ' : ''}${escH(d.activity)}</b></li><li>${escH(dayName(d.date))}, ${escH(fmtD(d.date))}${d.time ? ' at ' + escH(d.time) : ''} · ${escH(d.hours)}h · one-off</li>${shift}</ul>`,
      { pose: 'think', hold: 0, chips: [{ label: '➕ Add it', run: saveAdd, cls: 'solid' }, { label: '✏️ Change the day', run: () => { d.date = ''; addNext(); } }, { label: '⏱ Change hours', run: () => { d.hours = null; addNext(); } }, { label: 'Cancel', run: () => { S.flow = null; say('Okay, not added. 👍', { fast: true }); } }] });
  }
  function addHandle(text, t) {
    const f = S.flow, d = f.data, v = String(text).trim();
    if (f.step === 'activity') { const p = parseAdd('add ' + v); if (p && p.activity) { Object.assign(d, { activity: p.activity, date: d.date || p.date, hours: d.hours != null ? d.hours : p.hours, time: d.time || p.time, category: p.category }); } else d.activity = v.slice(0, 200); return addNext(); }
    if (f.step === 'date') { const ds = parseDateQ(t); if (!ds) return say('I didn\'t catch the date. Try <i>tomorrow</i>, <i>next Sunday</i> or <i>24 Dec</i>.', { hold: 0 }); d.date = ds; return addNext(); }
    if (f.step === 'hours') { const m = /(\d+(?:\.\d+)?)/.exec(t); const hv = m ? parseFloat(m[1]) : /half/.test(t) ? .5 : NaN; if (!(hv > 0)) return say('How many hours? e.g. <i>1</i> or <i>1.5</i>.', { hold: 0, chips: hoursChips(d) }); d.hours = Math.min(12, hv); return addNext(); }
    if (f.step === 'confirm') { if (/\b(yes|add|ok|okay|sure|yep|confirm|haan|ha|save)\b/.test(t)) return saveAdd(); if (/\b(no|cancel)\b/.test(t)) { S.flow = null; return say('Okay, not added. 👍'); } const ds = parseDateQ(t); if (ds) { d.date = ds; return addNext(); } return say('Shall I add it? Tap “Add it” or type <i>yes</i>.', { hold: 0 }); }
  }
  function saveAdd() {
    const f = S.flow; if (!f || f.name !== 'add') return; S.flow = null;
    if (!writable()) return;
    const d = f.data, s = appState();
    const sup = s.profile && s.profile.supervisor;
    const c = {
      id: has('uid') ? uid('cal') : 'cal_' + Date.now().toString(36), createdOn: today(),
      timeline: 'single', date: d.date, endDate: '', frequency: 'once', weekdays: [], monthlyMode: 'day', lastDays: '', period: '',
      activity: d.activity, objective: '', details: (d.time ? 'Time: ' + d.time + '. ' : '') + 'Added through MAYA.', evidence: '',
      owner: has('currentProfileName') ? currentProfileName() || '' : '', signoff: sup ? (has('personName') ? personName(sup) : String(sup)) : '',
      status: 'not_started', category: d.category, hours: d.hours, statusOverrides: {}
    };
    try { s.calendar.push(c); persist(); }
    catch (e) { return say('Sorry, I couldn\'t add it: ' + escH(e.message || e), { pose: 'concern' }); }
    pose('happy', 2500);
    say(`✅ Added <b>${escH(c.activity)}</b> on ${escH(dayName(c.date))}, ${escH(fmtD(c.date))}${d.time ? ' at ' + escH(d.time) : ''} (${escH(c.hours)}h).`,
      { pose: 'happy', chips: [{ label: '↩️ Undo', run: () => undoAdd(c) }, { label: '✏️ Edit details', run: () => { go('calendar'); setTimeout(() => { if (has('calendarForm')) calendarForm(c); }, 400); } }, { label: '📅 My day', run: showToday }] });
  }
  function undoAdd(c) {
    const l = appState().calendar, i = l.indexOf(c);
    if (i === -1) return say('That activity is already gone.', { fast: true });
    l.splice(i, 1); persist();
    say(`↩️ Removed <b>${escH(c.activity)}</b> again.`, { fast: true, pose: 'idle' });
  }

  /* ---- mark done / start ---- */
  const DONE_RE = [
    /^(?:please\s+)?(?:mark|set|tick off|tick|check off|close)\s+(.+?)\s+(?:as\s+)?(?:done|complete|completed|finished)$/,
    /^(?:please\s+)?(?:mark|tick off|check off)\s+(.+)$/,
    /^(?:please\s+)?(?:complete|finish)\s+(.+)$/,
    /^(?:i\s+)?(?:have\s+|just\s+)?(?:finished|completed|done with|did)\s+(.+)$/,
    /^(.+?)\s+(?:is\s+)?(?:done|completed|finished)$/
  ];
  const START_RE = /^(?:please\s+)?(?:start|starting|begin|beginning|i(?:m| am)\s+(?:starting|working on|on))\s+(.+)$/;
  function kbDo(q) {
    const t = q.t.trim();
    const mt = parseMeeting(q.text);
    if (mt) return () => startMeeting(mt);
    const add = parseAdd(q.text);
    if (add) return () => startAdd(add);
    if (!/\b(tour|guide|over|again|chat)\b/.test(t)) {
      const sm = START_RE.exec(t);
      if (sm) { const hits = findTasks(sm[1], todayPool()); if (hits.length) return () => pickTask(hits, 'in_progress'); }
    }
    for (const re of DONE_RE) {
      const m = re.exec(t);
      if (!m) continue;
      const phrase = m[1];
      if (!words(norm(phrase)).filter(w => !MATCH_FILLER.has(w)).length) return null;   /* "mark done" alone → the today list */
      if (re === DONE_RE[4] && !todayPool().length) return null;
      const hits = findTasks(phrase, todayPool());
      if (hits.length) return () => pickTask(hits, 'done');
      const late = findTasks(phrase, overduePool());
      if (late.length) return () => pickTask(late, 'done');
      if (re === DONE_RE[4]) return null;
      return () => say(`I couldn't find an activity called “${escH(phrase)}” today. Here's your list. Tap <b>Done ✓</b> on the right one:`, { pose: 'concern', fast: true }).then(() => showToday(true));
    }
    const mv = MOVE_RE.exec(t);
    if (mv) return () => startMove(mv[1], mv[2]);
    return null;
  }
  function pickTask(hits, status) {
    if (!writable()) return;
    const open = hits.filter(h => st(h.c, h.ds) !== status);
    if (!open.length) return say(`<b>${escH(hits[0].c.activity)}</b> is already ${status === 'done' ? 'done ✅' : 'in progress 🟡'}${hits[0].ds !== today() ? ' for ' + escH(fmtD(hits[0].ds)) : ''}.`, { pose: 'happy', fast: true });
    hits = open;
    if (hits.length === 1) return setStatus(hits[0].c, hits[0].ds, status);
    say(`<p>Which one?</p>`, { pose: 'think', chips: hits.slice(0, 5).map(h => ({ label: (h.ds !== today() ? fmtD(h.ds) + ' · ' : '') + h.c.activity.slice(0, 48), run: () => { if (writable()) setStatus(h.c, h.ds, status); } })) });
  }

  /* ---- move a one-off activity ---- */
  const MOVE_RE = /^(?:please\s+)?(?:move|reschedule|shift|postpone|push|change)\s+(.+?)\s+(?:to|till|until|for|on)\s+(.+)$/;
  function startMove(phrase, when) {
    if (!writable()) return;
    const ds = parseDateQ(' ' + when + ' ');
    if (!ds) return say(`Which day should it move to? I couldn't read “${escH(when)}”. Try <i>tomorrow</i>, <i>next Monday</i> or <i>24 Dec</i>.`, { pose: 'concern' });
    const pool = appState().calendar.filter(c => c && c.activity).map(c => ({ c, ds: c.date || today() }));
    const hits = findTasks(phrase, pool);
    if (!hits.length) return say(`I couldn't find an activity like “${escH(phrase)}” in your calendar.`, { pose: 'concern', chips: [{ label: '🗓 Open Calendar', run: () => go('calendar') }] });
    const go1 = h => {
      const c = h.c;
      if ((c.frequency || 'once') !== 'once' || c.timeline === 'range') return say(`<b>${escH(c.activity)}</b> repeats (${escH(c.frequency)}), so moving one day of it needs the Calendar. Open it, click the day and edit the activity.`, { pose: 'concern', chips: [{ label: '🗓 Open Calendar', run: () => go('calendar') }] });
      if (c.date === ds) return say(`<b>${escH(c.activity)}</b> is already on ${escH(fmtD(ds))}. 🙂`, { fast: true });
      say(`Move <b>${escH(c.activity)}</b> from ${escH(dayName(c.date))} ${escH(fmtD(c.date))} to <b>${escH(dayName(ds))}, ${escH(fmtD(ds))}</b>?${workingDay(ds) ? '' : ' <span class="m-muted">(That\'s not a working day, so it will show on the next working day.)</span>'}`,
        { pose: 'think', chips: [{ label: '📆 Move it', cls: 'solid', run: () => {
          if (!writable()) return;
          const from = c.date; c.date = ds; persist();
          say(`📆 Moved <b>${escH(c.activity)}</b> to ${escH(dayName(ds))}, ${escH(fmtD(ds))}.`, { pose: 'happy', chips: [{ label: '↩️ Undo', run: () => { c.date = from; persist(); say('↩️ Moved it back to ' + escH(fmtD(from)) + '.', { fast: true }); } }] });
        } }, { label: 'Cancel', run: () => say('Okay, left where it was. 👍', { fast: true }) }] });
    };
    if (hits.length === 1) return go1(hits[0]);
    say('<p>Which one should I move?</p>', { pose: 'think', chips: hits.slice(0, 5).map(h => ({ label: fmtD(h.ds) + ' · ' + h.c.activity.slice(0, 48), run: () => go1(h) })) });
  }

  /* =====================================================================
     6h. Meetings (meetings.js) — "call a meeting with Brand and Rahim
         tomorrow at 3pm for 1 hour": MAYA asks what's missing, checks the
         Google Meet / Zoom link, and sends the invites.
     ===================================================================== */
  const MEET_VERB = /^(?:please\s+|pls\s+|can you\s+|could you\s+|maya\s+|i want to\s+|i need to\s+|i(?:d| would) like to\s+|lets\s+|let us\s+)*(?:add|create|schedule|book|set up|setup|arrange|call|organi[sz]e|host|plan|fix|have|new)\b\s*/i;
  const MEET_NOUN = /\b(meeting|meetings|zoom|google meet|gmeet|video call)\b/i;
  const meetOn = () => !!window.MEET;
  function parseMeeting(raw) {
    if (!meetOn()) return null;
    const txt = String(raw).trim();
    if (!MEET_VERB.test(txt) || !MEET_NOUN.test(txt)) return null;
    let body = txt.replace(MEET_VERB, '');
    const d = { title: '', date: '', time: '', hours: null, mode: '', link: '', room: '', place: '', agenda: '', fns: [], people: [], who: '' };
    const lk = /https?:\/\/\S+/i.exec(body); if (lk) { d.link = lk[0]; body = body.replace(lk[0], ' '); }
    const md = /\b(offline|in[- ]person|face[- ]to[- ]face|online|virtual)\b/i.exec(body);
    if (md) { d.mode = /online|virtual/i.test(md[1]) ? 'online' : 'offline'; body = body.replace(md[0], ' '); }
    else if (d.link || /\b(zoom|google meet|gmeet|video call)\b/i.test(body)) d.mode = 'online';
    const w = /\bwith\s+(.+?)(?=\s+(?:on|at|for|from|tomorrow|today|next|this|coming|about|regarding|to discuss)\b|[.,;]?$)/i.exec(body);
    if (w) { d.who = w[1].trim(); body = body.replace(w[0], ' '); }
    const ab = /\b(?:about|regarding|to discuss|on the topic of)\s+(.+?)(?=\s+(?:on|at|for|tomorrow|today|next|this|coming)\b|$)/i.exec(body);
    if (ab) { d.agenda = ab[1].trim(); body = body.replace(ab[0], ' '); }
    const p = parseAdd('add ' + body + ' meeting') || {};
    d.date = p.date || ''; d.time = p.time || ''; d.hours = p.hours != null ? p.hours : null;
    let title = String(p.activity || '').replace(/\b(an?|the|new)\b/gi, ' ').replace(/\b(zoom|google meet|gmeet|video call)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    title = title.replace(/(^| )meeting( meeting)+$/i, ' meeting').trim();
    if (/^(meeting|meetings)?$/i.test(title)) title = '';
    if (!title && d.agenda) title = d.agenda.charAt(0).toUpperCase() + d.agenda.slice(1);
    d.title = title ? title.charAt(0).toUpperCase() + title.slice(1) : '';
    if (d.who) { const a = parseAttendees(d.who); d.fns = a.fns; d.people = a.people; d.unknown = a.unknown; if (!d.title) d.title = 'Meeting with ' + d.who.replace(/\b(the|team)\b/gi, ' ').replace(/\s+/g, ' ').trim(); }
    return d;
  }
  /* "Brand, Rahim and the Creative team" → functions + people */
  function parseAttendees(str) {
    const out = { fns: [], people: [], unknown: [], ambiguous: [] };
    if (!meetOn() || !MEET.signedIn()) return out;
    const roster = MEET.invitable();
    String(str).split(/,|;|\band\b|&|\+|\//i).map(x => x.trim()).filter(Boolean).forEach(part => {
      const pw = words(norm(part)).filter(x => ['team', 'function', 'all', 'everyone', 'people', 'members', 'whole', 'department', 'dept', 'from', 'in'].indexOf(x) === -1);
      if (!pw.length) return;
      const fk = Object.keys(FN_KEYS).find(k => k === pw.join('') || (() => { const lw = norm(FN_KEYS[k]).trim().split(' '); return pw.every(x => lw.some(l => l === x || tokMatch(l, x) >= 1.2 || (x.length >= 3 && l.indexOf(x) === 0))); })());
      if (fk && /team|function|all|everyone|whole|department/i.test(part) || (fk && !roster.some(e => norm(e.name).indexOf(' ' + pw[0]) !== -1))) { if (out.fns.indexOf(fk) === -1) out.fns.push(fk); return; }
      const scored = roster.map(e => { const nt = norm(e.name).trim().split(' '); let sc = 0; pw.forEach(x => { if (nt.some(l => l === x || (x.length >= 4 && tokMatch(l, x) >= 1.2))) sc++; }); return { e, sc }; }).filter(x => x.sc === pw.length);
      if (scored.length === 1) { if (out.people.indexOf(scored[0].e.enroll) === -1) out.people.push(scored[0].e.enroll); }
      else if (scored.length > 1) out.ambiguous.push({ part, opts: scored.slice(0, 6).map(x => x.e) });
      else if (fk) { if (out.fns.indexOf(fk) === -1) out.fns.push(fk); }
      else out.unknown.push(part);
    });
    return out;
  }
  function inviteeSummary(d) {
    const bits = d.fns.map(k => `<b>${escH(FN_KEYS[k])}</b> (${MEET.resolveInvitees([k], []).length})`).concat(d.people.map(en => '<b>' + escH(short(nameOfEnroll(en))) + '</b>'));
    return bits.join(', ');
  }
  function startMeeting(d) {
    if (!meetOn()) return say('Meetings aren\'t available on this page.', { pose: 'concern' });
    if (needsSignIn()) return say('Please sign in first, then I can send meeting invites. 🔐', { pose: 'concern' });
    if (guest()) return say('Guests can\'t call meetings. Ask a colleague to invite you. 🙂', { pose: 'concern' });
    d.fns = d.fns || []; d.people = d.people || [];
    S.flow = { name: 'meet', data: d, step: '', handle: meetHandle };
    say('<p>🎥 Let\'s set up the meeting. (Type <i>cancel</i> to stop.)</p>', { pose: 'happy', fast: true });
    meetNext();
  }
  function meetNext() {
    const f = S.flow; if (!f || f.name !== 'meet') return; const d = f.data;
    if (!d.title) { f.step = 'title'; return say('<p>What\'s the meeting about? I\'ll use it as the title.</p>', { pose: 'listen', hold: 0 }); }
    if (!d.date) {
      f.step = 'date'; const nx = workingDay(today()) ? today() : nextWorking(today()), n2 = nextWorking(nx);
      return say(`<p>Which day is <b>${escH(d.title)}</b>?</p>`, { pose: 'listen', hold: 0, chips: [nx, n2, nextWorking(n2)].map(x => ({ label: dayName(x).slice(0, 3) + ' ' + fmtD(x), run: () => { d.date = x; meetNext(); } })) });
    }
    if (!d.time) { f.step = 'time'; return say('<p>What time does it start?</p>', { pose: 'listen', hold: 0, chips: ['10:00', '11:00', '12:00', '14:30', '15:00', '16:00'].map(x => ({ label: MEET.fmtTime(x), run: () => { d.time = x; meetNext(); } })) }); }
    if (d.hours == null) { f.step = 'hours'; return say('<p>How long will it run?</p>', { pose: 'listen', hold: 0, chips: [[.5, '30 min'], [1, '1 hour'], [1.5, '1½ hours'], [2, '2 hours']].map(x => ({ label: x[1], run: () => { d.hours = x[0]; meetNext(); } })) }); }
    if (!d.mode && d.link) d.mode = 'online';
    if (!d.mode) { f.step = 'mode'; return say('<p>Is it <b>online</b> or <b>offline</b>?</p>', { pose: 'listen', hold: 0, chips: [['online', '🎥 Online'], ['offline', '📍 Offline']].map(x => ({ label: x[1], run: () => { d.mode = x[0]; meetNext(); } })) }); }
    if (d.mode === 'offline' && !d.room) { f.step = 'room'; return say('<p>Which <b>meeting room</b>?</p>', { pose: 'listen', hold: 0 }); }
    if (d.mode === 'offline' && !d.place) { f.step = 'place'; return say('<p>And the <b>place</b>? e.g. the building and floor.</p>', { pose: 'listen', hold: 0 }); }
    if (d.mode !== 'offline' && !d.link) { f.step = 'link'; return say('<p>Please paste the <b>meeting link</b>: a Google Meet (<i>https://meet.google.com/…</i>) or Zoom (<i>https://…zoom.us/j/…</i>) link.</p><p class="m-muted">Create the meeting in Google Meet or Zoom first, then copy its link here.</p>', { pose: 'listen', hold: 0 }); }
    if (MEET.signedIn() && !d.fns.length && !d.people.length) {
      f.step = 'who';
      return say(`<p>Who should be in the meeting? Type <b>names</b> and/or <b>functions</b>, separated by commas, e.g. <i>Brand, Creative, Rahim</i>.</p>${d.unknown && d.unknown.length ? `<p class="m-muted">I couldn't find: ${escH(d.unknown.join(', '))}.</p>` : ''}`,
        { pose: 'listen', hold: 0, chips: [{ label: '📋 Pick from a list', run: () => { S.flow = null; MEET.open(d); say('I\'ve opened the meeting form with what you told me. Pick the people and functions there, then press <b>Send invites</b>. 🙂', { fast: true }); } }] });
    }
    f.step = 'confirm';
    const n = MEET.signedIn() ? MEET.resolveInvitees(d.fns, d.people).length : 0;
    say(`<p>Here's the meeting — shall I ${n ? 'send the invites' : 'add it'}?</p><ul>
      <li><b>${escH(d.title)}</b>${d.agenda && d.agenda.trim().toLowerCase() !== d.title.trim().toLowerCase() ? ' — ' + escH(d.agenda) : ''}</li>
      <li>${escH(dayName(d.date))}, ${escH(fmtD(d.date))} · ${escH(MEET.fmtTime(d.time))}, ${escH(d.hours)}h${workingDay(d.date) ? '' : ' <span class="m-muted">(not a working day)</span>'}</li>
      <li>${d.mode === 'offline' ? '📍 ' + escH(MEET.whereText(d)) : '🔗 ' + escH(d.link)}</li>
      ${n ? `<li>👥 ${inviteeSummary(d)}: <b>${plural(n, 'person', 'people')}</b></li>` : MEET.signedIn() ? '' : '<li class="m-muted">Not signed in: it goes into this browser\'s calendar only.</li>'}</ul>`,
      { pose: 'think', hold: 0, chips: [{ label: n ? '📨 Send invites' : '➕ Add it', cls: 'solid', run: saveMeeting },
        { label: '👥 Change people', run: () => { d.fns = []; d.people = []; meetNext(); } }, { label: '🕒 Change time', run: () => { d.date = ''; d.time = ''; meetNext(); } },
        { label: 'Cancel', run: () => { S.flow = null; say('Okay, no meeting. 👍', { fast: true }); } }] });
  }
  function meetHandle(text, t) {
    const f = S.flow, d = f.data, v = String(text).trim();
    if (f.step === 'title') { if (v.length < 2) return say('Please type a short title. 🙂', { hold: 0 }); d.title = v.charAt(0).toUpperCase() + v.slice(1, 200); return meetNext(); }
    if (f.step === 'date') { const ds = parseDateQ(t); if (!ds) return say('I didn\'t catch the date. Try <i>tomorrow</i>, <i>next Sunday</i> or <i>24 Dec</i>.', { hold: 0 }); if (ds < today()) return say('That date has passed. Which day?', { hold: 0 }); d.date = ds; const tm = /\b(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\b/i.exec(v.replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3}/i, '')); if (tm && /[:.]|am|pm/i.test(tm[1])) d.time = MEET.normTime(tm[1]) || d.time; return meetNext(); }
    if (f.step === 'time') { const tm = MEET.normTime(v.replace(/^at\s+/i, '')); if (!tm) return say('What time? e.g. <i>11am</i>, <i>2:30 pm</i> or <i>15:00</i>.', { hold: 0 }); d.time = tm; return meetNext(); }
    if (f.step === 'hours') { const m = /(\d+(?:\.\d+)?)\s*(min|minute|minutes|m)?\b/i.exec(v); let hv = m ? parseFloat(m[1]) : /half/.test(t) ? .5 : NaN; if (m && m[2]) hv = hv / 60; if (!(hv > 0 && hv <= 12)) return say('How long? e.g. <i>1 hour</i>, <i>90 min</i> or <i>0.5</i>.', { hold: 0 }); d.hours = Math.round(hv * 4) / 4 || .25; return meetNext(); }
    if (f.step === 'mode') { if (/\b(offline|in person|face to face|office|room)\b/i.test(v)) d.mode = 'offline'; else if (/\b(online|virtual|zoom|meet)\b|https?:/i.test(v)) { d.mode = 'online'; const u = (/https?:\/\/\S+/i.exec(v) || [''])[0]; if (MEET.validLink(u)) d.link = u; } else return say('Please type <i>online</i> or <i>offline</i>.', { hold: 0 }); return meetNext(); }
    if (f.step === 'room' || f.step === 'place') { if (!v) return say('Please type the ' + (f.step === 'room' ? 'meeting room' : 'place') + '. 🙂', { hold: 0 }); d[f.step] = v.slice(0, f.step === 'room' ? 120 : 200); return meetNext(); }
    if (f.step === 'link') { const lk = (/https?:\/\/\S+/i.exec(v) || [''])[0].replace(/[).,;]+$/, ''); if (!MEET.validLink(lk)) return say('That doesn\'t look like a Google Meet or Zoom link. 🤔 It should start with <i>https://meet.google.com/</i> or <i>https://…zoom.us/</i>. Please paste it again.', { pose: 'concern', hold: 0 }); d.link = lk; return meetNext(); }
    if (f.step === 'who') {
      const a = parseAttendees(v);
      d.fns = a.fns; d.people = a.people; d.unknown = a.unknown;
      if (a.ambiguous.length) {
        const amb = a.ambiguous[0];
        return say(`<p>Which <b>${escH(amb.part)}</b> do you mean?</p>`, { pose: 'think', hold: 0, chips: amb.opts.map(e => ({ label: short(e.name) + (e.designation ? ' · ' + e.designation.slice(0, 24) : ''), run: () => { if (d.people.indexOf(e.enroll) === -1) d.people.push(e.enroll); meetNext(); } })) });
      }
      if (!d.fns.length && !d.people.length) return say(`I couldn't find ${escH(a.unknown.join(', ') || 'anyone')} in the roster. Try first and last names, or a function such as <i>Brand</i> or <i>Digital</i>.`, { pose: 'concern', hold: 0 });
      return meetNext();
    }
    if (f.step === 'confirm') { if (/\b(yes|send|ok|okay|sure|yep|confirm|haan|ha|add)\b/.test(t)) return saveMeeting(); if (/\b(no|cancel)\b/.test(t)) { S.flow = null; return say('Okay, no meeting. 👍'); } return say('Shall I send it? Tap “Send invites” or type <i>yes</i>.', { hold: 0 }); }
  }
  async function saveMeeting() {
    const f = S.flow; if (!f || f.name !== 'meet') return; S.flow = null;
    const d = f.data;
    const r = await MEET.create({ title: d.title, date: d.date, time: d.time, hours: d.hours, mode: d.mode, link: d.link, room: d.room, place: d.place, agenda: d.agenda, fns: d.fns, people: d.people });
    if (!r.ok) { S.flow = f; return say('I couldn\'t set it up: ' + escH(r.error || 'unknown error'), { pose: 'concern', chips: [{ label: 'Try again', run: saveMeeting }, { label: '📋 Open the form', run: () => { S.flow = null; MEET.open(d); } }] }); }
    pose('happy', 3000);
    say(r.count ? `📨 Invites sent to <b>${plural(r.count, 'person', 'people')}</b> for <b>${escH(d.title)}</b>, ${escH(fmtD(d.date))} at ${escH(MEET.fmtTime(d.time))}. It's in your calendar too, and theirs. I'll let you know as people reply.` : `✅ <b>${escH(d.title)}</b> is in your calendar for ${escH(fmtD(d.date))} at ${escH(MEET.fmtTime(d.time))}.`,
      { pose: 'happy', chips: [{ label: '🎥 My meetings', run: showMeetings }].concat(r.count ? [{ label: '✖ Cancel this meeting', run: () => MEET.cancel(r.meetingId).then(ok => ok && say('Cancelled. Everyone invited is told. 👍', { fast: true })) }] : []) });
  }
  function showMeetings() {
    if (!meetOn()) return say('Meetings aren\'t available on this page.', { pose: 'concern' });
    const td = today(), list = MEET.meetings().filter(m => m.date >= td && !m.cancelled).slice(0, 8);
    const pend = MEET.pending();
    if (!list.length) return say('You have no upcoming meetings. 📭', { pose: 'happy', chips: [{ label: '🎥 Call a meeting', run: () => startMeeting({}) }] });
    const rows = list.map(m => `<li><b>${escH(dayName(m.date).slice(0, 3))} ${escH(fmtD(m.date))}, ${escH(MEET.fmtTime(m.time))}</b> — ${escH(m.title)}${m.myStatus === 'invited' ? ' <span class="m-muted">(not answered)</span>' : m.mine ? ' <span class="m-muted">(you organised)</span>' : ''}${m.link ? ` · <a href="${escH(m.link)}" target="_blank" rel="noopener">Join</a>` : m.mode === 'offline' ? ' · 📍 ' + escH(MEET.whereText(m)) : ''}</li>`);
    const chips = pend.slice(0, 2).reduce((a, x) => a.concat([{ label: '✅ Accept “' + x.title.slice(0, 24) + '”', run: () => MEET.respond(x.id, 'accepted') }, { label: '❌ Decline', run: () => MEET.respond(x.id, 'declined') }]), []);
    return ans(`<p>🎥 Your upcoming meetings:</p><ul>${rows.join('')}</ul>${pend.length ? `<p>${plural(pend.length, 'invite')} waiting for your reply.</p>` : ''}`,
      { pose: 'talk', chips: chips.concat([{ label: '📋 Meetings page', run: () => go('meetings') }, { label: '🎥 Call a meeting', run: () => startMeeting({}) }]) });
  }
  function kbMeet(q) {
    if (!meetOn()) return null;
    if (/\b(my meetings|next meeting|upcoming meetings?|meetings? (today|tomorrow|this week)|any meetings?|meeting invites?|do i have (a |any )?meetings?)\b/.test(q.t)) return () => { S.fbQ = null; showMeetings(); };
    if (/^ (call|new|start|arrange|set up|setup|schedule|organi[sz]e) (a |an )?(meeting|zoom|google meet) $/.test(q.t)) return () => startMeeting({});
    return null;
  }

  /* =====================================================================
     6i. Bangla and Banglish — "amar aj ki kaj", "calendar kothay",
         "আজ আমার কাজ কী" are turned into the English phrases MAYA already
         understands, before anything else reads the message
     ===================================================================== */
  const BN_DIG = '০১২৩৪৫৬৭৮৯';
  const nfc = s => (s.normalize ? s.normalize('NFC') : s);
  /* whole phrases first (longest wins), then single words */
  const BN_PHRASES = [
    ['টার্গেট পূরণ|লক্ষ্য পূরণ|লক্ষ্যমাত্রা পূরণ|target puron|target puron hobe|target fill', 'hit target'],
    ['kaj korche na|kaj kore na|kaj korena|kaj korchena|cholche na|cholchena|কাজ করছে না|কাজ করে না|চলছে না', 'is not working problem'],
    ['amar report er ki holo|report er ki holo|report ki holo|report er khobor|report er update|রিপোর্টের কী হলো|রিপোর্টের কি হলো|রিপোর্ট কী হলো', 'what happened to my report'],
    ['ami ki korlam|ami ki korechi|ki ki korlam|ki kaj korlam|ki kaj korechi|আমি কী করলাম|আমি কি করলাম|কী কাজ করলাম|কি কাজ করেছি', 'what did i do'],
    ['amar boss ke|amar supervisor ke|amar boss k|boss ke|আমার বস কে|আমার সুপারভাইজার কে', 'who is my supervisor'],
    ['meeting dako|meeting daki|meeting dao|meeting dite chai|meeting call koro|meeting set koro|meeting korbo|meeting dakte chai|meeting arrange koro|মিটিং ডাকো|মিটিং ডাক|মিটিং দাও|মিটিং কল করো|মিটিং কল কর|মিটিং করব|মিটিং করবো|মিটিং সেট করো', '\u0001meet'],
    ['amar meeting|meeting gulo|meeting ache|kono meeting|আমার মিটিং|মিটিং আছে|মিটিংগুলো', 'my meetings'],
    ['chuti nibo|chuti chai|chutir abedon|chuti nite chai|leave nibo|ছুটি নেব|ছুটি নিব|ছুটি চাই|ছুটির আবেদন', 'how do i ask for leave'],
    ['chuti kobe|porer chuti|next chuti|ছুটি কবে|পরের ছুটি', 'next holiday'],
    ['ei soptah|ei shoptaho|ei soptahe|ei week|ei sopta|এই সপ্তাহ|এই সপ্তাহে', 'this week'],
    ['agami soptah|porer soptah|next soptah|আগামী সপ্তাহ|পরের সপ্তাহ', 'next week'],
    ['gotokal|gotokaal|goto kal|গতকাল', 'yesterday'],
    ['add koro|add kor|add korbo|add kore dao|jog koro|jog kor|jukto koro|jog kore dao|যোগ করো|যোগ কর|যোগ করে দাও|অ্যাড করো|এড করো', '\u0001add'],
    ['shuru korchi|suru korchi|shuru koro|suru koro|start korchi|start koro|শুরু করছি|শুরু করো|শুরু কর', '\u0001start'],
    ['sesh hoyeche|shesh hoyeche|sesh korechi|shesh korechi|hoye geche|kore felechi|done koro|sesh|shesh|শেষ হয়েছে|শেষ করেছি|হয়ে গেছে|শেষ', 'done'],
    ['khuje dao|khujo|khojo|search koro|খুঁজে দাও|খোঁজো|খুঁজো', '\u0001search'],
    ['dekhao|dekhan|dekhaw|dekhaben|dekhte chai|দেখাও|দেখান|দেখতে চাই', 'show'],
    ['kon jaygay|kothay|kothai|kotha|কোথায়|কোন জায়গায়', 'where is'],
    ['kivabe|kibhabe|kivabey|kemne|kemone|কিভাবে|কীভাবে|কেমনে', 'how do i'],
    ['help koro|sahajjo|shahajjo|sahajjo koro|সাহায্য করো|সাহায্য', 'help'],
    ['somossa|shomossha|somossha|shomossa|সমস্যা', 'problem'],
    ['assalamu alaikum|assalamualaikum|salam|আসসালামু আলাইকুম|সালাম|হ্যালো', 'hello'],
    ['evidence chara|evidence charai|evidence chhara|proman chara|প্রমাণ ছাড়া|এভিডেন্স ছাড়া', 'without evidence'],
    ['evidence soho|evidence shoho|evidence diye|প্রমাণ সহ|এভিডেন্স সহ', 'with evidence'],
    ['kemon korche|kemon kaj korche|kemon cholche|কেমন করছে|কেমন চলছে', 'how is doing performance'],
    ['shobar|sobar|sokoler|shokoler|সবার|সকলের', 'team'],
    ['agrogoti|ogrogoti|progoti|অগ্রগতি|প্রগতি', 'progress'],
    ['dhonnobad|dhonyobad|ধন্যবাদ', 'thanks']
  ].map(([k, v]) => [k.split('|').map(nfc).sort((a, b) => b.length - a.length), v]);
  const BN_WORDS = {
    amar: 'my', amr: 'my', ami: 'i', ki: 'what', kii: 'what', kaj: 'tasks', kaaj: 'tasks', kam: 'tasks', aj: 'today', aaj: 'today', ajke: 'today', aajke: 'today',
    kal: 'tomorrow', kalke: 'tomorrow', agamikal: 'tomorrow', agamikaal: 'tomorrow', ar: 'and', ebong: 'and', ekhon: 'now', baki: 'overdue', bakee: 'overdue',
    chuti: 'holiday', soptah: 'week', shoptaho: 'week', mash: 'month', mas: 'month', ei: 'this', gulo: '', ta: '', ti: '', er: '', te: '', ache: '', ase: '', koto: 'how many',
    'আজ': 'today', 'আজকে': 'today', 'আমার': 'my', 'আমি': 'i', 'কাজ': 'tasks', 'কী': 'what', 'কি': 'what', 'কাল': 'tomorrow', 'কালকে': 'tomorrow', 'আগামীকাল': 'tomorrow',
    'বাকি': 'overdue', 'ছুটি': 'holiday', 'সপ্তাহ': 'week', 'মাস': 'month', 'এই': 'this', 'এবং': 'and', 'আর': 'and', 'এখন': 'now', 'কত': 'how many',
    'ক্যালেন্ডার': 'calendar', 'মিটিং': 'meeting', 'রিপোর্ট': 'report', 'টাস্ক': 'task', 'এভিডেন্স': 'evidence', 'প্রমাণ': 'evidence', 'নোটিফিকেশন': 'notifications',
    'স্কোরকার্ড': 'scorecard', 'ড্যাশবোর্ড': 'dashboard', 'ব্র্যান্ড': 'brand', 'ক্রিয়েটিভ': 'creative', 'ডিজিটাল': 'digital', 'দল': 'team', 'টিম': 'team',
    'অ্যাক্টিভিটি': 'activity', 'কর্মসূচি': 'activity', 'পেজ': 'page', 'গ্লসারি': 'glossary', 'ছুটির': 'holiday', 'ঘণ্টা': 'hours', 'ঘন্টা': 'hours',
    'কেন': 'why', 'কমলো': 'dropped', 'কমেছে': 'dropped', 'কমল': 'dropped', 'বাড়লো': 'rose', 'বেড়েছে': 'rose', 'বাড়ল': 'rose', 'তুলনা': 'compare',
    'টার্গেট': 'target', 'লক্ষ্য': 'target', 'লক্ষ্যমাত্রা': 'target', 'রাজস্ব': 'revenue', 'খরচ': 'spend'
  };
  Object.keys(BN_WORDS).forEach(k => { const n = nfc(k); if (n !== k) BN_WORDS[n] = BN_WORDS[k]; });
  const BN_SUFFIX = ['গুলো', 'গুলি', 'টায়', 'টার', 'টা', 'টি', 'কে', 'তে', 'ের', 'এর', 'র', 'ে', 'য়'].map(nfc);
  const hasBn = s => /[\u0980-\u09ff]/.test(s);
  const BANGLISH_CUE = /\b(amar|amr|ami|kaj|kaaj|kothay|kothai|kivabe|kibhabe|dekhao|koro|korbo|korchi|korlam|ajke|aajke|gotokal|agamikal|dhonnobad|somossa|shomossha|chuti|soptah|meeting dako|sesh|shesh|khojo|ghonta|bikel|sokal|dupur|sathe|shathe|sobar|shobar|kemon|chara|chhara|agrogoti|progoti|proman)\b/;
  /* returns the English reading of a Bangla / Banglish message, or '' when it is already English */
  function toEnglish(raw) {
    let s = nfc(String(raw || '')).toLowerCase();
    if (!hasBn(s) && !BANGLISH_CUE.test(s)) return '';
    s = s.replace(/[০-৯]/g, d => String(BN_DIG.indexOf(d)));
    s = ' ' + s.replace(/[।?!,]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    /* "2 ghontar jonno" → "for 2 hours"; "3tay", "৩টায়", "3 tar somoy" → "at 3"; bikel / dupur / rat → pm */
    s = s.replace(/ (\d+(?:\.\d+)?) ?(ghontar|ghonta|ghanta|ঘণ্টার|ঘন্টার|ঘণ্টা|ঘন্টা)( er| r)?( jonno| জন্য)? /g, ' for $1 hours ');
    s = s.replace(/ (\d+(?:\.\d+)?) ?(minit|minute|মিনিট)(er|এর)?( jonno| জন্য)? /g, ' for $1 minutes ');
    const pm = /(^| )(bikel|bikal|dupur|sondha|shondha|rat|raat|বিকেল|বিকাল|দুপুর|সন্ধ্যা|রাত)( e| এ)?(?= )/.test(s), am = /(^| )(sokal|shokal|সকাল)( e| এ)?(?= )/.test(s);
    s = s.replace(/(^| )(bikel|bikal|dupur|sondha|shondha|rat|raat|sokal|shokal|বিকেল|বিকাল|দুপুর|সন্ধ্যা|রাত|সকাল)( e| এ)?(?= )/g, ' ');
    s = s.replace(/ (\d{1,2})(?:[:.](\d{2}))? ?(tay|tai|tar somoy|tar shomoy|ta|টায়|টার সময়|টা)(?= )/g, (m, h, mm) => ' at ' + h + (mm ? ':' + mm : '') + (pm ? 'pm' : am ? 'am' : '') + ' ');
    /* "brand ar maksud er sathe" → "with brand and maksud" */
    s = s.replace(/ ([^ ]+(?: (?:ar|and|o|আর|ও|এবং) [^ ]+)*?)(?: (?:er|r|এর))? (sathe|shathe|sathey|songe|shonge|সাথে|সঙ্গে) /g, ' with $1 ');
    BN_PHRASES.forEach(([alts, rep]) => { alts.forEach(a => { s = s.split(' ' + a + ' ').join(' ' + rep + ' '); }); });
    s = s.split(' ').map(w => {
      if (!w) return w;
      if (Object.prototype.hasOwnProperty.call(BN_WORDS, w)) return BN_WORDS[w];
      if (hasBn(w)) { for (const suf of BN_SUFFIX) { if (w.length > suf.length + 1 && w.endsWith(suf)) { const b = w.slice(0, -suf.length); if (BN_WORDS[b] != null) return BN_WORDS[b]; } } }
      return w;
    }).join(' ');
    /* verbs said last in Bangla go first in English: "budget review kal add" → "add budget review tomorrow" */
    const front = { '\u0001meet': 'call a meeting', '\u0001add': 'add', '\u0001start': 'start', '\u0001search': 'search' };
    Object.keys(front).forEach(k => { if (s.indexOf(' ' + k + ' ') !== -1) s = ' ' + front[k] + ' ' + s.split(' ' + k + ' ').join(' ') + ' '; });
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  /* =====================================================================
     6j. Voice — talk to MAYA with the mic, and she reads her answers
         aloud (the browser's own speech tools; her jaw moves as she talks)
     ===================================================================== */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const TTS = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  const VOICE = { rec: null, speak: lsGet('speak', false), lang: lsGet('voiceLang', 'en-US') };
  let elMic = null, elSpk = null;
  const PH = 'Ask MAYA, or attach a file…';
  function speakable(html) {
    const d = document.createElement('div'); d.innerHTML = String(html).replace(/<li>/g, '<li>. ').replace(/<\/p>/g, '. </p>');
    let s = (d.textContent || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, ' ').replace(/https?:\/\/\S+/g, 'the link').replace(/([.:;,!?])\s*\.(?=\s|$)/g, '$1').replace(/\s+/g, ' ').trim();
    if (s.length > 360) { const cut = s.slice(0, 360); const p = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! ')); s = (p > 120 ? cut.slice(0, p + 1) : cut + '…'); }
    return s;
  }
  function pickVoice(lang) {
    const vs = (TTS && speechSynthesis.getVoices()) || [];
    const base = lang.slice(0, 2);
    const pool = vs.filter(v => v.lang && v.lang.toLowerCase().indexOf(base) === 0);
    return pool.find(v => /female|zira|samantha|susan|hazel|libby|sonia|aria|jenny|natasha|google uk english female|tanishaa|nabanita/i.test(v.name)) || pool.find(v => /en-gb|en-in/i.test(v.lang)) || pool[0] || null;
  }
  function speak(html, force) {
    if (!VOICE.speak || !TTS || (!S.open && !force)) return;
    const txt = speakable(html); if (!txt) return;
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = hasBn(txt) ? 'bn-BD' : 'en-GB';
    const v = pickVoice(u.lang); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = 1.03; u.pitch = 1.1;
    u.onstart = () => pose('talk', 0);
    u.onend = u.onerror = () => { setTimeout(() => { if (!speechSynthesis.speaking) pose('idle'); }, 60); };
    try { speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  }
  function hush() { if (TTS) { try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } } }
  function setSpeak(on, quiet) {
    VOICE.speak = !!on; lsSet('speak', VOICE.speak);
    if (!on) hush();
    if (elSpk) { elSpk.setAttribute('aria-pressed', on ? 'true' : 'false'); elSpk.title = on ? 'Reading answers aloud — tap to mute' : 'Read answers aloud'; elSpk.classList.toggle('on', !!on); }
    if (!quiet) say(on ? (TTS ? '🔊 I\'ll read my answers aloud. Say or type “mute” to stop.' : 'Sorry, this browser can\'t read text aloud.') : '🔇 Okay, I\'ll stay quiet.', { fast: true, pose: on ? 'happy' : 'idle', noFb: true });
  }
  function syncLangBtn() {
    const b = elPanel && qs('.mh-lang', elPanel); if (!b) return;
    if (elInput) elInput.placeholder = LANG.v === 'bn' ? 'MAYA-কে জিজ্ঞেস করুন…' : PH;
    if (qs('.maya-quick', elPanel)) renderQuick();
    b.classList.toggle('on', LANG.v === 'bn'); b.setAttribute('aria-pressed', LANG.v === 'bn' ? 'true' : 'false');
    b.title = LANG.v === 'bn' ? 'Answering in বাংলা — tap for English' : 'Answering in English — tap for বাংলা';
  }
  function setLang(l) {
    LANG.v = l === 'bn' ? 'bn' : 'en'; LANG.msg = false; lsSet('lang', LANG.v);
    VOICE.lang = LANG.v === 'bn' ? 'bn-BD' : 'en-US'; lsSet('voiceLang', VOICE.lang);
    syncLangBtn();
  }
  function setVoiceLang(lang) {
    VOICE.lang = lang; lsSet('voiceLang', lang);
    say(lang === 'bn-BD' ? '🎙 ঠিক আছে! Tap the mic and speak in <b>Bangla</b>. I\'ll understand most everyday phrases.' : '🎙 Okay — the mic now listens in <b>English</b>.', { fast: true, pose: 'happy', noFb: true });
  }
  function listen() {
    if (!SR) return say('Voice input isn\'t available in this browser. Chrome or Edge on a computer or Android phone support it. 🎙', { pose: 'concern', noFb: true });
    if (VOICE.rec) { try { VOICE.rec.stop(); } catch (e) { /* ignore */ } return; }
    if (!lsGet('micNote', false)) { lsSet('micNote', true); say('<p>🎙 Speak now. A note: the browser turns speech into text with its own online service (in Chrome, Google\'s). The MMS doesn\'t keep any recording.</p><p class="m-muted">Say “voice Bangla” to talk in Bangla.</p>', { fast: true, noFb: true }); }
    hush();
    const r = new SR(); r.lang = VOICE.lang; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    VOICE.rec = r; let final = '';
    elMic.classList.add('on'); elMic.setAttribute('aria-pressed', 'true'); elInput.placeholder = VOICE.lang === 'bn-BD' ? 'শুনছি…' : 'Listening…'; pose('listen', 0);
    r.onresult = e => { let interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const tr = e.results[i][0].transcript; if (e.results[i].isFinal) final += tr; else interim += tr; } elInput.value = (final + interim).trim(); };
    r.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') say('I can\'t use the microphone. Allow it for this site (the 🔒 icon by the address), then tap the mic again.', { pose: 'concern', noFb: true });
      else if (e.error === 'no-speech') say('I didn\'t hear anything. Tap the 🎙 and try again.', { fast: true, noFb: true });
      else if (e.error === 'network') say('Voice input needs an internet connection. You can still type. 🙂', { fast: true, noFb: true });
    };
    r.onend = () => { VOICE.rec = null; elMic.classList.remove('on'); elMic.setAttribute('aria-pressed', 'false'); elInput.placeholder = PH; pose('idle'); if (elInput.value.trim()) send(); };
    try { r.start(); } catch (e) { VOICE.rec = null; elMic.classList.remove('on'); }
  }
  function kbVoice(q) {
    const t = q.t;
    if (/\b(mute|stop (talking|speaking|reading)|be quiet|silent|dont (talk|speak|read)|read aloud off|voice off|sound off)\b/.test(t)) return () => { S.fbQ = null; setSpeak(false); };
    if (/\b(read (it |that |answers |your answers )?(aloud|out loud|out)|speak to me|talk to me|voice on|sound on|read aloud on|unmute|say it)\b/.test(t)) return () => { S.fbQ = null; setSpeak(true); };
    if (/\b(voice|mic|microphone|speak|listen|talk)( in)? (bangla|bengali|bangla te)\b|\b(bangla|bengali) (voice|mic)\b/.test(t)) return () => { S.fbQ = null; setVoiceLang('bn-BD'); };
    if (/\b(voice|mic|microphone|speak|listen|talk)( in)? english\b|\benglish (voice|mic)\b/.test(t)) return () => { S.fbQ = null; setVoiceLang('en-US'); };
    if (/\b(can i|how do i|how to) (talk|speak) (to|with) (you|maya)\b|\bvoice (input|chat)\b|\buse (the )?mic\b/.test(t)) return () => { S.fbQ = null; say(`<p>${SR ? 'Yes! Tap the 🎙 next to the message box and speak. I send it when you stop.' : 'This browser can\'t take voice input. Chrome or Edge can.'}</p><p>${TTS ? 'To hear my answers, tap the 🔈 at the top of this chat or say “read aloud”.' : ''}</p><p class="m-muted">Say “voice Bangla” or “voice English” to switch the mic\'s language.</p>`, { pose: 'happy' }); };
    return null;
  }

  /* =====================================================================
     6k. Show me how — MAYA walks through a task on screen, lighting up
         each button and field in turn, with Next / Back / End
     ===================================================================== */
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  function firstVisible(sel) { return qsa(sel).find(visible) || null; }
  function field(name) { const el = qs('#modalForm [name="' + name + '"]'); return el ? (el.closest('.field, .check-field') || el) : null; }
  const modalOpen = () => !!qs('#modalRoot .modal-overlay');
  function openIfClosed(sel) { return () => { if (!qs('#modalForm')) { const b = firstVisible(sel); if (b) b.click(); } }; }
  function closeIfOpen() { if (modalOpen() && has('closeModal')) closeModal(); }
  const myCal = () => !signedIn() || !has('currentProfileName') || !cloudObj().me || currentProfileName() === cloudObj().me.name;
  const WALKS = [
    { k: 'activity', t: 'add an activity', kw: ['add activity', 'add an activity', 'new activity', 'add a task', 'add task', 'new task', 'create activity', 'log activity', 'log work', 'plan an activity', 'add work', 'activity', 'calendar entry'],
      steps: [
        { view: 'calendar', close: true, sel: '[data-action="add-calendar"]', b: 'Press <b>+ Activity</b> on your Calendar (also on My Tasks and the Control Tower).' },
        { pre: openIfClosed('[data-action="add-calendar"]'), sel: () => field('activity'), b: 'Pick a task from your job description, or type a new one.' },
        { sel: () => field('timeline'), b: '<b>Single date</b>, or a start → end range for longer work.' },
        { sel: () => field('date'), b: 'The day it happens.' },
        { sel: () => field('frequency'), b: 'Does it repeat? Once, daily, weekly or monthly.' },
        { sel: () => field('hours'), b: 'Hours it takes. Aim for 8–10 hours per working day (Sun–Thu).' },
        { sel: () => field('category'), b: '<b>Innovative ✦</b> for new ideas, <b>Repetitive</b> for routine work.' },
        { sel: () => field('signoff'), b: 'Who signs it off when it\'s done. Usually your supervisor.' },
        { sel: '#modalForm [type="submit"]', b: 'Press <b>Add activity</b> to save. It shows on your calendar straight away. 🎉' }
      ] },
    { k: 'done', t: 'mark a task done and add evidence', kw: ['mark done', 'mark as done', 'complete a task', 'mark complete', 'evidence', 'add evidence', 'attach evidence', 'upload evidence', 'proof', 'finish a task', 'status'],
      steps: [
        { view: 'calendar', close: true, sel: '.cal-day.today, .cal-day', b: 'Click a day on the calendar (today is highlighted) to open its activities.' },
        { pre: () => { if (!modalOpen() && has('openCalendarDay')) openCalendarDay(today()); }, sel: '#modalRoot .modal select', b: 'Change the status here: <b>In progress</b> while you work, <b>Done</b> when it\'s finished.' },
        { sel: '#modalRoot [data-action="edit-calendar"]', b: 'Press ✏️ to open the activity. Add the <b>evidence</b> (a link or a short note) and save. Done work with evidence scores best.' }
      ] },
    { k: 'meeting', t: 'call a meeting', when: () => !!window.MEET, kw: ['call a meeting', 'meeting', 'set up a meeting', 'invite people', 'zoom', 'google meet', 'schedule a meeting'],
      steps: [
        { view: 'meetings', close: true, sel: '[data-action="meet-new"]', b: 'On <b>Meetings</b> (or the 🔔 bell\'s Meetings tab), press <b>Call a meeting</b>. You can also just ask me: “call a meeting”.' },
        { pre: openIfClosed('[data-action="meet-new"]'), sel: () => field('title'), b: 'Give it a title.' },
        { sel: () => field('date'), b: 'The day, then the start time and how long it runs.' },
        { sel: () => field('link'), b: 'Paste the <b>Google Meet or Zoom</b> link. Create the meeting there first.' },
        { sel: () => field('fns') || field('agenda'), b: 'Invite whole functions…' },
        { sel: () => field('people') || field('agenda'), b: '…and/or individual people. Anyone can invite anyone.' },
        { sel: '#modalForm [type="submit"]', b: 'Press <b>Send invites</b>. Everyone gets a notification and the meeting lands in their calendar. 🎥' }
      ] },
    { k: 'assign', t: 'assign a task', when: () => has('canAssignTasks') && canAssignTasks(), kw: ['assign a task', 'assign task', 'assign activity', 'give a task', 'delegate', 'task order', 'assign work'],
      steps: [
        { view: 'calendar', close: true, sel: '[data-action="assign-task"]', b: 'Press <b>Assign task</b> on your Calendar.' },
        { pre: openIfClosed('[data-action="assign-task"]'), sel: () => field('fns') || field('task'), b: 'Choose whole functions…' },
        { sel: () => field('people') || field('task'), b: '…or individual people in your team.' },
        { sel: '#modalForm [type="submit"]', b: 'Send it. They accept it under the 🔔 bell, and it goes into their calendar.' }
      ] },
    { k: 'leave', t: 'ask for leave or movement', when: () => signedIn() && !guest(), kw: ['leave', 'ask for leave', 'apply for leave', 'take leave', 'day off', 'movement', 'official tour', 'out station'],
      steps: [
        { close: true, pre: () => { if (has('cuTrayToggle')) cuTrayToggle(false); }, sel: '#cloudUser .cu-chip, #cloudUser', b: 'Your name at the top right opens your account menu.' },
        { pre: () => { if (!firstVisible('#cuTray [data-action="leave-new"]') && has('cuTrayToggle')) cuTrayToggle(true); }, sel: '#cuTray [data-action="leave-new"], [data-action="leave-new"]', b: 'Press here to ask for <b>leave</b>. Your approver is notified.' },
        { pre: () => { if (!firstVisible('#cuTray [data-action="movement-new"]') && has('cuTrayToggle')) cuTrayToggle(true); }, sel: '#cuTray [data-action="movement-new"], [data-action="movement-new"]', b: 'Press <b>Movement</b> for an official tour or out-station duty.' }
      ] },
    { k: 'bell', t: 'check notifications', when: () => signedIn(), kw: ['notifications', 'notification', 'bell', 'approvals', 'sign off', 'signoff', 'inbox', 'receive a task', 'accept a task'],
      steps: [
        { close: true, sel: '#ordersBell', b: 'The 🔔 bell shows how many things wait for you.' },
        { pre: () => { if (!modalOpen() && has('openOrdersModal')) openOrdersModal(); }, sel: '#modalRoot .tabs', b: 'Each tab is one kind: meetings, task orders, sign-offs, reviews, leave and movement.' },
        { sel: '#modalRoot .modal-body, #modalRoot .modal', b: 'Act on each item here: accept, approve, decline… The count on the bell goes down as you do.' }
      ] },
    { k: 'search', t: 'find a page', kw: ['find a page', 'menu', 'navigate', 'move around', 'sidebar', 'search employee', 'switch person'],
      steps: [
        { close: true, sel: '#nav', b: 'The menu on the left lists every page your role can open. Tap a group name to open it.' },
        { sel: '#empPicker, .emp-picker, [aria-label="Search and select employee"]', b: 'Search a colleague here to open their calendar (if your role allows).' },
        { sel: '#tourBtn', b: 'The <b>?</b> starts the full guided tour of the MMS.' },
        { sel: '.maya-launch', b: 'And I\'m always here. Ask “where is…” and I\'ll take you there. 😊' }
      ] }
  ];
  const WK = { steps: null, i: 0, w: null, ring: null, tip: null, el: null, raf: 0 };
  function walkFor(t, toks) {
    const list = WALKS.filter(w => !w.when || w.when()).map(w => ({ w, s: scoreKw(t, toks, w.kw) })).filter(x => x.s >= 2).sort((a, b) => b.s - a.s);
    return list.length ? list[0].w : null;
  }
  function walkMenu() {
    const ok = WALKS.filter(w => !w.when || w.when());
    say('<p>🎯 Pick one and I\'ll show you on screen, step by step:</p>', { pose: 'point', chips: ok.map(w => ({ label: '▶ How to ' + w.t, run: () => walkStart(w) })) });
  }
  function walkSteps(w) { return '<ol>' + w.steps.map(s => '<li>' + s.b.replace(/<[^>]+>/g, '') + '</li>').join('') + '</ol>'; }
  function walkStart(w) {
    if (!w) return walkMenu();
    WK.w = w; WK.steps = w.steps; WK.i = 0;
    if (S.open) closePanel();
    elBubble.hidden = true;
    walkBuild();
    walkShow(0);
  }
  function walkBuild() {
    if (WK.ring) return;
    WK.ring = document.createElement('div'); WK.ring.className = 'maya-ring';
    WK.tip = document.createElement('div'); WK.tip.className = 'maya-tip'; WK.tip.setAttribute('role', 'dialog'); WK.tip.setAttribute('aria-live', 'polite');
    WK.tip.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b) return; const a = b.dataset.w; if (a === 'next') walkShow(WK.i + 1); else if (a === 'back') walkShow(WK.i - 1); else walkEnd(false); });
    document.body.appendChild(WK.ring); document.body.appendChild(WK.tip);
    const follow = () => { walkPlace(); WK.raf = requestAnimationFrame(follow); };
    WK.raf = requestAnimationFrame(follow);
    WK.key = e => { if (e.key === 'Escape') walkEnd(false); else if (e.key === 'ArrowRight') walkShow(WK.i + 1); else if (e.key === 'ArrowLeft' && WK.i > 0) walkShow(WK.i - 1); };
    document.addEventListener('keydown', WK.key, true);
  }
  async function walkShow(i) {
    if (!WK.steps) return;
    if (i >= WK.steps.length) return walkEnd(true);
    if (i < 0) i = 0;
    const s = WK.steps[i]; WK.i = i; WK.el = null;
    WK.tip.innerHTML = '<div class="mt-b">One moment…</div>';
    await wait(40);   /* let the Next click finish first, so menus that close on outside clicks stay open */
    if (WK.i !== i || !WK.steps) return;
    if (s.close) closeIfOpen();
    if (s.view && allowed(s.view) && (typeof ui === 'undefined' || ui.view !== s.view || !myCal())) { if (s.view === 'calendar' && !myCal() && has('cloudOpenCalendar')) await cloudOpenCalendar(cloudObj().me.name); go(s.view); await wait(500); }
    if (s.pre) { try { s.pre(); } catch (e) { /* ignore */ } await wait(450); }
    let el = null;
    for (let k = 0; k < 14 && !el; k++) { el = typeof s.sel === 'function' ? s.sel() : firstVisible(s.sel); if (el && !visible(el)) el = null; if (!el) await wait(120); }
    if (WK.i !== i || !WK.steps) return;
    WK.el = el;
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    const last = i === WK.steps.length - 1;
    WK.tip.innerHTML = `<div class="mt-h"><span class="mt-av">${avatarSVG()}</span><span>Step ${i + 1} of ${WK.steps.length} · How to ${escH(WK.w.t)}</span></div>
      <div class="mt-b">${s.b}${el ? '' : '<br><span class="m-muted">(I can\'t see it on this page right now.)</span>'}</div>
      <div class="mt-btns"><button type="button" data-w="end" class="mt-x">End</button>${i > 0 ? '<button type="button" data-w="back">← Back</button>' : ''}<button type="button" data-w="next" class="solid">${last ? 'Done ✓' : 'Next →'}</button></div>`;
    if (LIVE && LIVE.init) { try { LIVE.init(); } catch (e) { /* ignore */ } }
    pose(last ? 'happy' : 'point', 2500);
    const n = qs('[data-w="next"]', WK.tip); if (n) n.focus({ preventScroll: true });
    if (VOICE.speak && TTS) { hush(); speak(s.b, true); }
  }
  function walkPlace() {
    if (!WK.tip) return;
    const el = WK.el, r = el && el.isConnected ? el.getBoundingClientRect() : null;
    const W = window.innerWidth, H = window.innerHeight, tw = Math.min(340, W - 24);
    WK.tip.style.width = tw + 'px';
    if (!r || (!r.width && !r.height)) { WK.ring.style.display = 'none'; WK.tip.style.left = (W - tw) / 2 + 'px'; WK.tip.style.top = Math.max(16, H / 2 - 90) + 'px'; return; }
    const p = 6;
    Object.assign(WK.ring.style, { display: 'block', left: (r.left - p) + 'px', top: (r.top - p) + 'px', width: (r.width + p * 2) + 'px', height: (r.height + p * 2) + 'px' });
    const th = WK.tip.offsetHeight || 150;
    let top = r.bottom + 14; if (top + th > H - 10) top = r.top - th - 14; if (top < 10) top = Math.min(H - th - 10, Math.max(10, r.top + 10));
    let left = r.left + r.width / 2 - tw / 2; left = Math.max(12, Math.min(W - tw - 12, left));
    WK.tip.style.left = left + 'px'; WK.tip.style.top = top + 'px';
  }
  function walkEnd(done) {
    cancelAnimationFrame(WK.raf);
    if (WK.key) document.removeEventListener('keydown', WK.key, true);
    if (WK.ring) WK.ring.remove(); if (WK.tip) WK.tip.remove();
    const w = WK.w;
    WK.ring = WK.tip = WK.el = WK.steps = null; WK.key = null;
    hush();
    if (done && w) { pose('happy', 3000); bubble(`🎉 That's how to <b>${escH(w.t)}</b>. Your turn! Tap me if you want another walkthrough.`, () => walkMenu(), 9000); }
  }
  const HOWTO = /\b(show me how|how (do|can|should|would) (i|we|you)|how to|walk me through|teach me|guide me( through)?|demo|steps (to|for)|show me the steps|what are the steps)\b/;
  const SHOWNOW = /\b(show me|walk me through|guide me|demo|on screen|highlight)\b/;
  function kbWalk(q) {
    if (/\b(show me how|walk me through|walkthrough|guide me)\b/.test(q.t) && /^ (show me how|walk me through|walkthrough|guide me|show me a walkthrough|walkthroughs) $/.test(q.t)) return () => { S.fbQ = null; walkMenu(); };
    if (!HOWTO.test(q.t)) return null;
    const w = walkFor(q.t, q.toks);
    if (!w) return null;
    if (SHOWNOW.test(q.t)) return () => { S.fbQ = null; say(`▶ Let me show you how to <b>${escH(w.t)}</b>. Follow the glowing outline.`, { fast: true, pose: 'point', noFb: true }); setTimeout(() => walkStart(w), 900); };
    return () => ans(`<p>How to <b>${escH(w.t)}</b>:</p>${walkSteps(w)}`, { pose: 'point', chips: [{ label: '▶ Show me on screen', run: () => walkStart(w), cls: 'solid' }, { label: '🎯 Other walkthroughs', run: walkMenu }] });
  }

  /* =====================================================================
     6l. Follow-up on reported problems — users see what happened to
         their report; the admin can reply, and MAYA passes the reply on
     ===================================================================== */
  const REP_LBL = { open: '🟡 Open — not looked at yet', in_progress: '🔵 Seen — the admin is working on it', resolved: '✅ Fixed / closed' };
  const repSig = x => (x.status || 'open') + '|' + (x.admin_note || '');
  async function myReportRows(limit) {
    const c = cloudObj();
    if (!signedIn() || !c || !c.sb || !c.me) return null;
    try { const r = await c.sb.from('maya_reports').select('ticket,category,urgency,status,admin_note,description,created_at,resolved_at').eq('enroll', c.me.enroll).order('created_at', { ascending: false }).limit(limit || 20); return r.error ? null : (r.data || []); } catch (e) { return null; }
  }
  /* reports whose status or admin reply changed since the user last looked */
  async function reportNews() {
    const rows = await myReportRows(20); if (!rows) return [];
    const seen = lsGet('repSeen', {});
    return rows.filter(x => (x.status !== 'open' || x.admin_note) && seen[x.ticket] !== repSig(x));
  }
  function noteNotified(rows) { const n = lsGet('repNotified', {}); rows.forEach(x => { n[x.ticket] = repSig(x); }); lsSet('repNotified', n); }
  function markReportsSeen(rows) { const seen = lsGet('repSeen', {}); rows.forEach(x => { seen[x.ticket] = repSig(x); }); lsSet('repSeen', seen); }
  function reportCard(x) {
    return `<li><b>${escH(x.ticket)}</b> · ${escH(x.category)}<br>${escH(REP_LBL[x.status] || x.status || 'Open')}${x.status === 'resolved' && x.resolved_at ? ' · ' + escH(fmtD(String(x.resolved_at).slice(0, 10))) : ''}
      <br><span class="m-muted">You wrote: “${escH(String(x.description || '').slice(0, 120))}${String(x.description || '').length > 120 ? '…' : ''}”</span>
      ${x.admin_note ? `<div class="maya-quote">💬 <b>Admin:</b> ${escH(x.admin_note)}</div>` : ''}</li>`;
  }
  async function followUp(ticket) {
    S.fbQ = null;
    const rows = await myReportRows(20);
    if (!rows) return showMyReports(true);
    let list = rows;
    if (ticket) { list = rows.filter(x => x.ticket.toUpperCase() === ticket.toUpperCase()); if (!list.length) return say(`I can't find report <b>${escH(ticket)}</b> among yours. Here are your recent ones:`, { pose: 'concern' }).then(() => followUp('')); }
    if (!list.length) return say('You haven\'t reported any problems yet. 🙂', { chips: [{ label: '🛠 Report a problem', run: () => startReport() }] });
    const news = list.filter(x => lsGet('repSeen', {})[x.ticket] !== repSig(x) && (x.status !== 'open' || x.admin_note));
    markReportsSeen(list); noteNotified(list);
    S.repNews = Math.max(0, (S.repNews || 0) - news.length); refreshAttention();
    const shown = ticket ? list : list.slice(0, 6);
    return ans(`<p>${ticket ? 'Here\'s your report:' : news.length ? `📬 <b>${plural(news.length, 'update')}</b> on your reports:` : 'Your recent reports:'}</p><ul>${(news.length && !ticket ? news.concat(shown.filter(x => news.indexOf(x) === -1)).slice(0, 6) : shown).map(reportCard).join('')}</ul>`,
      { pose: news.length ? 'happy' : 'talk', chips: [{ label: '🛠 Report another problem', run: () => startReport() }].concat(list.some(x => x.status === 'resolved') ? [{ label: '😕 It\'s still broken', run: () => startReport('', { category: 'Something is broken', page: 'Still broken after ' + (list.find(x => x.status === 'resolved') || {}).ticket + ' was closed' }) }] : []) });
  }
  function kbFollowUp(q) {
    const tk = /\b(my-\d{6}-[a-z0-9]{4})\b/i.exec(q.text);
    if (tk) return () => followUp(tk[1]);
    if (/\b(what happened to|any (update|news|reply|answer) (on|about|to|for)|status of|update on|follow ?up on|did (the )?admin (reply|answer|see|fix)|has (the )?admin (replied|answered|seen|fixed)|reply (to|on|about) my)\b.*\b(report|reports|problem|problems|ticket|tickets|issue|issues|complaint)\b/.test(q.t) || /\b(my report|my reports|my ticket|my tickets|report status|ticket status|reported problems?)\b/.test(q.t)) return () => followUp('');
    return null;
  }
  /* admin: write a reply that the reporter sees in MAYA */
  function startReply(x) {
    S.flow = { name: 'reply', data: { x }, step: 'note', handle: replyHandle };
    say(`<p>💬 Reply to <b>${escH(x.ticket)}</b> (${escH(x.name || 'user')}). What should I tell them?</p><p class="m-muted">They'll see it next time they open MAYA. Type <i>cancel</i> to stop.</p>`, { pose: 'listen', hold: 0, noFb: true });
  }
  function replyHandle(text, t) {
    const f = S.flow, x = f.data.x, v = String(text).trim();
    if (f.step === 'note') {
      if (v.length < 2) return say('Please type a short reply. 🙂', { hold: 0 });
      f.data.note = v.slice(0, 1000); f.step = 'status';
      return say('Also change its status?', { pose: 'think', hold: 0, chips: [
        { label: '🔵 Seen — working on it', run: () => saveReply(x.status === 'resolved' ? 'resolved' : 'in_progress') },
        { label: '✅ Fixed — close it', run: () => saveReply('resolved'), cls: 'solid' },
        { label: 'Keep as is', run: () => saveReply(x.status || 'open') }] });
    }
    if (f.step === 'status') return saveReply(/fix|resolv|close|done/.test(t) ? 'resolved' : /work|seen|progress/.test(t) ? 'in_progress' : (x.status || 'open'));
  }
  async function saveReply(status) {
    const f = S.flow; if (!f || f.name !== 'reply') return; S.flow = null;
    const x = f.data.x, c = cloudObj(), patch = { admin_note: f.data.note, status };
    if (status === 'resolved' && x.status !== 'resolved') { patch.resolved_at = new Date().toISOString(); patch.resolved_by = meName(); }
    let res; try { res = await c.sb.from('maya_reports').update(patch).eq('id', x.id); } catch (e) { res = { error: e }; }
    if (res.error) return say('Couldn\'t save the reply: ' + escH(res.error.message || res.error), { pose: 'concern' });
    say(`✅ Reply saved on <b>${escH(x.ticket)}</b>${status !== x.status ? ' and marked ' + escH(REP_LBL[status].replace(/^\S+ /, '').split(' —')[0].toLowerCase()) : ''}. ${escH(short(x.name || 'They'))} will see it in MAYA.`, { pose: 'happy', chips: [{ label: '🛠 Open reports', run: showAdminReports }] });
    refreshBadge();
  }

  /* =====================================================================
     6m. Search your own work — "find activities about the Eid campaign in
         March", "what did I do last week", "search vendor"
     ===================================================================== */
  const MONTHS_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  function monthRange(y, m) { return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) }; }
  /* the time span a question talks about, and the text with it taken out */
  function periodOf(t) {
    const td = today(), d = parseD(td), Y = d.getFullYear(), M = d.getMonth();
    const weekStart = ds => addDays(ds, -parseD(ds).getDay());
    const R = (from, to, label, re) => ({ from, to, label, rest: t.replace(re, ' ') });
    let m;
    if ((m = /\b(today|todays)\b/.exec(t))) return R(td, td, 'today', m[0]);
    if ((m = /\byesterday\b/.exec(t))) return R(addDays(td, -1), addDays(td, -1), 'yesterday', m[0]);
    if ((m = /\b(this|current) week\b/.exec(t))) return R(weekStart(td), td, 'this week', m[0]);
    if ((m = /\b(last|previous|past) week\b/.exec(t))) { const s = addDays(weekStart(td), -7); return R(s, addDays(s, 6), 'last week', m[0]); }
    if ((m = /\b(this|current) month\b/.exec(t))) return R(monthRange(Y, M).from, td, 'this month', m[0]);
    if ((m = /\b(last|previous|past) month\b/.exec(t))) { const r = monthRange(M ? Y : Y - 1, M ? M - 1 : 11); return R(r.from, r.to, 'last month', m[0]); }
    if ((m = /\b(?:last|past|previous) (\d{1,3}) days?\b/.exec(t))) return R(addDays(td, -(+m[1] - 1)), td, 'the last ' + m[1] + ' days', m[0]);
    if ((m = /\b(this|last) year\b/.exec(t))) { const y = m[1] === 'last' ? Y - 1 : Y; return R(y + '-01-01', m[1] === 'last' ? y + '-12-31' : td, m[1] + ' year', m[0]); }
    if ((m = /\b(?:in|during|for|of|from) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: (\d{4}))?\b/.exec(t)) || (m = /\b(january|february|march|april|june|july|august|september|october|november|december)(?: (\d{4}))?\b/.exec(t))) {
      const mi = MON.indexOf(m[1].slice(0, 3)); let y = m[2] ? +m[2] : Y; if (!m[2] && mi > M) y = Y - 1;
      const r = monthRange(y, mi); return R(r.from, r.to, MONTHS_FULL[mi].charAt(0).toUpperCase() + MONTHS_FULL[mi].slice(1) + ' ' + y, m[0]);
    }
    const one = parseDateQ(t);
    if (one) { const re = /\b(on )?(\d{4}-\d{2}-\d{2}|\d{1,2}(st|nd|rd|th)? [a-z]{3,9}( \d{4})?|[a-z]{3,9} \d{1,2}(st|nd|rd|th)?( \d{4})?|(last|next|this|coming)? ?(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/; return R(one, one, fmtD(one), re); }
    return null;
  }
  const SEARCH_FILLER = new Set(['find', 'search', 'look', 'lookup', 'show', 'list', 'me', 'my', 'all', 'activities', 'activity', 'tasks', 'task', 'work', 'items', 'entries', 'about', 'regarding', 'related', 'mentioning', 'named', 'called', 'with', 'on', 'for', 'in', 'the', 'a', 'an', 'any', 'did', 'i', 'do', 'what', 'have', 'done', 'up', 'that', 'which', 'were', 'was', 'calendar', 'from', 'of', 'to', 'please', 'everything', 'things', 'stuff', 'there']);
  function matchItem(c, qw) {
    if (!qw.length) return true;
    const hay = norm([c.activity, c.details, c.evidence, c.objective, c.period, c.category].filter(Boolean).join(' '));
    const tw = hay.trim().split(' ');
    return qw.every(w => tw.some(x => x === w || (w.length >= 4 && x.indexOf(w) === 0) || (w.length >= 5 && tokMatch(x, w) >= 1.2)));
  }
  function kbSearch(q) {
    const t = q.t;
    const did = /\b(what (did|have) i (do|done|work(ed)? on|finish(ed)?|complete(d)?|achieve(d)?)|what i (did|worked on|finished)|my (work|activity) (log|history|record)|show (me )?what i did)\b/.test(t);
    const srch = /^ (search|look for|look up|lookup)\b/.test(t)
      || /^ (find|show|list|search)( me)?( my| all)? (activities|activity|tasks|task|work|items|entries)\b/.test(t)
      || /\b(activities|activity|tasks|task|work) (about|regarding|related to|mentioning|named|called|with the word)\b/.test(t)
      || /\b(when did i|when was|when is) (the |my )?.+\b(done|scheduled|planned|due)?\b/.test(t) && /\bwhen (did i|was|is)\b/.test(t) && !/\bholiday|meeting\b/.test(t);
    if (!did && !srch) return null;
    return () => runSearch(t, did);
  }
  /* "my tasks for today", "what is my work tomorrow", "what's on Sunday" → that day's list */
  function kbDay(q) {
    const t = q.t;
    if (!/\b(tasks?|work|schedule|plan|planned|agenda|activities|activity|due|whats on|what is on|whats happening|to do|todo)\b/.test(t)) return null;
    if (/\b(add|move|shift|mark|start|finish|done|did|find|search|meeting|meetings|holiday|leave|assign|how (do|to|can))\b/.test(t)) return null;
    if (/\b(this|next|last) (week|month)\b/.test(t)) return null;
    const ds = parseDateQ(t);
    if (!ds) return null;
    return () => { S.fbSrc = 'intent:day'; return ds === today() ? showToday() : showDay(ds, ds === addDays(today(), 1) ? 'Tomorrow' : ds === addDays(today(), -1) ? 'Yesterday' : 'Schedule'); };
  }
  function runSearch(t, did) {
    S.fbSrc = 'search';
    if (!dataReady()) return;
    const per = periodOf(t);
    const rest = per ? per.rest : t;
    const qw = words(norm(rest)).filter(w => !SEARCH_FILLER.has(w) && !/^\d+$/.test(w) && w.length > 1);
    const who = whose() === 'your' ? 'your' : escH(whose());
    const topic = qw.join(' ');
    if (!per && !qw.length) return ans('<p>What should I look for? Try “find activities about <b>vendor</b>”, “what did I do <b>last week</b>” or “search <b>Eid</b> in <b>March</b>”.</p>', { pose: 'listen' });
    const open = ds => { if (has('openCalendarDay')) { const d = parseD(ds); if (typeof ui !== 'undefined') ui.calMonth = { year: d.getFullYear(), month: d.getMonth() }; go('calendar'); setTimeout(() => openCalendarDay(ds), 400); } };
    /* no time span: search the activities themselves */
    if (!per) {
      const hits = calList().filter(c => matchItem(c, qw));
      if (!hits.length) return ans(`<p>I found nothing about <b>${escH(topic)}</b> in ${who} calendar. 🔎</p><p class="m-muted">I search activity names, details and evidence. Try a shorter word.</p>`, { pose: 'concern' });
      const when = c => (c.frequency || 'once') === 'once' ? (c.date ? fmtD(c.date) : 'no date') : (FREQ_L[c.frequency] || c.frequency) + (c.date ? ' from ' + fmtD(c.date) : '');
      const items = hits.map(c => `${ST_ICON[c.status || 'not_started'] || ''} <b>${escH(c.activity)}</b> <span class="m-muted">· ${escH(when(c))}${c.hours ? ' · ' + escH(c.hours) + 'h' : ''}${c.evidence ? ' · 📎 evidence' : ''}</span>`);
      const first = hits.find(c => c.date);
      return ans(`<p>🔎 <b>${plural(hits.length, 'activity', 'activities')}</b> about “${escH(topic)}” in ${who} calendar:</p>` + listHtml(items, 8),
        { pose: 'point', chips: moreChip(items, 'Activities about “' + topic + '”').concat(first ? [{ label: '📅 Open ' + fmtD(first.date), run: () => open(first.date) }] : []) });
    }
    /* a time span: walk each day and collect what happened */
    const rows = []; let ds = per.from, guard = 0;
    while (ds <= per.to && guard++ < 400) {
      if (workingDay(ds) || !did) occ(ds).forEach(c => { if (matchItem(c, qw)) rows.push({ c, ds, s: st(c, ds) }); });
      ds = addDays(ds, 1);
    }
    const label = per.label + (topic ? ' about “' + topic + '”' : '');
    if (!rows.length) return ans(`<p>Nothing ${topic ? 'about “' + escH(topic) + '” ' : ''}was scheduled in ${who} calendar for <b>${escH(per.label)}</b>. 📭</p>`, { pose: 'concern' });
    const done = rows.filter(r => r.s === 'done');
    const line = r => `${ST_ICON[r.s] || ''} <b>${escH(dayName(r.ds).slice(0, 3))} ${escH(fmtD(r.ds))}</b> · ${escH(r.c.activity)}${r.c.hours ? ' <span class="m-muted">· ' + escH(r.c.hours) + 'h</span>' : ''}`;
    if (did) {
      const hrs = hoursOf(done.map(r => r.c));
      const head = done.length
        ? `<p>✅ ${who === 'your' ? 'You' : who.replace(/'s$/, '')} finished <b>${plural(done.length, 'activity', 'activities')}</b> ${escH(label)} — about <b>${Math.round(hrs * 10) / 10} hours</b> of logged work. ${rows.length > done.length ? `${rows.length - done.length} more ${rows.length - done.length === 1 ? 'was' : 'were'} scheduled but not marked done.` : 'Everything scheduled was done. 🎉'}</p>`
        : `<p>Nothing is marked <b>done</b> for ${escH(label)} yet. ${plural(rows.length, 'activity was', 'activities were')} scheduled.</p>`;
      const items = (done.length ? done : rows).map(line);
      return ans(head + listHtml(items, 10), { pose: done.length ? 'happy' : 'concern', chips: moreChip(items, 'Work ' + label).concat(rows.length > done.length ? [{ label: '⏰ What\'s overdue', run: showOverdue }] : []).concat([{ label: '📅 Open ' + fmtD(rows[0].ds), run: () => open(rows[0].ds) }]) });
    }
    const items = rows.map(line);
    const n = { done: done.length, open: rows.length - done.length };
    return ans(`<p>🔎 <b>${plural(rows.length, 'entry', 'entries')}</b> ${escH(label)} in ${who} calendar · ✅ ${n.done} done · ${n.open} not done:</p>` + listHtml(items, 10),
      { pose: 'point', chips: moreChip(items, label).concat([{ label: '📅 Open ' + fmtD(rows[0].ds), run: () => open(rows[0].ds) }]) });
  }

  /* =====================================================================
     6n. Team performance — for Strategic Planning, the CBDO and the admin:
         effectiveness, efficiency, daily progress, done work with and
         without evidence, and "Ask for evidence" (a revision request that
         lands in the person's bell). Everyone can ask "my performance".
         Scores follow the People Scorecard rules exactly (perfLive).
     ===================================================================== */
  const T_OK = () => typeof teamDataLoad === 'function' && typeof perfLive === 'function' && typeof teamData !== 'undefined';
  function teamOK() {
    const c = cloudObj();
    return signedIn() && !guest() && !!(c && c.me) && (c.me.function_key === 'sp' || c.me.function_key === 'cbdo' || c.me.role === 'admin');
  }
  const FN_WORDS = { sp: ['strategic', 'sp'], brand: ['brand', 'brands', 'portfolio', 'custodian', 'custodians'], creative: ['creative', 'design', 'designers'], motion: ['motion', 'video', 'cinematography'],
    digital: ['digital', 'social'], ooh: ['ooh', 'activation'], pr: ['pr', 'media'], crm: ['crm', 'ecommerce', 'cec'], bd: ['bd', 'partnership', 'partnerships', 'networking'] };
  function fnKeyIn(t) { for (const k of Object.keys(FN_WORDS)) { if (FN_WORDS[k].some(w => t.indexOf(' ' + w + ' ') !== -1)) return k; } return ''; }
  const fnLabel = k => (typeof FN_KEYS !== 'undefined' && FN_KEYS[k]) || k;
  const r1 = v => Math.round(v * 10) / 10;
  const pctS = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const bandOf = v => (typeof perfBand === 'function' ? perfBand(v).label : '');
  const hasEvd = c => !!String((c && c.evidence) || '').trim();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function teamReady(month) {
    if (!T_OK()) return 'Team data isn\'t available on this page.';
    for (let i = 0; i < 50 && teamData.loading; i++) await sleep(200);
    const fresh = teamData.key === teamDataKey(month) && Date.now() - teamData.at < 90000 && !teamData.error;
    if (!fresh) { await teamDataLoad(month, true); for (let i = 0; i < 50 && teamData.loading; i++) await sleep(200); }
    return teamData.error || '';
  }
  /* the span a question is about: a month for scores (this month by default) */
  function perfSpan(t) {
    const p = periodOf(t), td = today();
    if (p && p.from <= td) return { from: p.from, to: p.to, cutoff: p.to < td ? p.to : td, label: p.label, month: p.from.slice(0, 7) };
    const m = td.slice(0, 7), pp = typeof perfPeriod === 'function' ? perfPeriod(m) : { from: m + '-01', to: td, cutoff: td };
    return { from: pp.from, to: pp.to, cutoff: pp.cutoff, label: 'this month', month: m };
  }
  /* people in scope (Strategic Planning & management see everyone), the CBDO left out of rankings */
  function teamPeople(fnKey, enroll) {
    return (teamData.people || []).filter(e => e && String(e.enroll).indexOf('guest:') !== 0 && (!fnKey || e.function_key === fnKey) && (!enroll || e.enroll === enroll)
      && (enroll || !(typeof isCbdoEntry === 'function' && isCbdoEntry(e))));
  }
  function scoreRows(span, fnKey, enroll) {
    return teamPeople(fnKey, enroll).map(e => {
      const lv = typeof leaveSetOf === 'function' ? leaveSetOf(e.enroll, teamData.leave || []) : {};
      const live = perfLive(teamCalOf(e.enroll), teamData.stats[e.enroll], span, e.name, e.joined_on || '', lv);
      return { e, live, stats: teamData.stats[e.enroll] || {} };
    });
  }
  const evDone = L => L.done.filter(u => hasEvd(u.c)).length;
  function scoreLine(x, i) {
    const L = x.live, nm = `<b>${escH(short(x.e.name))}</b>`;
    if (!L.start) return `${nm} — <span class="m-muted">not signed up yet</span>`;
    if (!L.scored) return `${nm} — <span class="m-muted">not scored yet · ${L.units.length ? '0 of ' + L.units.length + ' done' : 'nothing due'}</span>${L.overdue.length ? ' · ⏰ ' + L.overdue.length : ''}`;
    return `${i != null ? (i + 1) + '. ' : ''}${nm} — <b>${L.composite}</b> ${escH(bandOf(L.composite))} <span class="m-muted">· eff ${L.eff} · effi ${L.effi} · ${L.done.length}/${L.units.length} done · 📎 ${pctS(evDone(L), L.done.length)}${L.overdue.length ? ' · ⏰ ' + L.overdue.length : ''}</span>`;
  }
  function deny() {
    return say(T('<p>Team performance is for <b>Strategic Planning</b> and the <b>CBDO</b>. 🔒</p><p>You can ask about your own: “my performance”, “my work without evidence”.</p>',
      '<p>টিমের পারফরম্যান্স শুধু <b>Strategic Planning</b> ও <b>CBDO</b> দেখতে পারেন। 🔒</p><p>নিজেরটা জানতে বলুন: “my performance”, “evidence ছাড়া আমার কাজ”।</p>'),
      { pose: 'concern', chips: [{ label: T('📊 My performance', '📊 আমার পারফরম্যান্স'), run: myPerformance }] });
  }

  /* ---------- the whole team, or one function ---------- */
  async function teamPerformance(t, mode) {
    if (!teamOK()) return deny();
    const span = perfSpan(t), fnKey = fnKeyIn(t);
    say(`📊 Working out ${fnKey ? escH(fnLabel(fnKey)) : 'the team'}'s scores for ${escH(span.label)}…`, { fast: true, pose: 'think', noFb: true, quiet: true });
    const err = await teamReady(span.month);
    if (err) return say('I couldn\'t load the team\'s data: ' + escH(err), { pose: 'concern' });
    const rows = scoreRows(span, fnKey), scored = rows.filter(x => x.live.scored);
    if (!rows.length) return ans('There\'s nobody in that group I can see.', { pose: 'concern' });
    const avg = f => scored.length ? r1(scored.reduce((a, x) => a + f(x), 0) / scored.length) : 0;
    const sum = f => rows.reduce((a, x) => a + f(x), 0);
    const units = sum(x => x.live.units.length), done = sum(x => x.live.done.length), timed = sum(x => x.live.timed), onT = sum(x => x.live.onTime), ev = sum(x => evDone(x.live)), od = sum(x => x.live.overdue.length);
    const comp = avg(x => x.live.composite);
    const low = mode === 'low', top = mode === 'top';
    let list = scored.slice().sort((a, b) => low ? a.live.composite - b.live.composite : b.live.composite - a.live.composite);
    if (low) list = list.filter(x => x.live.composite < 50).concat(list.filter(x => x.live.composite >= 50)).slice(0, Math.max(5, list.filter(x => x.live.composite < 50).length));
    const unscored = rows.filter(x => !x.live.scored && x.live.start);
    const items = list.map((x, i) => scoreLine(x, low ? null : i));
    if (!top && !low) unscored.forEach(x => items.push(scoreLine(x)));
    const head = `<p>📊 <b>${fnKey ? escH(fnLabel(fnKey)) : 'Marketing department'}</b> — ${escH(span.label)} (to ${escH(fmtD(span.cutoff))})</p>
      <p>${T('Average score', 'গড় স্কোর')} <b>${scored.length ? comp : '—'}</b>${scored.length ? ' ' + escH(bandOf(comp)) : ''} · effectiveness <b>${scored.length ? avg(x => x.live.eff) : '—'}</b>/50 · efficiency <b>${scored.length ? avg(x => x.live.effi) : '—'}</b>/50
      <span class="m-muted">(${scored.length} of ${rows.length} scored)</span></p>
      <p>${bn() ? `✅ ${units}টির মধ্যে ${done}টি শেষ (${pctS(done, units)}) · 🕒 ${pctS(onT, timed)} সময়মতো · 📎 ${pctS(ev, done)} evidence সহ · ⏰ ${od}টি বাকি` : `✅ ${done} of ${units} due done (${pctS(done, units)}) · 🕒 ${pctS(onT, timed)} on time · 📎 ${pctS(ev, done)} with evidence · ⏰ ${od} overdue`}</p>
      <p>${low ? T('🔻 <b>Needs attention</b> (lowest first):', '🔻 <b>নজর দরকার</b> (সবচেয়ে কম আগে):') : top ? T('🏆 <b>Top performers</b>:', '🏆 <b>সেরা পারফর্মার</b>:') : T('<b>Ranking</b>:', '<b>র‍্যাংকিং</b>:')}</p>`;
    const chips = [low ? { label: '🏆 Top performers', run: () => teamPerformance(t, 'top') } : { label: '🔻 Who needs attention', run: () => teamPerformance(t, 'low') },
      { label: '📈 Today\'s progress', run: () => teamProgress(fnKey ? ' ' + FN_WORDS[fnKey][0] + ' today ' : ' today ') },
      { label: '📎 Without evidence', run: () => evidenceList(t, false) }];
    if (has('goto')) chips.push({ label: '📊 People Scorecard', run: () => go('people') });
    if (!low && !top && unscored.length) chips.push({ label: '😶 ' + unscored.length + ' not scored', run: () => ans(`<p>No done work yet in ${escH(span.label)}:</p>` + listHtml(unscored.map(x => scoreLine(x)), 30), { pose: 'concern' }) });
    return ans(head + listHtml(items, top ? 5 : 10), { pose: low ? 'concern' : 'point', chips: moreChip(items, 'Scores — ' + span.label).concat(chips) });
  }

  /* ---------- one person ---------- */
  function dayCounts(cal, name, ds, lv) {
    const n = { done: 0, in_progress: 0, not_started: 0, ev: 0, items: [] };
    if (lv && lv[ds]) n.leave = true;
    (cal || []).forEach(c => {
      if (!c || !c.date || (typeof perfIsOwn === 'function' && !perfIsOwn(c, name)) || !calOccursOn(c, ds)) return;
      const f = c.frequency || 'once';
      if ((f === 'daily' || f === 'weekly') && typeof perfRoutineUsed === 'function' && !perfRoutineUsed(c)) return;   /* JD routines count once in use, as in the scorecard */
      const s = calStatusOn(c, ds) || 'not_started';
      const k = s === 'done' ? 'done' : s === 'in_progress' ? 'in_progress' : 'not_started';
      n[k]++; if (k === 'done' && hasEvd(c)) n.ev++;
      n.items.push({ c, s: k, ds });
    });
    return n;
  }
  async function personPerformance(x, t) {
    const e = x.r;
    if (!teamOK() && !(cloudObj().me && e.enroll === cloudObj().me.enroll)) return deny();
    const span = perfSpan(t || '');
    const err = await teamReady(span.month);
    if (err) return say('I couldn\'t load the data: ' + escH(err), { pose: 'concern' });
    const row = scoreRows(span, '', e.enroll)[0];
    if (!row) return ans(`I can't see ${escH(x.name)}'s work.`, { pose: 'concern' });
    const L = row.live, st = row.stats, first = short(e.name).split(' ').find(w => !/^(md\.?|mohammad|muhammad|mohammed|mohd\.?)$/i.test(w)) || short(e.name);
    const lv = typeof leaveSetOf === 'function' ? leaveSetOf(e.enroll, teamData.leave || []) : {};
    const d = dayCounts(teamCalOf(e.enroll), e.name, today(), lv);
    const asg = L.asg.length + L.asgOpen;
    const body = !L.start ? '<p>Not signed up yet, so nothing is counted.</p>' : !L.scored ? `<p>Not scored yet — no done work in ${escH(span.label)}. ${L.units.length ? L.units.length + ' item' + (L.units.length > 1 ? 's were' : ' was') + ' due.' : ''}</p>` :
      `<p>Score <b>${L.composite}</b> — <b>${escH(bandOf(L.composite))}</b> <span class="m-muted">(70% effectiveness + 30% efficiency)</span></p>
       <p>🎯 Effectiveness <b>${L.eff}</b>/50 · ⚙️ Efficiency <b>${L.effi}</b>/50</p>`;
    const facts = L.start ? `<ul><li>✅ Done <b>${L.done.length}</b> of ${L.units.length} due (${pctS(L.done.length, L.units.length)})${L.overdue.length ? ` · ⏰ <b>${L.overdue.length}</b> overdue` : ''}</li>
       <li>🕒 On time: ${L.onTime} of ${L.timed} (${pctS(L.onTime, L.timed)})</li>
       <li>📎 Evidence on ${evDone(L)} of ${L.done.length} done (${pctS(evDone(L), L.done.length)})</li>
       <li>✦ Innovative: ${pctS(L.innovH, L.doneH)} of ${r1(L.doneH)} done hours</li>
       ${asg ? `<li>📨 Assigned: ${asg} · ${L.asgDone.length} done${L.asgOpen ? ' · ' + L.asgOpen + ' not received' : ''}</li>` : ''}
       ${st.revisions ? `<li>↩ Revisions asked by sign-off: ${st.revisions}</li>` : ''}
       ${L.leaveDays ? `<li>🌴 Leave days: ${L.leaveDays}</li>` : ''}
       <li>📅 Today: ${d.leave ? '🌴 on leave · ' : ''}✅ ${d.done} done · 🔵 ${d.in_progress} in progress · ⚪ ${d.not_started} not started</li></ul>` : '';
    const chips = [{ label: '📅 ' + first + ' today', run: () => personDay(e, today()) }, { label: '📎 Without evidence', run: () => evidenceList(' ' + norm(e.name).trim() + ' ' + (t || ''), false, e.enroll) }];
    if (typeof perfLoad === 'function' && typeof perfPersonModal === 'function') chips.push({ label: '📊 Full scorecard', run: async () => { await perfLoad(true); perfPersonModal(e.enroll); } });
    if (has('cloudOpenCalendar') && teamOK()) chips.push({ label: '🗓 Open calendar', run: async () => { await cloudOpenCalendar(e.name); go('calendar'); } });
    return ans(`<p>👤 <b>${escH(short(e.name))}</b> <span class="m-muted">· ${escH(e.designation || '')} · ${escH(fnLabel(e.function_key))}</span></p><p class="m-muted">${escH(span.label)} (to ${escH(fmtD(span.cutoff))})</p>${body}${facts}`,
      { pose: L.scored && L.composite >= 65 ? 'happy' : L.scored ? 'talk' : 'concern', chips });
  }
  async function myPerformance() {
    const c = cloudObj();
    if (!signedIn() || !c.me) return say('Please sign in first — your score comes from the work you log in the MMS. 🔐', { pose: 'concern' });
    const x = people().find(p => p.r && p.r.enroll === c.me.enroll) || { name: short(c.me.name), r: c.me };
    return personPerformance(x, S.lastPerfT || '');
  }

  /* ---------- daily progress ---------- */
  function statusIcon(s) { return s === 'done' ? '✅' : s === 'in_progress' ? '🔵' : '⚪'; }
  function evButton(e, c, ds) {
    if (!window.EVID || !EVID.canAsk() || !cloudObj().me || e.enroll === cloudObj().me.enroll) return '';
    const open = EVID.openFor(e.enroll, c.id, ds);
    return open ? '<button type="button" disabled>Asked ✓</button>' : `<button type="button" class="warn" data-maya="${act(b => askEvidence([{ e, c, ds }], '', b))}">↩ Ask for evidence</button>`;
  }
  function personDay(e, ds) {
    if (!T_OK()) return;
    const lv = typeof leaveSetOf === 'function' ? leaveSetOf(e.enroll, teamData.leave || []) : {};
    const d = dayCounts(teamCalOf(e.enroll), e.name, ds, lv);
    if (!d.items.length) return ans(`${escH(short(e.name))} has nothing scheduled on ${escH(dayName(ds))}, ${escH(fmtD(ds))}${d.leave ? ' (on leave)' : ''}.`, { pose: 'talk' });
    const li = d.items.sort((a, b) => ['done', 'in_progress', 'not_started'].indexOf(a.s) - ['done', 'in_progress', 'not_started'].indexOf(b.s)).map(o =>
      `<li class="${o.s === 'done' ? 'done' : ''}"><span class="t-txt">${statusIcon(o.s)} ${escH(o.c.activity)}<small>${escH(ST_LBL(o.s))}${o.c.hours ? ' · ' + escH(o.c.hours) + 'h' : ''}${o.s === 'done' ? (hasEvd(o.c) ? ' · 📎 ' + escH(String(o.c.evidence).slice(0, 60)) : ' · ⚠️ no evidence') : ''}</small></span>${o.s === 'done' && !hasEvd(o.c) ? evButton(e, o.c, ds) : ''}</li>`).join('');
    return ans(`<p>📅 <b>${escH(short(e.name))}</b> — ${escH(dayName(ds))}, ${escH(fmtD(ds))}${d.leave ? ' · 🌴 on leave' : ''}</p><p>✅ ${d.done} done · 🔵 ${d.in_progress} in progress · ⚪ ${d.not_started} not started · 📎 ${d.ev} of ${d.done} done with evidence</p><ul class="maya-tasks">${li}</ul>`, { pose: 'talk' });
  }
  async function teamProgress(t, onlyEnroll) {
    if (!teamOK()) return deny();
    const p = periodOf(t), td = today();
    const from = p ? p.from : td, to = p ? (p.to > td ? td : p.to) : td, label = p ? p.label : 'today';
    const fnKey = fnKeyIn(t);
    const err = await teamReady(from.slice(0, 7));
    if (err) return say('I couldn\'t load the team\'s data: ' + escH(err), { pose: 'concern' });
    if (from === to && !workingDay(from)) return ans(`${escH(dayName(from))}, ${escH(fmtD(from))} is not a working day${holidayOn(from) ? ' (' + escH(holidayOn(from).name) + ')' : ''}. Try “progress yesterday”.`, { pose: 'talk' });
    const rows = teamPeople(fnKey, onlyEnroll).filter(e => e.joined_on).map(e => {
      const lv = typeof leaveSetOf === 'function' ? leaveSetOf(e.enroll, teamData.leave || []) : {};
      const tot = { done: 0, in_progress: 0, not_started: 0, ev: 0, leave: 0 };
      for (let ds = from, g = 0; ds <= to && g < 40; ds = addDays(ds, 1), g++) {
        if (ds < e.joined_on || !workingDay(ds)) continue;
        const d = dayCounts(teamCalOf(e.enroll), e.name, ds, lv);
        if (d.leave) tot.leave++;
        tot.done += d.done; tot.in_progress += d.in_progress; tot.not_started += d.not_started; tot.ev += d.ev;
      }
      tot.all = tot.done + tot.in_progress + tot.not_started;
      return { e, tot };
    });
    if (!rows.length) return ans('Nobody in that group has signed up yet.', { pose: 'concern' });
    const S2 = k => rows.reduce((a, x) => a + x.tot[k], 0);
    const all = S2('all'), dn = S2('done');
    rows.sort((a, b) => (a.tot.all ? a.tot.done / a.tot.all : 2) - (b.tot.all ? b.tot.done / b.tot.all : 2) || b.tot.not_started - a.tot.not_started);
    const items = rows.map(x => {
      const o = x.tot, nm = `<b>${escH(short(x.e.name))}</b>`;
      if (!o.all) return `${nm} — <span class="m-muted">${o.leave ? '🌴 on leave' : 'nothing scheduled'}</span>`;
      return `${nm} — ✅ ${o.done} · 🔵 ${o.in_progress} · ⚪ ${o.not_started} <span class="m-muted">(${pctS(o.done, o.all)})</span>${o.done ? ` · 📎 ${o.ev}/${o.done}` : ''}${o.done - o.ev > 0 ? ' ⚠️' : ''}${o.leave ? ' · 🌴' : ''}`;
    });
    const nothing = rows.filter(x => x.tot.all && !x.tot.done).length;
    const chips = [{ label: '📎 Done without evidence', run: () => evidenceList(t, false) }, { label: '📊 Scores this month', run: () => teamPerformance(fnKey ? ' ' + FN_WORDS[fnKey][0] + ' ' : ' ') }];
    if (label === 'today') chips.unshift({ label: '⏪ Yesterday', run: () => teamProgress((fnKey ? ' ' + FN_WORDS[fnKey][0] : '') + ' yesterday ') });
    return ans(`<p>📈 <b>${fnKey ? escH(fnLabel(fnKey)) : T('Team', 'টিমের')} ${T('progress', 'অগ্রগতি')}</b> — ${escH(label)}${from !== to ? ' (' + escH(fmtD(from)) + ' – ' + escH(fmtD(to)) + ')' : ''}</p>
      <p>✅ <b>${dn}</b> ${T('done', 'শেষ')} · 🔵 <b>${S2('in_progress')}</b> ${T('in progress', 'চলছে')} · ⚪ <b>${S2('not_started')}</b> ${T('not started', 'শুরু হয়নি')} <span class="m-muted">${T('of', 'মোট')} ${all} (${pctS(dn, all)} ${T('done', 'শেষ')})</span></p>
      <p>📎 With evidence: <b>${S2('ev')}</b> · ⚠️ without: <b>${dn - S2('ev')}</b>${nothing ? ` · 😶 ${nothing} ${nothing === 1 ? 'person has' : 'people have'} nothing done yet` : ''}</p>
      <p class="m-muted">Least done first. ✅ done · 🔵 in progress · ⚪ not started · 📎 done with evidence</p>` + listHtml(items, 12),
      { pose: 'point', chips: moreChip(items, 'Progress — ' + label).concat(chips) });
  }

  /* ---------- done work with / without evidence, and asking for it ---------- */
  async function evidenceList(t, withEv, onlyEnroll) {
    const meE = cloudObj().me && cloudObj().me.enroll;
    if (!teamOK() && onlyEnroll !== meE) return deny();
    const span = perfSpan(t), fnKey = onlyEnroll ? '' : fnKeyIn(t);
    const err = await teamReady(span.month);
    if (err) return say('I couldn\'t load the data: ' + escH(err), { pose: 'concern' });
    const groups = [];
    scoreRows(span, fnKey, onlyEnroll).forEach(x => {
      const by = {};
      x.live.done.forEach(u => {
        if (hasEvd(u.c) !== !!withEv) return;
        const ds = u.dsDone || u.ds, g = by[u.c.id] || (by[u.c.id] = { e: x.e, c: u.c, dates: [] });
        g.dates.push(ds);
      });
      Object.keys(by).forEach(k => { by[k].dates.sort(); by[k].ds = by[k].dates[by[k].dates.length - 1]; groups.push(by[k]); });
    });
    const who = onlyEnroll ? short((teamPeople('', onlyEnroll)[0] || {}).name || 'them') : fnKey ? fnLabel(fnKey) : 'the team';
    const inS = /^(today|yesterday)$/.test(span.label) ? span.label : 'in ' + span.label;
    if (!groups.length) return ans(withEv ? `No done work with evidence for ${escH(who)} ${escH(inS)}.` : `🎉 Every done activity of ${escH(who)} ${escH(inS)} has evidence.`, { pose: withEv ? 'concern' : 'happy' });
    groups.sort((a, b) => a.e.name.localeCompare(b.e.name) || b.ds.localeCompare(a.ds));
    const when = g => g.dates.length > 1 ? g.dates.length + '× · last ' + fmtD(g.ds) : fmtD(g.ds);
    if (withEv) {
      const items = groups.map(g => `<b>${escH(short(g.e.name))}</b> · ${escH(g.c.activity)} <span class="m-muted">(${escH(when(g))})</span><br>📎 ${linkOrText(g.c.evidence)}`);
      return ans(`<p>📎 <b>${groups.length}</b> done activit${groups.length === 1 ? 'y has' : 'ies have'} evidence — ${escH(who)}, ${escH(span.label)}:</p>` + listHtml(items, 10),
        { pose: 'point', chips: moreChip(items, 'With evidence — ' + span.label).concat([{ label: '⚠️ Without evidence', run: () => evidenceList(t, false, onlyEnroll) }]) });
    }
    const canAsk = window.EVID && EVID.canAsk();
    const shown = groups.slice(0, 15);
    const li = shown.map(g => `<li><span class="t-dot" style="background:#f59e0b"></span><span class="t-txt"><b>${escH(short(g.e.name))}</b> · ${escH(g.c.activity)}<small>done ${escH(when(g))}${g.c.hours ? ' · ' + escH(g.c.hours) + 'h' : ''}</small></span>${evButton(g.e, g.c, g.ds)}</li>`).join('');
    const ppl = new Set(groups.map(g => g.e.enroll)).size;
    const notAsked = groups.filter(g => !(window.EVID && EVID.openFor(g.e.enroll, g.c.id, g.ds)) && g.e.enroll !== cloudObj().me.enroll);
    const chips = [];
    if (canAsk && notAsked.length) {
      chips.push({ label: `↩ Ask all ${notAsked.length} for evidence`, run: () => askEvidence(notAsked, ''), cls: 'solid' });
      chips.push({ label: '✍️ Ask all, with a note', run: () => { S.flow = { name: 'evnote', data: {}, step: 'note', handle: text => { S.flow = null; askEvidence(notAsked, String(text).trim()); } }; say('What note should go with the request? (e.g. “Please attach the published post link.”) Type <i>cancel</i> to stop.', { pose: 'listen', hold: 0, noFb: true }); } });
    }
    chips.push({ label: '📎 With evidence', run: () => evidenceList(t, true, onlyEnroll) });
    if (window.EVID && EVID.canAsk()) chips.push({ label: '📨 Requests I sent', run: showSentRequests });
    return ans(`<p>${bn() ? `⚠️ <b>${groups.length}</b>টি শেষ কাজে <b>evidence নেই</b> — ${ppl} জন (${escH(who)}, ${escH(span.label)})।` : `⚠️ <b>${groups.length}</b> done activit${groups.length === 1 ? 'y has' : 'ies have'} <b>no evidence</b> — ${ppl} ${ppl === 1 ? 'person' : 'people'} (${escH(who)}, ${escH(span.label)}).`}</p>
      <ul class="maya-tasks">${li}</ul>${groups.length > shown.length ? `<p class="m-muted">…and ${groups.length - shown.length} more (included in “Ask all”).</p>` : ''}
      ${canAsk ? '<p class="m-muted">“Ask for evidence” sends a revision request to their 🔔 bell. It closes by itself when they add evidence.</p>' : ''}`,
    { pose: 'point', chips });
  }
  function linkOrText(v) {
    const s = String(v || '').trim();
    return /^https?:\/\/\S+$/i.test(s) ? `<a href="${escH(s)}" target="_blank" rel="noopener">${escH(s.length > 60 ? s.slice(0, 57) + '…' : s)}</a>` : escH(s.slice(0, 140));
  }
  async function askEvidence(list, note, btn) {
    if (!window.EVID) return say('Evidence requests aren\'t loaded on this page.', { pose: 'concern' });
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    const res = await EVID.ask(list.map(g => ({ enroll: g.e.enroll, calId: g.c.id, date: g.ds, activity: g.c.activity })), note);
    if (!res.ok) { if (btn) { btn.disabled = false; btn.textContent = '↩ Ask for evidence'; } return say('Couldn\'t send: ' + escH(res.error), { pose: 'concern' }); }
    if (btn) { btn.textContent = res.sent ? 'Asked ✓' : 'Already asked'; return; }
    const ppl = new Set(list.map(g => g.e.enroll)).size;
    return say(res.sent ? `📨 Asked for evidence on <b>${plural(res.sent, 'activity', 'activities')}</b>${ppl > 1 ? ' from ' + ppl + ' people' : ' from ' + escH(short(list[0].e.name))}. ${res.skipped ? res.skipped + ' already had an open request. ' : ''}They'll see it in the 🔔 bell, and I'll tell you when evidence comes in.`
      : 'Those all have an open request already. 👍', { pose: 'happy', chips: [{ label: '📨 Requests I sent', run: showSentRequests }] });
  }
  async function showSentRequests() {
    if (!window.EVID) return;
    await EVID.load(false);
    if (EVID.missing) return say('Evidence requests aren\'t switched on yet: the System Admin needs to run <code>supabase/evidence.sql</code> in Supabase.', { pose: 'concern' });
    const list = EVID.sent();
    if (!list.length) return ans('You haven\'t asked anyone for evidence yet. Try “activities without evidence this week”.', { pose: 'talk' });
    const open = list.filter(x => x.status === 'open'), done = list.filter(x => x.status === 'done');
    const items = open.map(x => `⏳ <b>${escH(short(nameOf(x.to_enroll)))}</b> · ${escH(x.activity)} <span class="m-muted">(asked ${escH(fmtD(String(x.created_at).slice(0, 10)))})</span>`)
      .concat(done.slice(0, 10).map(x => `✅ <b>${escH(short(nameOf(x.to_enroll)))}</b> · ${escH(x.activity)}<br>📎 ${linkOrText(x.evidence)}`));
    return ans(`<p>📨 Evidence requests you sent: <b>${open.length}</b> waiting · <b>${done.length}</b> answered</p>` + listHtml(items, 12),
      { pose: 'point', chips: moreChip(items, 'Evidence requests').concat([{ label: '🔔 Open in the bell', run: openEvidTab }]) });
  }
  function nameOf(en) { return typeof nameOfEnroll === 'function' ? nameOfEnroll(en) : en; }
  function openEvidTab() { if (!has('openOrdersModal')) return; openOrdersModal(); if (typeof orders !== 'undefined' && has('renderOrdersModal')) { orders.tab = 'evid'; renderOrdersModal(); } }
  async function showMyEvRequests() {
    if (!signedIn() || !window.EVID) return say('Sign in to see requests for evidence. 🔐', { pose: 'concern' });
    await EVID.load(false);
    const list = EVID.pending();
    if (!list.length) return ans(T('🎉 Nobody is waiting for evidence from you.', '🎉 কেউ আপনার কাছে evidence চেয়ে অপেক্ষা করছে না।'), { pose: 'happy' });
    const li = list.map(x => `<li><span class="t-dot" style="background:#f59e0b"></span><span class="t-txt">${escH(x.activity)}<small>from ${escH(short(nameOf(x.from_enroll)))}${x.occ_date ? ' · done ' + escH(fmtD(x.occ_date)) : ''}${x.note ? ' · “' + escH(x.note) + '”' : ''}</small></span><button type="button" class="ok" data-maya="${act(() => { if (has('openActivityFromNotice')) openActivityFromNotice(x.cal_id, x.occ_date || ''); })}">Add evidence</button></li>`).join('');
    return ans(`<p>📎 <b>${plural(list.length, 'request')}</b> to add evidence:</p><ul class="maya-tasks">${li}</ul><p class="m-muted">Add a link or a short note in the activity and save — the request closes by itself.</p>`, { pose: 'point' });
  }

  /* ---------- understanding the question ---------- */
  const PERF_RE = /\b(performance|performances|perform|performing|performer|performers|score|scores|scorecard|scoring|efficiency|effectiveness|efficient|effective|ranking|rankings)\b/;
  const PROG_RE = /\b(progress|daily activit(y|ies)|activity status|activities status|work status|daily update|daily status|status update|how many (done|completed)|who (has |have )?(done|finished|completed))\b/;
  const EVNO_RE = /\b(without|no|missing|lacking|lack of|zero) (evidence|proof)\b|\bevidence (missing|pending|not (given|added|attached|provided|submitted))\b|\bdid ?n[o']?t (add|attach|give) evidence\b/;
  const EVYES_RE = /\b(with|has|have|having) evidence\b|\bevidence (given|added|attached|submitted|list|links?)\b/;
  const EVREQ_RE = /\bevidence requests?\b|\brequests? (for|to add) evidence\b|\b(asked|ask) for evidence\b|\bwho (added|has added|gave) evidence\b/;
  const TEAM_RE = /\b(team|teams|department|dept|everyone|everybody|employees|staff|people|functions?|whole|each|members|individual|individually|person wise|personwise)\b/;
  const LOW_RE = /\b(low|lowest|weak|weakest|worst|poor|poorly|bottom|lagging|behind|struggling|underperform\w*|needs? attention)\b/;
  const TOP_RE = /\b(top|best|highest|strongest|star|stars)\b/;
  function kbTeam(q) {
    const t = q.t;
    if (EVSTAT_RE.test(t) && !/\brequests?\b/.test(t) && signedIn()) {
      const meE = cloudObj().me && cloudObj().me.enroll;
      const mine = /\b(my|mine|me|i)\b/.test(t) || !teamOK();
      const ppl = mine ? [] : findPeople(q.toks).filter(x => x.r && x.r.enroll && x.r.enroll !== meE);
      return () => evidenceStats(t, mine ? meE : ppl.length === 1 ? ppl[0].r.enroll : '');
    }
    const doingQ = /\bhow (is|are|has|have) .+ (doing|been doing|getting on|performing|working)\b/.test(t);
    const attnQ = /\b(needs? attention|underperform\w*|lagging|struggling|falling behind|top performers?|best performers?|low performers?)\b/.test(t);
    const evReq = EVREQ_RE.test(t), evNo = EVNO_RE.test(t), evYes = !evNo && EVYES_RE.test(t), perfQ = PERF_RE.test(t) || doingQ || attnQ, progQ = PROG_RE.test(t);
    if (!evReq && !evNo && !evYes && !perfQ && !progQ) return null;
    if (/\b(where|open|go to|take me|navigate)\b/.test(t) && !/\b(who|how)\b/.test(t)) return null;   /* "where is the scorecard" → the page */
    if (/\b(what is|what are|whats|define|meaning|explain|how (is|are) .* (calculated|scored|measured)|how does)\b/.test(t) && !TEAM_RE.test(t)) return null;
    const meQ = /\b(my|mine|me|i)\b/.test(t);
    const c = cloudObj(), meE = c && c.me && c.me.enroll;
    const ppl = findPeople(q.toks).filter(x => x.r && x.r.enroll && x.r.enroll !== meE);
    const person = ppl.length === 1 ? ppl[0] : null;
    const strong = TEAM_RE.test(t);
    const fnKey = meQ && !strong ? '' : fnKeyIn(t);
    let teamQ = !!(person || fnKey || strong || LOW_RE.test(t) || TOP_RE.test(t) || (/\bwho\b/.test(t) && !meQ));
    S.lastPerfT = t;
    if (evReq) return () => { S.fbQ = null; return teamOK() && !/\b(for me|to me|my evidence requests|asked me)\b/.test(t) ? showSentRequests() : showMyEvRequests(); };
    /* Strategic Planning / CBDO asking about evidence or progress without "my" mean the team */
    if (!meQ && !teamQ && teamOK() && (evNo || evYes || progQ)) teamQ = true;
    if (!meQ && !teamQ && signedIn() && (evNo || evYes)) return () => evidenceList(t, evYes, meE);
    if (meQ && !teamQ) {
      if (perfQ) return () => { S.fbSrc = 'intent:myperf'; return myPerformance(); };
      if (evNo && signedIn()) return () => evidenceList(t, false, meE);
      if (evYes && signedIn()) return () => evidenceList(t, true, meE);
      return null;   /* "my progress", "my day" — the existing answers */
    }
    if (!teamQ) return null;
    if (!teamOK()) return (perfQ || progQ || evNo || evYes) ? () => { S.fbQ = null; return deny(); } : null;
    S.fbSrc = 'intent:team';
    if (ppl.length > 1 && !fnKey && (perfQ || progQ)) return () => say('Which person do you mean?', { pose: 'think', chips: ppl.slice(0, 6).map(x => ({ label: '👤 ' + x.name, run: () => personPerformance(x, t) })) });
    if (person) {
      if (evNo || evYes) return () => evidenceList(t, evYes, person.r.enroll);
      if (progQ && !perfQ) { const ds = parseDateQ(t) || today(); return async () => { const err = await teamReady(ds.slice(0, 7)); if (err) return say(escH(err)); return personDay(person.r, ds); }; }
      return () => personPerformance(person, t);
    }
    if (evNo || evYes) return () => evidenceList(t, evYes);
    if (progQ && !perfQ) return () => teamProgress(t);
    if (perfQ) return () => teamPerformance(t, LOW_RE.test(t) ? 'low' : TOP_RE.test(t) ? 'top' : '');
    return null;
  }

  /* =====================================================================
     6o. Web lookup — general questions nothing in the MMS answers
         ("what is inflation") are looked up on Wikipedia (free, no key).
         Questions about people, brands, SKUs or your own work never
         leave the page.
     ===================================================================== */
  const WEB_Q = /^(?:what|who|when|where) (?:is|are|was|were) (?:a |an |the )?(.+)$|^(?:define|explain|tell me about|meaning of) (?:a |an |the )?(.+)$/;
  const WEB_PRIVATE = /\b(my|mine|me|our|we|us|i|mms|calendar|activit(y|ies)|tasks?|reports?|leave|meetings?|evidence|sbus?|kpis?|supervisor|team|function|brand|custodian|campaign|romi|mlr|overdue|deadline|holiday|sign ?off|login|password|admin|maya|online|offline|work|working|office|staff|employees?|people|innovative|repetitive|score|scorecard|performance|approvals?|approver|notifications?|bell|guest)\b/;
  /* Bangla word order: "inflation ki", "মুদ্রাস্ফীতি কাকে বলে", "X somporke bolo" */
  /* "tell me about X" is left out: in Bangla it is mostly asked about people */
  const WEB_BN = /^(.+?)\s+(?:ki|kii|ki jinish|kake bole|mane ki|কী|কি|কাকে বলে|মানে কী|মানে কি)\s*[?？]?$/;
  /* everyday Banglish / Bangla words: "eta ki", "tomar nam ki", "আমার কাজ কী" are not encyclopedia topics */
  const WEB_BN_STOP = /^(eta|eita|oita|ota|sheta|seta|eto|ei|oi|tomar|tomader|tumi|apni|apnar|apnader|amar|amader|ami|nam|naam|aj|ajke|aaj|kal|kalke|ekhon|keno|kemon|kothay|ke|kar|kon|ar|hobe|ache|nai|na|kaj|kaaj|chuti|amr|tmr|এটা|ওটা|এই|ওই|সেটা|আমার|আমাদের|আপনার|তোমার|তুমি|আপনি|নাম|আজ|আজকে|কাল|এখন|কেন|কেমন|কোথায়|কাজ|ছুটি|রিপোর্ট|মিটিং|ক্যালেন্ডার|টিম|ব্র্যান্ড)$/;
  function webTopic(t, orig) {
    const o = nfc(String(orig || '')).toLowerCase().replace(/[?।!]+$/, '').trim();
    const b = WEB_BN.exec(o);
    if (b && b[1].split(/\s+/).length <= 5) {
      const words = b[1].trim().split(/\s+/);
      if (words.some(w => WEB_BN_STOP.test(w)) || b[1].replace(/\s/g, '').length < 3) return '';
      LANG.msg = true; return b[1].trim();
    }
    const m = WEB_Q.exec(t.trim().replace(/\s+(mean|means|stand for|stands for)$/, ''));
    const topic = m ? (m[1] || m[2] || '').trim() : '';
    return topic && topic.split(' ').length <= 6 ? topic : '';
  }
  function webPrivate(t, toks, topic) {
    if (WEB_PRIVATE.test(t)) return true;
    if (findPeople(toks).length || sectionFor(t)) return true;
    const sbus = (window.MLR && MLR.sbus) || [];
    const nt = norm(topic);
    return sbus.some(x => x && ((x.sbu && nt.indexOf(' ' + norm(x.sbu).trim() + ' ') !== -1) || (x.label && nt.indexOf(' ' + norm(x.label).trim() + ' ') !== -1)));
  }
  async function getJSON(url, ms, until) {
    if (until) { ms = Math.min(ms || 6000, until - Date.now()); if (ms <= 0) return null; }
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer;
    const late = new Promise(res => { timer = setTimeout(() => { if (ctl) ctl.abort(); res(null); }, ms || 6000); });
    const get = (async () => { const r = await fetch(url, ctl ? { signal: ctl.signal } : {}); return r.ok ? await r.json() : null; })().catch(() => null);
    try { return await Promise.race([get, late]); } finally { clearTimeout(timer); }
  }
  async function wikiSummary(host, title, until) {
    const j = await getJSON(`https://${host}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, 6000, until);
    if (!j || !j.extract || j.type === 'disambiguation') return null;
    return { title: j.title, extract: j.extract, url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || `https://${host}/wiki/${encodeURIComponent(title)}` };
  }
  /* English Wikipedia search; in Bangla mode the same article's Bangla page when there is one */
  /* the whole lookup gets 9 seconds, however many requests it takes */
  async function webLookup(query, lang) {
    const until = Date.now() + 9000;
    if (hasBn(query)) {
      const sb = await getJSON('https://bn.wikipedia.org/w/api.php?action=query&list=search&srlimit=2&format=json&origin=*&srsearch=' + encodeURIComponent(query), 6000, until);
      for (const h of (sb && sb.query && sb.query.search) || []) { const b = await wikiSummary('bn.wikipedia.org', h.title, until); if (b) return b; }
      return null;
    }
    const s = await getJSON('https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=2&format=json&origin=*&srsearch=' + encodeURIComponent(query), 6000, until);
    const hits = (s && s.query && s.query.search) || [];
    for (const h of hits) {
      if (lang === 'bn') {
        const l = await getJSON('https://en.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=bn&format=json&origin=*&titles=' + encodeURIComponent(h.title), 6000, until);
        const pg = l && l.query && l.query.pages && Object.values(l.query.pages)[0];
        const bnTitle = pg && pg.langlinks && pg.langlinks[0] && pg.langlinks[0]['*'];
        if (bnTitle) { const b = await wikiSummary('bn.wikipedia.org', bnTitle, until); if (b) return b; }
      }
      const e = await wikiSummary('en.wikipedia.org', h.title, until);
      if (e) return e;
    }
    return null;
  }
  function kbWeb(q, places) {
    const topic = webTopic(q.t, S.lastText);
    if (!topic || webPrivate(q.t, q.toks, topic)) return null;
    return async () => {
      S.fbSrc = 'web';
      const seq = S.seq;
      say(T('🔎 Looking that up on the web…', '🔎 ওয়েবে খুঁজছি…'), { fast: true, pose: 'think', noFb: true, quiet: true });
      const res = await webLookup(topic, bn() ? 'bn' : 'en');
      if (S.seq !== seq) return;   /* they asked something else meanwhile */
      if (!res) return fallback(places || []);
      const ex = res.extract.length > 600 ? res.extract.slice(0, 597).replace(/\s+\S*$/, '') + '…' : res.extract;
      return ans(`<p>🌐 <b>${escH(res.title)}</b> <span class="m-muted">— ${T('from the web (Wikipedia)', 'ওয়েব থেকে (উইকিপিডিয়া)')}</span></p><p>${escH(ex)}</p>
        <p class="m-muted">${T('Not from the MMS — check the source before you rely on it.', 'এটা MMS-এর তথ্য নয় — ব্যবহারের আগে উৎস দেখে নিন।')} <a href="${escH(res.url)}" target="_blank" rel="noopener noreferrer">${T('Source', 'উৎস')}</a></p>`,
      { pose: 'talk', chips: [
        { label: T('🔗 Read more', '🔗 আরও পড়ুন'), run: () => window.open(res.url, '_blank', 'noopener') },
        { label: T('🔎 Search Google', '🔎 Google-এ খুঁজুন'), run: () => window.open('https://www.google.com/search?q=' + encodeURIComponent(topic), '_blank', 'noopener') }] });
    };
  }

  /* =====================================================================
     6p. Monthly Leadership Reports — analytical questions ("highest ROMI
         brand in November", "who hasn't submitted", "total marketing led
         revenue this quarter"). Figures come from the same database
         functions the Monthly Reports page uses, so each person sees only
         what that page would show them.
     ===================================================================== */
  const REP_TOPIC = /\b(romi|mlr|leadership reports?|monthly reports?|marketing led revenue|mlr revenue|marketing spend|spend|revenue|submitted|not submitted|submit|late reports?|pending reports?|approved reports?|reports? (pending|approved|late|in revision|rejected|missing))\b/;
  const REP_CUE = /\b(highest|lowest|top|best|worst|most|least|total|sum|average|avg|how much|how many|which|who|compare|trend|list|show|rank|ranking|pending|approved|revision|late|missing|not submitted|haven ?t|hasn ?t|of)\b/;
  const MLABEL = ym => { const [y, m] = ym.split('-'); return MONTHS_FULL[+m - 1].charAt(0).toUpperCase() + MONTHS_FULL[+m - 1].slice(1) + ' ' + y; };
  const ym = d => d.slice(0, 7);
  /* the months a question is about: 'YYYY-MM-01' each, oldest first, at most 12; default = last month (reports are sent early in the next month) */
  function reportMonths(t) {
    const d = parseD(today()), Y = d.getFullYear(), M = d.getMonth();
    const first = (y, m) => { const x = new Date(y, m, 1); return iso(x); };
    let m;
    if ((m = /\b(this|current|last|previous) quarter\b/.exec(t))) {
      let q = Math.floor(M / 3), y = Y; if (m[1] === 'last' || m[1] === 'previous') { q--; if (q < 0) { q = 3; y--; } }
      return [0, 1, 2].map(i => first(y, q * 3 + i));
    }
    if ((m = /\bq([1-4])(?: (\d{4}))?\b/.exec(t))) { const y = m[2] ? +m[2] : Y, q = +m[1] - 1; return [0, 1, 2].map(i => first(y, q * 3 + i)); }
    const p = periodOf(t);
    if (p && !/^(today|yesterday|this week|last week)$/.test(p.label)) {
      const out = []; let y = +p.from.slice(0, 4), mo = +p.from.slice(5, 7) - 1;
      for (let i = 0; i < 400 && first(y, mo) <= p.to; i++) { out.push(first(y, mo)); mo++; if (mo > 11) { mo = 0; y++; } }
      return out.slice(-12);
    }
    return [first(M ? Y : Y - 1, M ? M - 1 : 11)];
  }
  /* a month's report is owed once it opens on the 27th of that month (due the 28th); reporting began with November 2026 */
  const MLR_START = '2026-11-01';
  const mlrOpenMonth = () => { const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7) - (+t.slice(8, 10) >= 27 ? 0 : 1); const d = new Date(y, m - 1, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01'; };
  const owedMonths = months => months.filter(mo => mo >= MLR_START && mo <= mlrOpenMonth());
  async function loadReports(months) {
    const res = { status: [], calc: [], err: '' };
    for (const mo of months) {
      const [a, b, l] = await Promise.all([cloud.sb.rpc('mlr_status', { p_month: mo }), cloud.sb.rpc('mlr_offline_calc', { p_month: mo }), cloud.sb.rpc('mlr_sku_links', { p_month: mo })]);
      if (a.error || b.error) { res.err = (a.error || b.error).message || 'error'; break; }
      const links = (l && !l.error && l.data) || [];
      if (links.length && window.MLR && !(MLR.sbus || []).length) { try { await MLR.loadBase(); } catch (e) { /* the codes are shown */ } }
      const label = s => { const u = ((window.MLR && MLR.sbus) || []).find(x => x.sbu === s); return u ? u.label : s; };
      /* a SKU's rows count in its brand: the brand's total is the sum of its SKUs, and empty when a part is hidden */
      const brandIn = s => (links.find(x => x.sku === s) || {}).brand || '', total = {};
      (a.data || []).forEach(x => { const t = brandIn(x.sbu) || x.sbu; (total[t] = total[t] || {})[x.sbu] = x.sbu_total; });
      const sum = t => { const v = Object.values(total[t]); return v.some(n => n == null) ? null : v.reduce((p, n) => p + +n, 0); };
      const unit = x => { const t = brandIn(x.sbu); return t ? { label: label(t), sku: label(x.sbu) + ' (' + label(t) + ')' } : {}; };
      (a.data || []).forEach(x => { const t = brandIn(x.sbu) || x.sbu; res.status.push(Object.assign({ month: mo }, x, unit(x), links.some(k => k.brand === t) ? { sbu_total: sum(t) } : {})); });
      (b.data || []).filter(x => !links.some(k => k.brand === x.sbu) || x.report_id || +x.cost_month).forEach(x => { const u = unit(x); res.calc.push(Object.assign({ month: mo }, x, u.sku ? { label: u.sku, sku: u.sku, brand: u.label } : {})); });
    }
    return res;
  }
  const num = v => (v == null || v === '' ? 0 : +v);
  function money(n) {
    const v = Math.round(num(n));
    return v.toLocaleString('en-IN') + ' BDT' + (Math.abs(v) >= 1e7 ? ' (' + (v / 1e7).toFixed(2) + T(' crore', ' কোটি') + ')' : '');
  }
  const GATE = g => ({ offline: T('Brand', 'ব্র্যান্ড'), pr: 'PR' }[g] || g);
  const STL = s => ({ approved: T('approved', 'অনুমোদিত'), pending: T('pending', 'অপেক্ষমাণ'), revision: T('in revision', 'সংশোধনে'), rejected: T('rejected', 'বাতিল'), missing: T('not submitted', 'জমা হয়নি') }[s] || s);
  /* "why did ROMI drop", "compare Alpha with Beta": the figure answer with What this means first */
  const WHY_RE = /\b(why|drop(ped|s)?|fell|fall(en|ing)?|rose|rise|risen|rising|increase\w*|decrease\w*|went (up|down)|gone (up|down)|change\w*|compare\w*|comparison|vs|versus)\b/;
  /* "are we on track", "will we hit target": revenue against the Monthly Reports targets */
  const TRACK_RE = /\b(on track|on target|hit (the |our |my )?targets?|meet (the |our |my )?targets?|reach (the |our )?targets?|against targets?|target achievement|forecast)\b/;
  function kbReports(q) {
    const t = q.t;
    if (/\b(open|go to|take me|navigate|where is|where are|how do i|how to|how can|how should)\b/.test(t)) return null;
    if (/\b(my (problem )?reports?|problem reports?|report a problem|bug)\b/.test(t)) return null;
    /* how-it-works questions belong to the FAQ and glossary */
    if (/\b(deadline|due|when|formula|calculat\w*|meaning|mean|means|define|definition|explain|rule|rules)\b|^ ?what (is|are) (a |an |the )?(romi|mlr|marketing led revenue)\b/.test(t)) return null;
    /* activities, evidence, leave, meetings: other answers */
    if (/\b(activit(y|ies)|tasks?|evidence|leave|meetings?|calendar|problem|kpis?)\b/.test(t)) return null;
    const strong = /\b(romi|mlr|leadership reports?|monthly reports?|marketing led revenue)\b/.test(t);
    const stat = /\b(not submitted|haven ?t submitted|hasn ?t submitted|not yet submitted|submitted|pending|approved|late|missing|in revision|rejected)\b/.test(t);
    const rank = /\b(highest|lowest|top|best|worst|most|least|total|sum|average|avg|how much|how many|compare|trend|rank|ranking|by (?:sbu|brand|sku))\b/.test(t);
    const when = /\b(quarter|q[1-4]|month|year)\b/.test(t) || !!periodOf(t);
    const sbu = /\bsbus?\b/.test(t) || (/\b(brands?|skus?)\b/.test(t) && !/\bgateways?\b/.test(t) && /\b(report\w*|submit\w*|revenue|spend|romi|mlr)\b/.test(t)), rep = /\breports?\b/.test(t), fig = /\b(revenue|spend)\b/.test(t);
    /* "on track" / "forecast" about revenue only: a revenue word, a target, or "we/our" with no other subject */
    const revCtx = /\b(targets?|revenue|sales|mlr|romi|marketing led)\b/.test(t)
      || (/\b(we|our|us)\b/.test(t) && !/\b(today|todays|work|plan|team|week|day|days|project|campaign|weather)\b/.test(t));
    if (TRACK_RE.test(t) && revCtx) return () => trackAnswer(t);
    /* "can I change the spend", "why is my revenue not showing": help questions, not figures */
    const support = /\b(can i|can we|could i|should i|should we|ideas?|tips?|ways? to|not showing|isn ?t showing|not (shown|visible|updating)|doesn ?t show|wrong|error)\b/.test(t);
    const cmpQ = /\b(compare\w*|comparison|vs|versus)\b/.test(t) && !/\b(performance|score|efficien\w*|effective\w*|team|people|staff|person|employee|file|sheet|document)\b/.test(t);
    const ok = (((strong || fig) && WHY_RE.test(t) || cmpQ) && !support)
      || (strong && (stat || rank || when || sbu || /\b(of|for)\b/.test(t)))
      || ((sbu || rep) && stat && !/\b(my|i)\b/.test(t))
      || (fig && (sbu || rank) && /\b(marketing|sbus?|brands?|skus?|total)\b/.test(t));
    return ok ? () => reportAnswer(t) : null;
  }
  async function reportAnswer(t) {
    if (!signedIn() || guest()) return say(T('Please sign in — Monthly Leadership Reports come from the database. 🔐', 'সাইন ইন করুন — মাসিক লিডারশিপ রিপোর্ট ডাটাবেস থেকে আসে। 🔐'), { pose: 'concern' });
    const asked = reportMonths(t), whyQ = WHY_RE.test(t);
    let months = owedMonths(asked);
    const spanOf = ms => ms.length === 1 ? MLABEL(ym(ms[0])) : MLABEL(ym(ms[0])) + ' – ' + MLABEL(ym(ms[ms.length - 1]));
    if (!months.length) return ans(T(`No Monthly Leadership Reports are due for ${escH(spanOf(asked))} yet — each month's report opens on the 27th of that month and is due by the 28th, and reporting started with November 2026.`,
      `${escH(spanOf(asked))}-এর মাসিক রিপোর্ট এখনো জমার সময় হয়নি — প্রতি মাসের রিপোর্ট সেই মাসের ২৭ তারিখে খোলে, জমার শেষ তারিখ ২৮, আর রিপোর্টিং শুরু হয়েছে নভেম্বর ২০২৬ থেকে।`),
      { pose: 'talk', chips: [{ label: T('📊 Open Monthly Reports', '📊 মাসিক রিপোর্ট খুলুন'), run: () => go('mlr') }] });
    let span = spanOf(months);
    say(T(`📊 Reading the Monthly Leadership Reports for ${escH(span)}…`, `📊 ${escH(span)}-এর মাসিক রিপোর্ট দেখছি…`), { fast: true, pose: 'think', noFb: true, quiet: true });
    let R;
    try { R = await loadReports(months); } catch (e) { R = { status: [], calc: [], err: e.message || String(e) }; }
    if (R.err) return say(T('I couldn\'t read the reports: ', 'রিপোর্ট পড়তে পারিনি: ') + escH(R.err), { pose: 'concern' });
    const skuNames = new Set(R.status.concat(R.calc).map(x => x.sku).filter(Boolean));
    /* one brand or SKU named and no period asked → its last six months, as a trend */
    const named = R.status.concat(R.calc).reduce((l, x) => l.concat(x.label || x.sbu, x.sku || []), []).filter((v, i, a) => v && a.indexOf(v) === i)
      .filter(l => { const n = norm(skuNames.has(l) ? l.replace(/ \([^()]*\)$/, '') : l).trim(); return n && (t.indexOf(' ' + n + ' ') !== -1 || n.split(' ').some(w => w.length >= 4 && t.indexOf(' ' + w + ' ') !== -1)); });
    if (named.length === 1 && !periodOf(t) && !/\bquarter\b|\bq[1-4]\b/.test(t)) {
      const last = months[months.length - 1], six = [];
      for (let i = 5; i >= 0; i--) { const d = parseD(last); const mo = iso(new Date(d.getFullYear(), d.getMonth() - i, 1)); if (owedMonths([mo]).length) six.push(mo); }
      try { const R6 = six.length > months.length ? await loadReports(six) : null; if (R6 && !R6.err) { R = R6; months = six; span = spanOf(six); } } catch (e) { /* keep last month */ }
    }
    const chips = [{ label: T('📊 Open Monthly Reports', '📊 মাসিক রিপোর্ট খুলুন'), run: () => go('mlr') }];
    if (!R.status.length && !R.calc.length) return ans(T(`I can't see any Monthly Leadership Reports for ${escH(span)}. Either none were sent, or your role doesn't show their figures.`, `${escH(span)}-এর কোনো মাসিক রিপোর্ট আমি দেখতে পাচ্ছি না — হয় জমা হয়নি, নয়তো আপনার রোলে এগুলো দেখা যায় না।`), { pose: 'concern', chips });
    const one = named.length === 1 ? named[0] : '';
    const isOne = x => !one || (x.label || x.sbu) === one || x.sku === one || x.brand === one;
    /* figures the RPC hides from this person come back empty: never show them as 0 */
    const hiddenFigs = () => ans(T(`I can see which Monthly Leadership Reports were sent for ${escH(span)}, but your role doesn't show their figures.`, `${escH(span)}-এর কোন রিপোর্ট জমা হয়েছে তা দেখতে পাচ্ছি, কিন্তু আপনার রোলে এগুলোর অঙ্ক দেখা যায় না।`), { pose: 'concern', chips });
    const anyFig = R.status.some(x => x.revenue != null || x.spend != null) || R.calc.some(x => x.romi != null);
    const head = `<p>📊 <b>${T('Monthly Leadership Reports', 'মাসিক লিডারশিপ রিপোর্ট')}</b> — ${escH(span)}${one ? ' · ' + escH(one) : ''}</p>`;
    const want = s => new RegExp('\\b(' + s + ')\\b').test(t);
    /* submission status */
    let stKey = want('not submitted|missing|haven ?t submitted|hasn ?t submitted|not sent|not yet submitted|who has not|who hasn ?t') ? 'missing'
      : want('pending|waiting') ? 'pending' : want('revision|revise') ? 'revision' : want('rejected') ? 'rejected' : want('late') ? 'late' : want('approved') ? 'approved' : '';
    if (!stKey && want('submitted|submit')) stKey = 'submitted';
    if (stKey) {
      const rows = R.status.filter(isOne).filter(x => stKey === 'late' ? x.late : stKey === 'submitted' ? x.status !== 'missing' : x.status === stKey);
      const title = { missing: T('not submitted', 'জমা হয়নি'), pending: T('waiting for approval', 'অনুমোদনের অপেক্ষায়'), revision: T('sent back for revision', 'সংশোধনে ফেরত'), rejected: T('rejected', 'বাতিল'), late: T('sent late', 'দেরিতে জমা'), approved: T('approved', 'অনুমোদিত'), submitted: T('submitted', 'জমা হয়েছে') }[stKey];
      const items = rows.map(x => `<b>${escH(x.sku || x.label || x.sbu)}</b> — ${escH(GATE(x.gate))}${months.length > 1 ? ' · ' + escH(MLABEL(ym(x.month))) : ''}${x.submitter ? ' · ' + escH(short(x.submitter)) : ''}${x.late && stKey !== 'late' ? ' · ⏰' : ''}${stKey === 'submitted' || stKey === 'late' ? ' · ' + escH(STL(x.status)) : ''}`);
      const counts = ['approved', 'pending', 'revision', 'rejected', 'missing'].map(k => [k, R.status.filter(isOne).filter(x => x.status === k).length]).filter(c => c[1]).map(c => `${escH(STL(c[0]))} ${c[1]}`).join(' · ');
      return ans(head + `<p>${rows.length ? `<b>${rows.length}</b> ${title}:` : T(`None ${title}. 🎉`, `${title} — কোনোটি নেই। 🎉`)}</p>` + (rows.length ? listHtml(items, 12) : '') + `<p class="m-muted">${T('All reports', 'সব রিপোর্ট')}: ${counts}</p>`,
        { pose: stKey === 'missing' || stKey === 'late' ? 'concern' : 'point', chips: moreChip(items, title).concat(chips) });
    }
    /* ROMI (Brand calculation) */
    if (want('romi|return on marketing')) {
      const rows = R.calc.filter(isOne).filter(x => x.romi != null && x.status !== 'rejected');
      if (!rows.length && !anyFig) return hiddenFigs();
      if (!rows.length) return ans(head + T('<p>No ROMI worked out for this period yet (ROMI comes from approved or pending Brand reports).</p>', '<p>এই সময়ের জন্য এখনো কোনো ROMI হিসাব নেই (ব্র্যান্ড রিপোর্ট থেকে ROMI হয়)।</p>'), { pose: 'concern', chips });
      const low = want('lowest|worst|least|bottom|poor');
      const list = one ? rows.slice().sort((a, b) => a.month.localeCompare(b.month)) : rows.slice().sort((a, b) => low ? num(a.romi) - num(b.romi) : num(b.romi) - num(a.romi));
      const items = list.map(x => `<b>${escH(x.label || x.sbu)}</b>${months.length > 1 ? ' · ' + escH(MLABEL(ym(x.month))) : ''} — ROMI <b>${Math.round(num(x.romi))}%</b> · ${escH(x.verdict || '')} <span class="m-muted">(${T('revenue', 'রাজস্ব')} ${money(x.revenue)}, ${T('cost', 'খরচ')} ${money(x.cost_month)}${x.status !== 'approved' ? ' · ' + escH(STL(x.status)) : ''})</span>`);
      const lead = one ? T(`ROMI month by month:`, 'মাস অনুযায়ী ROMI:') : low ? T('Lowest ROMI first:', 'সবচেয়ে কম ROMI আগে:') : T('Highest ROMI first:', 'সবচেয়ে বেশি ROMI আগে:');
      const ins = await insightFor(R, months, { field: 'romi', one, names: named });
      return ans(head + (whyQ ? ins : '') + `<p>${lead}</p>` + listHtml(items, 10) + `<p class="m-muted">${T('ROMI = (gross profit − marketing cost) ÷ cost, from the Brand reports.', 'ROMI = (মোট লাভ − মার্কেটিং খরচ) ÷ খরচ, ব্র্যান্ড রিপোর্ট থেকে।')}</p>` + (whyQ ? '' : ins), { pose: 'point', chips: moreChip(items, 'ROMI').concat(chips) });
    }
    /* revenue and spend totals */
    if (!anyFig) return hiddenFigs();
    const rows = R.status.filter(isOne).filter(x => x.status !== 'missing' && x.status !== 'rejected' && (x.revenue != null || x.spend != null));
    const ok = rows.filter(x => x.status === 'approved' || x.counts), wait = rows.filter(x => !x.counts && (x.status === 'pending' || x.status === 'revision')), open = ok.filter(x => x.status !== 'approved');
    const sum = (list, f) => list.reduce((a, x) => a + num(x[f]), 0);
    const by = {};
    ok.forEach(x => { const k = x.label || x.sbu; by[k] = by[k] || { rev: 0, sp: 0 }; by[k].rev += num(x.revenue); by[k].sp += num(x.spend); });
    const field = want('spend|cost|spent') && !want('revenue') ? 'sp' : 'rev';
    const low = want('lowest|least|worst|bottom');
    const keys = Object.keys(by).sort((a, b) => low ? by[a][field] - by[b][field] : by[b][field] - by[a][field]);
    const items = keys.map(k => `<b>${escH(k)}</b> — ${T('revenue', 'রাজস্ব')} ${money(by[k].rev)} · ${T('spend', 'খরচ')} ${money(by[k].sp)}`);
    const perMonth = months.length > 1 ? `<p class="m-muted">${months.map(mo => `${escH(MLABEL(ym(mo)))}: ${money(sum(ok.filter(x => x.month === mo), 'revenue'))}`).join(' · ')}</p>` : '';
    const ins = await insightFor(R, months, { field, one, low, names: named });
    return ans(head + (whyQ ? ins : '') + `<p>${open.length ? T('Marketing Led Revenue', 'মার্কেটিং লেড রাজস্ব') : T('Marketing Led Revenue (approved)', 'মার্কেটিং লেড রাজস্ব (অনুমোদিত)')}: <b>${money(sum(ok, 'revenue'))}</b> · ${T('spend', 'খরচ')} <b>${money(sum(ok, 'spend'))}</b></p>`
      + (open.length ? `<p>⏳ ${T('Counted, waiting to approve', 'হিসাবে আছে, অনুমোদনের অপেক্ষায়')}: ${money(sum(open, 'revenue'))} (${open.length})</p>` : '')
      + (wait.length ? `<p>⏳ ${T('Still waiting for approval', 'অনুমোদনের অপেক্ষায়')}: ${money(sum(wait, 'revenue'))} (${wait.length})</p>` : '') + perMonth
      + (items.length > 1 || !one ? `<p>${T('By brand', 'ব্র্যান্ড অনুযায়ী')}${low ? T(' (lowest first)', ' (কম থেকে বেশি)') : ''}:</p>` + listHtml(items, 10) : '') + (whyQ ? '' : ins),
    { pose: 'point', chips: moreChip(items, T('By brand', 'ব্র্যান্ড অনুযায়ী')).concat(chips) });
  }

  /* ---------- What this means: at most three lines under a figure answer (maya/insight.js does the arithmetic) ---------- */
  const INS = () => window.MAYAINSIGHT || null;
  /* the owed months ending at `last`, oldest first, at most n */
  function monthsBack(last, n) {
    const out = [], d = parseD(last);
    for (let i = n - 1; i >= 0; i--) out.push(iso(new Date(d.getFullYear(), d.getMonth() - i, 1)));
    return owedMonths(out);
  }
  const insN = v => Math.round(Math.abs(v));
  const crore = v => Math.abs(v) >= 1e6 ? (v / 1e7).toFixed(2) + T(' crore', ' কোটি') : money(v);
  /* "up 8%" / "down 8%" / "flat" */
  const insChange = v => v === null || v === undefined ? '' : Math.abs(v) < 5 ? T('flat', 'প্রায় একই') : v > 0 ? T(`up ${insN(v)}%`, `${insN(v)}% বেড়েছে`) : T(`down ${insN(v)}%`, `${insN(v)}% কমেছে`);
  const insOrd = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th');
  /* what the person can see: "Revenue", or "PR revenue" when the other gates' figures are hidden from them */
  function insScope(rows, f) {
    const ap = rows.filter(x => x.status === 'approved' || x.counts), key = f === 'sp' ? 'spend' : 'revenue';
    const seen = ap.filter(x => x[key] != null).map(x => x.gate).filter((g, i, a) => g && a.indexOf(g) === i);
    const hidden = ap.some(x => x[key] == null);
    const word = f === 'sp' ? T('spend', 'খরচ') : T('revenue', 'রাজস্ব');
    if (hidden && seen.length) return seen.map(g => GATE(g)).join(' + ') + ' ' + word;
    return f === 'sp' ? T('Spend', 'খরচ') : T('Revenue', 'রাজস্ব');
  }
  function insMoved(mv, scope) {
    if (mv.pct === null) return '';
    const mon = escH(MLABEL(ym(mv.prevMonth)));
    let s = mv.flat ? T(`${scope} flat on ${mon} (${crore(mv.now)})`, `${mon}-এর তুলনায় ${scope} প্রায় একই (${crore(mv.now)})`)
      : T(`${scope} ${insChange(mv.pct)} on ${mon} (${crore(mv.before)} → ${crore(mv.now)})`, `${mon}-এর তুলনায় ${scope} ${insChange(mv.pct)} (${crore(mv.before)} → ${crore(mv.now)})`);
    if (mv.spPct !== null) s += T(`; spend ${insChange(mv.spPct)}`, `; খরচ ${insChange(mv.spPct)}`);
    s += '.';
    if (mv.left.length) s += ' ' + T('Not counted: ', 'হিসাবে নেই: ') + mv.left.map(x => `${escH(x.label)} (${x.gates.map(g => GATE(g)).join(' + ')} ${T('still waiting', 'এখনো অপেক্ষায়')})`).join(', ') + '.';
    return s;
  }
  function insRomi(rm, one) {
    const a = Math.round(rm.before), b = Math.round(rm.now), who = !one && rm.n === 1 && rm.label ? escH(rm.label) + ': ' : '';
    const drv = [rm.revPct !== null ? T(`revenue ${insChange(rm.revPct)}`, `রাজস্ব ${insChange(rm.revPct)}`) : '', rm.costPct !== null ? T(`cost ${insChange(rm.costPct)}`, `খরচ ${insChange(rm.costPct)}`) : ''].filter(Boolean).join(', ');
    const mon = escH(MLABEL(ym(rm.prevMonth)));
    if (Math.abs(b - a) < 5) return who + T(`ROMI steady at ${b}% since ${mon}`, `${mon} থেকে ROMI প্রায় একই, ${b}%`) + (drv ? ': ' + drv : '') + '.';
    return who + T(`ROMI ${b < a ? 'fell' : 'rose'} from ${a}% to ${b}%`, `ROMI ${a}% থেকে ${b}%-এ ${b < a ? 'নেমেছে' : 'উঠেছে'}`) + (drv ? ': ' + drv : '') + '.';
  }
  const insPartial = scope => scope !== T('Revenue', 'রাজস্ব') && scope !== T('Spend', 'খরচ');
  function insCompare(cp, f, ly, scope) {
    const w = scope && insPartial(scope) ? scope : f === 'sp' ? T('spend', 'খরচ') : T('revenue', 'রাজস্ব'), l = escH(cp.label);
    const of = cp.partial ? T(`${cp.of} brands you can see`, `আপনার দেখা ${cp.of}টি ব্র্যান্ড`) : T(`${cp.of} brands`, `${cp.of}টি ব্র্যান্ড`);
    let s = cp.rank === 1 ? T(`${l} has the highest ${w} of ${of}`, `${of}-র মধ্যে ${l}-এর ${w} সবচেয়ে বেশি`)
      : cp.rank === cp.of ? T(`${l} has the lowest ${w} of ${of}`, `${of}-র মধ্যে ${l}-এর ${w} সবচেয়ে কম`)
      : T(`${l} is ${insOrd(cp.rank)} of ${of} by ${w}`, `${w}-এ ${of}-র মধ্যে ${l} ${cp.rank} নম্বরে`);
    if (cp.share !== null) s += T(` (${Math.round(cp.share)}% of the total)`, ` (মোটের ${Math.round(cp.share)}%)`);
    if (cp.avgDiffPct !== null) s += Math.abs(cp.avgDiffPct) < 5 ? T('; in line with its own average', '; নিজের গড়ের কাছাকাছি')
      : T(`; ${insN(cp.avgDiffPct)}% ${cp.avgDiffPct > 0 ? 'above' : 'below'} its own average`, `; নিজের গড়ের চেয়ে ${insN(cp.avgDiffPct)}% ${cp.avgDiffPct > 0 ? 'বেশি' : 'কম'}`);
    if (ly) s += T(`; ${insChange(ly.pct)} on ${escH(MLABEL(ym(ly.month)))}`, `; ${escH(MLABEL(ym(ly.month)))}-এর তুলনায় ${insChange(ly.pct)}`);
    return s + '.';
  }
  function insForecast(fc, scope) {
    const what = scope && insPartial(scope) ? scope + T(' for ', ' — ') : '';
    if (fc.early) return fc.months ? T(`Too early to forecast — ${plural(fc.months, 'month')} of data.`, `পূর্বাভাসের জন্য এখনো তাড়াতাড়ি — মাত্র ${fc.months} মাসের ডেটা।`) : '';
    return T(`At this pace, ${what}${fc.label} lands near ${money(fc.projected)}`, `এই গতিতে ${what}${fc.label} শেষ হবে প্রায় ${money(fc.projected)}-এ`)
      + (fc.gapPct != null ? T(`, ${insN(fc.gapPct)}% ${fc.gapPct < 0 ? 'under' : 'over'} target`, `, টার্গেটের চেয়ে ${insN(fc.gapPct)}% ${fc.gapPct < 0 ? 'কম' : 'বেশি'}`) : '') + '.';
  }
  /* "compare Alpha with Gamma": each named brand's last month and its change, side by side */
  function insPair(M, sm, ms, names, f) {
    const last = ms[ms.length - 1], prev = ms.length > 1 ? ms[ms.length - 2] : '';
    const parts = names.slice(0, 4).map(l => {
      const a = sm[l] && sm[l][last], b = prev && sm[l] ? sm[l][prev] : null, L = escH(l);
      if (!a) return T(`${L}: no report`, `${L}: রিপোর্ট নেই`);
      if (!a.complete) return T(`${L}: not counted (${a.waiting.map(g => escH(GATE(g))).join(' + ')} still waiting)`, `${L}: হিসাবে নেই (${a.waiting.map(g => escH(GATE(g))).join(' + ')} এখনো অপেক্ষায়)`);
      if (a[f] === null) return '';
      const ch = b && b.complete && b[f] !== null ? M.pct(a[f], b[f]) : null;
      return `${L}: ${crore(a[f])}` + (ch !== null ? ` (${insChange(ch)})` : '');
    }).filter(Boolean);
    return parts.length >= 2 ? parts.join(' · ') + '.' : '';
  }
  /* R: loaded reports; months: the asked months (oldest first); opts: { field: 'rev'|'sp'|'romi', one?: label, low?, names?: labels } → HTML or '' */
  async function insightFor(R, months, opts) {
    const M = INS(), o = opts || {};
    if (!M || !R || !months || !months.length) return '';
    const last = months[months.length - 1];
    let rs = R, ms = months.slice();
    const want = monthsBack(last, 6);
    if (want.length > ms.length) { try { const R2 = await loadReports(want); if (!R2.err) { rs = R2; ms = want; } } catch (e) { /* keep what was asked */ } }
    const isOne = x => !o.one || (x.label || x.sbu) === o.one || x.sku === o.one || x.brand === o.one;
    const lines = [];
    try {
      if (o.field === 'romi') {
        const rm = M.romiMoved(rs.calc, ms, o.one);
        if (rm) lines.push(insRomi(rm, o.one));
      } else {
        const f = o.field === 'sp' ? 'sp' : 'rev';
        let status = rs.status.slice();
        const ago = M.monthAdd(last, -12);
        if (owedMonths([ago]).length) { try { const Ry = await loadReports([ago]); if (!Ry.err) status = status.concat(Ry.status); } catch (e) { /* no year-ago line */ } }
        const sm = M.sbuMonths(status);
        const scope = insScope(status.filter(isOne), f);
        if (o.names && o.names.length >= 2) lines.push(insPair(M, sm, ms, o.names, f));
        const mv = M.moved(sm, ms, { field: f, one: o.one });
        if (mv) lines.push(insMoved(mv, scope));
        lines.push(insForecast(M.forecast(M.totals(sm, ms, { field: f, one: o.one }), { span: 'quarter', last }), scope));
        const cp = M.compare(sm, ms, { field: f, one: o.one, low: o.low });
        if (cp && cp.of >= 2) lines.push(insCompare(cp, f, M.lastYear(sm, ms, { field: f, one: o.one }), scope));
      }
    } catch (e) { return ''; }
    const ls = lines.filter(Boolean).slice(0, 3);
    return ls.length ? `<div class="m-insight"><p><b>${T('What this means', 'এর মানে')}</b></p><ul>${ls.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '';
  }
  /* "are we on track": each function's and person's approved revenue against their Monthly Reports target, and the quarter at this pace */
  async function trackAnswer(t) {
    if (!signedIn() || guest()) return say(T('Please sign in — revenue targets come from the database. 🔐', 'সাইন ইন করুন — রাজস্বের টার্গেট ডাটাবেস থেকে আসে। 🔐'), { pose: 'concern' });
    const M = INS();
    const asked = owedMonths(reportMonths(t)), chips = [{ label: T('📊 Open Monthly Reports', '📊 মাসিক রিপোর্ট খুলুন'), run: () => go('mlr') }];
    if (!M) return say(T('I couldn\'t load the insight helper. Please reload the page.', 'হিসাবের অংশটি লোড হয়নি। পেজটি রিলোড করুন।'), { pose: 'concern' });
    if (!asked.length) return ans(T('No Monthly Leadership Reports are due yet, so there is nothing to check against target.', 'এখনো কোনো মাসিক রিপোর্ট জমার সময় হয়নি, তাই টার্গেটের সাথে মেলানোর কিছু নেই।'), { pose: 'talk', chips });
    const last = asked[asked.length - 1], mon = escH(MLABEL(ym(last)));
    const d = parseD(last), qStart = iso(new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1));
    const qMonths = [0, 1, 2].map(k => M.monthAdd(qStart, k)), hist = monthsBack(last, 6);
    const all = hist.concat(qMonths.filter(m => hist.indexOf(m) === -1));
    say(T('🎯 Checking revenue against target…', '🎯 টার্গেটের সাথে রাজস্ব মিলিয়ে দেখছি…'), { fast: true, pose: 'think', noFb: true, quiet: true });
    const by = {};
    try {
      for (const mo of all) { const r = await cloud.sb.rpc('mlr_kpi', { p_month: mo }); if (r.error) throw new Error(r.error.message || 'error'); by[mo] = r.data || []; }
    } catch (e) { return say(T('I couldn\'t read the targets: ', 'টার্গেট পড়তে পারিনি: ') + escH(e.message || e), { pose: 'concern' }); }
    const kt = M.kpiTargets(by[last] || []);
    if (!kt.people.length) return ans(T(`No revenue targets are set for ${mon} yet.`, `${mon}-এর জন্য এখনো কোনো রাজস্ব টার্গেট দেওয়া নেই।`), { pose: 'talk', chips });
    const of = (a, b) => T(`(${money(a)} of ${money(b)})`, `(${money(b)}-এর মধ্যে ${money(a)})`);
    const fnLines = kt.fns.map(f => `<b>${escH(fnLabel(f.fn))}</b>: ${Math.round(f.pct)}% ${T('of target', 'টার্গেটের')} ${of(f.actual, f.target)}`);
    const people = kt.people.map(p => `${escH(p.name)} — ${Math.round(p.pct)}% ${of(p.actual, p.target)}${p.unapproved ? T(' · waiting to approve', ' · অনুমোদনের অপেক্ষায়') : ''}${p.waiting ? T(` · ${money(p.waiting)} waiting for approval`, ` · ${money(p.waiting)} অনুমোদনের অপেক্ষায়`) : ''}`);
    /* the quarter at this pace, per function; the target counts only when every month of the quarter has one */
    const fc = kt.fns.map(f => {
      const tot = {};
      hist.forEach(mo => { const rows = (by[mo] || []).filter(x => (x.function_key || 'other') === f.fn); if (rows.length) tot[mo] = rows.reduce((s, x) => s + (+x.actual || 0), 0); });
      const qt = qMonths.map(mo => M.kpiTargets(by[mo] || []).fns.find(x => x.fn === f.fn));
      const target = qt.every(Boolean) ? qt.reduce((s, x) => s + x.target, 0) : undefined;
      return { f, r: M.forecast(tot, { span: 'quarter', last, target }) };
    });
    const ahead = fc.every(x => x.r.early) ? (fc[0] && fc[0].r.months ? [insForecast(fc[0].r)] : [])
      : fc.filter(x => !x.r.early).map(x => T(`At this pace, ${escH(fnLabel(x.f.fn))} lands near ${money(x.r.projected)} for ${x.r.label}`, `এই গতিতে ${x.r.label}-এ ${escH(fnLabel(x.f.fn))} পৌঁছাবে প্রায় ${money(x.r.projected)}-এ`)
        + (x.r.gapPct != null ? (Math.abs(x.r.gapPct) < 1 ? T(', on target', ', টার্গেট বরাবর') : T(`, ${insN(x.r.gapPct)}% ${x.r.gapPct < 0 ? 'under' : 'over'} target`, `, টার্গেটের চেয়ে ${insN(x.r.gapPct)}% ${x.r.gapPct < 0 ? 'কম' : 'বেশি'}`)) : '') + '.');
    return ans(`<p>🎯 <b>${T('Revenue against target', 'টার্গেটের সাথে রাজস্ব')}</b> — ${mon}</p>` + listHtml(fnLines, 10)
      + `<p>${T('Lowest first:', 'সবচেয়ে কম আগে:')}</p>` + listHtml(people, 5)
      + (ahead.length ? `<div class="m-insight"><p><b>${T('What this means', 'এর মানে')}</b></p><ul>${ahead.slice(0, 3).map(x => `<li>${x}</li>`).join('')}</ul></div>` : '')
      + `<p class="m-muted">${T('Monthly Leadership Report revenue (approved, or waiting for the CBDO) against each person\'s Monthly Reports target.', 'মাসিক রিপোর্টের রাজস্ব (অনুমোদিত, অথবা CBDO-র অনুমোদনের অপেক্ষায়), প্রত্যেকের মাসিক রিপোর্ট টার্গেটের সাথে।')}</p>`,
    { pose: kt.fns.some(f => f.pct < 80) ? 'concern' : 'point', chips: moreChip(people, T('Everyone against target', 'সবার টার্গেট')).concat(chips) });
  }

  /* =====================================================================
     6q. Evidence breakdown — what kind of evidence done work carries
         (Drive / Google files, Facebook, YouTube, other links, notes).
         Counted per activity: evidence belongs to the activity, not the day.
     ===================================================================== */
  const BN_SPAN = { 'this month': 'এই মাস', 'last month': 'গত মাস', 'this week': 'এই সপ্তাহ', 'last week': 'গত সপ্তাহ', today: 'আজ', yesterday: 'গতকাল', 'this year': 'এই বছর', 'last year': 'গত বছর' };
  const spanL = l => (bn() && BN_SPAN[l]) || l;
  const EVSTAT_RE = /\bevidence (breakdown|stats|statistics|summary|types?|kinds?|analysis|quality)\b|\bhow many\b.*\bevidence\b|\bevidence\b.*\bhow many\b/;
  function evKind(v) {
    const s = String(v || '').trim().toLowerCase();
    if (!s) return '';
    if (/drive\.google\.|docs\.google\.|sheets\.google\.|slides\.google\./.test(s)) return 'drive';
    if (/facebook\.com|fb\.watch|fb\.com/.test(s)) return 'facebook';
    if (/youtube\.com|youtu\.be/.test(s)) return 'youtube';
    if (/https?:\/\/|www\./.test(s)) return 'link';
    return 'note';
  }
  const EV_LABEL = k => ({ drive: T('Google Drive / Docs', 'গুগল ড্রাইভ / ডকস'), facebook: 'Facebook', youtube: 'YouTube', link: T('Other links', 'অন্যান্য লিংক'), note: T('Written note only', 'শুধু লেখা নোট') }[k]);
  async function evidenceStats(t, onlyEnroll) {
    const meE = cloudObj().me && cloudObj().me.enroll;
    if (!signedIn() || !meE) return say(T('Please sign in first. 🔐', 'আগে সাইন ইন করুন। 🔐'), { pose: 'concern' });
    if (!teamOK() && onlyEnroll !== meE) onlyEnroll = meE;
    const span = perfSpan(t), fnKey = onlyEnroll ? '' : fnKeyIn(t);
    const err = await teamReady(span.month);
    if (err) return say(T('I couldn\'t load the data: ', 'ডেটা লোড করতে পারিনি: ') + escH(err), { pose: 'concern' });
    const acts = {};
    scoreRows(span, fnKey, onlyEnroll).forEach(x => x.live.done.forEach(u => { acts[x.e.enroll + '|' + u.c.id] = { e: x.e, c: u.c }; }));
    const list = Object.keys(acts).map(k => acts[k]);
    const who = onlyEnroll === meE ? T('your', 'আপনার') : onlyEnroll ? short((teamPeople('', onlyEnroll)[0] || {}).name || '') : fnKey ? fnLabel(fnKey) : T('the team\'s', 'টিমের');
    if (!list.length) return ans(T(`No done activities for ${escH(who)} work in ${escH(span.label)} yet.`, `${escH(spanL(span.label))}-এ ${escH(who)} কোনো শেষ কাজ এখনো নেই।`), { pose: 'talk' });
    const by = { drive: 0, facebook: 0, youtube: 0, link: 0, note: 0 }; let none = 0;
    list.forEach(o => { const k = evKind(o.c.evidence); if (k) by[k]++; else none++; });
    const withEv = list.length - none;
    const rows = Object.keys(by).filter(k => by[k]).map(k => `${escH(EV_LABEL(k))}: <b>${by[k]}</b>`);
    const tip = by.note && T('Notes are evidence too, but a link to the file or post is easier to check.', 'নোটও evidence, তবে ফাইল বা পোস্টের লিংক দিলে যাচাই সহজ হয়।');
    return ans(`<p>📎 <b>${T('Evidence breakdown', 'Evidence বিশ্লেষণ')}</b> — ${escH(who)} ${T('done activities', 'শেষ কাজ')}, ${escH(spanL(span.label))}</p>
      <p>${bn() ? `${list.length}টির মধ্যে <b>${withEv}</b>টি evidence সহ (${pctS(withEv, list.length)}) · ⚠️ ${none}টিতে evidence নেই` : `<b>${withEv}</b> of ${list.length} with evidence (${pctS(withEv, list.length)}) · ⚠️ ${none} without`}</p>`
      + (rows.length ? listHtml(rows, 6) : '') + (tip ? `<p class="m-muted">${tip}</p>` : ''),
    { pose: none ? 'point' : 'happy', chips: (none ? [{ label: T('⚠️ Without evidence', '⚠️ Evidence ছাড়া'), run: () => evidenceList(t, false, onlyEnroll) }] : []).concat(withEv ? [{ label: T('📎 With evidence', '📎 Evidence সহ'), run: () => evidenceList(t, true, onlyEnroll) }] : []) });
  }

  /* =====================================================================
     6r. Files — a dropped / attached spreadsheet, Word, PDF or image, or a
         public Google Sheet link, read in this browser by maya/files.js.
         The file in focus is S.file = { model, sheet }.
     ===================================================================== */
  const FILES = () => window.MAYAFILES || null;
  function fileErr(e) {
    const c = e && e.code;
    if (c === 'too_big') return T('That file is too large for me — I can read files up to 20 MB.', 'ফাইলটা অনেক বড় — আমি ২০ MB পর্যন্ত পড়তে পারি।');
    if (c === 'unsupported') return T('I can read Excel (.xlsx, .xls), CSV, Word (.docx), PDF and images (PNG, JPG). That file type isn\'t one of them.', 'আমি Excel (.xlsx, .xls), CSV, Word (.docx), PDF আর ছবি (PNG, JPG) পড়তে পারি — এই ধরনের ফাইল নয়।');
    if (c === 'no_text') return T('I couldn\'t find any readable text in it. If it\'s a photo, try a sharper, straighter shot.', 'এতে পড়ার মতো কোনো লেখা পাইনি। ছবি হলে আরও পরিষ্কার, সোজা করে তোলা ছবি দিন।');
    if (c === 'locked') return T('That PDF is password-protected — open it, save a copy without the password, and drop that here.', 'PDF-টা পাসওয়ার্ড দিয়ে আটকানো — পাসওয়ার্ড ছাড়া একটা কপি সেভ করে এখানে দিন।');
    if (c === 'empty') return T('That file looks empty — I found no data in it.', 'ফাইলটা খালি মনে হচ্ছে — কোনো ডেটা পাইনি।');
    if (c === 'cancelled') return T('Stopped. 👍', 'থামিয়েছি। 👍');
    if (c === 'not_public') return T('I can\'t open that sheet — it isn\'t shared as <b>“Anyone with the link can view”</b>. Change the sharing, or download it (File → Download → Excel) and drop it here.', 'শিটটা খুলতে পারছি না — এটা <b>“Anyone with the link can view”</b> হিসেবে শেয়ার করা নেই। শেয়ারিং বদলান, অথবা ডাউনলোড করে (File → Download → Excel) এখানে দিন।');
    if (c === 'drive_file') return T('That\'s a file stored on Google Drive, not a Google Sheet — Google doesn\'t let me open those from here. Download it and drop it into this chat.', 'এটা Google Drive-এ রাখা ফাইল, Google Sheet নয় — এখান থেকে খোলা যায় না। ডাউনলোড করে এই চ্যাটে দিন।');
    if (c === 'load') return T('I couldn\'t load my file-reading tools — check the connection and try again.', 'ফাইল পড়ার টুল লোড হয়নি — সংযোগ দেখে আবার চেষ্টা করুন।');
    if (c === 'network') return T('I couldn\'t reach Google to open that sheet — check the connection and try again.', 'শিটটা খুলতে Google-এ পৌঁছাতে পারিনি — সংযোগ দেখে আবার চেষ্টা করুন।');
    return T('I couldn\'t read that file — it may be damaged or in a format I don\'t know.', 'ফাইলটা পড়তে পারিনি — হয়তো নষ্ট, বা আমার অচেনা ফরম্যাট।');
  }
  function fileChips(list) {
    return (list || []).map(c => ({ label: c.label, run: () => respond(c.q) }));
  }
  async function showFile(idx) {
    const F = FILES(); if (!F || !S.file) return;
    const s = F.summary(S.file.model, bn() ? 'bn' : 'en', idx);
    if (s.sheet != null) S.file.sheet = s.sheet;
    let extra = []; try { extra = await feedChips(); } catch (e) { extra = []; }
    return ans(s.html, { pose: 'point', chips: extra.concat(fileChips(s.chips)) });
  }
  async function openFile(file, fromUrl) {
    const F = FILES();
    openPanel();
    if (!F) return say(T('File reading isn\'t available on this page.', 'এই পেজে ফাইল পড়া যাচ্ছে না।'), { pose: 'concern' });
    if (!fromUrl) addMe('📎 ' + (file && file.name || 'file'));
    S.fbQ = null;
    say(T(`📖 Reading <b>${escH(fromUrl ? T('the sheet', 'শিটটা') : file.name)}</b> — it stays on this computer…`, `📖 <b>${escH(fromUrl ? 'শিটটা' : file.name)}</b> পড়ছি — ফাইলটা এই কম্পিউটারেই থাকবে…`), { fast: true, pose: 'think', noFb: true, quiet: true });
    const seq = S.fileSeq = (S.fileSeq || 0) + 1;   /* its own counter: other messages while reading don't lose the result */
    progressDone(); S.progOn = true; S.progWait = false;
    try {
      const model = fromUrl ? await F.readSheetUrl(fromUrl, { lang: bn() ? 'bn' : 'en', onProgress: fileProgress }) : await F.read(file, file.name, { lang: bn() ? 'bn' : 'en', onProgress: fileProgress });
      progressDone();
      if (S.fileSeq !== seq) return;   /* closed, restarted or replaced meanwhile */
      S.file = { model, sheet: 0 };
      await showFile();
    } catch (e) {
      progressDone(e && e.code === 'cancelled');
      say(fileErr(e), { pose: e && e.code === 'cancelled' ? 'happy' : 'concern', noFb: true });
    }
  }
  /* a question while a file is in focus: the file answers when the question is about it */
  const sure = fn => { fn.sure = true; return fn; };
  function kbFile(text, t, orig) {
    const F = FILES();
    if (!F) return null;
    /* a pasted Google Sheet (or Drive) link */
    const link = /https?:\/\/(?:docs|drive)\.google\.com\/\S+/.exec(String(orig || ''));
    if (link && (F.sheetIdOf(link[0]) || F.isDriveUrl(link[0]))) {
      S.fbQ = null;
      return sure(() => (F.isDriveUrl(link[0]) ? say(fileErr({ code: 'drive_file' }), { pose: 'concern', noFb: true }) : openFile(null, link[0])));
    }
    if (!S.file) return null;
    if (/^ (close|forget|clear|remove|done with) (the |this )?(file|sheet|document|pdf|excel) $|^ ফাইল বন্ধ/.test(t)) {
      return sure(() => { S.file = null; S.fileSeq = (S.fileSeq || 0) + 1; return say(T('Closed the file. 👍 Drop another one any time.', 'ফাইলটা বন্ধ করলাম। 👍 যেকোনো সময় আরেকটা দিন।'), { pose: 'happy', noFb: true }); });
    }
    if (S.skipFile) { S.skipFile = false; return null; }   /* "↩ Ask MAYA instead" */
    const m = F.mentions(S.file.model, S.file.sheet, t, orig);
    if (!m) return null;
    const run = () => {
      const r = F.answer(S.file.model, S.file.sheet, t, orig, bn() ? 'bn' : 'en');
      if (!r) return fallback([]);
      if (r.sheet != null) S.file.sheet = r.sheet;
      return ans(r.html, { pose: 'point', chips: fileChips(r.chips).concat([{ label: T('↩ Ask MAYA instead', '↩ ফাইল নয়, MAYA-কে'), run: () => { S.skipFile = true; respond(orig); } }]) });
    };
    run.sure = m.sure !== false;
    return run;
  }
  /* ---------- 6s. Files feed the MMS (maya/feed.js): a plan → calendar activities ---------- */
  const FEED = () => window.MAYAFEED || null;
  /* the open file's sheet (or Word table) that holds a plan, with its index */
  function planSheet() {
    const F = FEED(), m = S.file && S.file.model;
    if (!F || !m) return null;
    if (m.kind === 'doc') { const i = (m.tables || []).findIndex(x => F.planCols(x)); return i === -1 ? null : m.tables[i]; }
    const cur = (m.sheets || [])[S.file.sheet || 0];
    if (cur && F.planCols(cur)) return cur;
    return (m.sheets || []).find(x => F.planCols(x)) || null;
  }
  async function feedChips() {
    const out = [];
    const dm = S.file && S.file.model;
    if (dm && dm.kind === 'doc' && editor()) {
      const f = S.flow;
      if (f && f.name === 'policy' && f.step === 'text') out.push({ label: T('📜 Use this for the policy', '📜 এটা নীতিমালায় ব্যবহার করুন'), run: () => { if (S.flow === f && useDoc(f.data, dm)) policyNext(); } });
      else out.push({ label: T('📜 Add to the policy library', '📜 নীতিমালা লাইব্রেরিতে যোগ করুন'), run: () => startPolicy('add') });
    }
    if (planSheet()) out.push({ label: T('📅 Add these to my calendar', '📅 আমার ক্যালেন্ডারে যোগ করুন'), run: planConfirm, cls: 'solid' });
    if (signedIn() && cloudObj().sb && !guest()) {
      const sbus = await loadSbus();
      if (sbus.length && sbuSheet(sbus, 2)) out.push({ label: T('🔎 Check against the reports', '🔎 রিপোর্টের সাথে মিলিয়ে দেখুন'), run: () => checkReports(), cls: out.length ? '' : 'solid' });
      if (sbus.length && brandGate()) {
        const mine = await mySbusFor();
        const ss = sbuSheet(sbus, 1), F = FEED();
        if (ss && mine.length && F.sbuColumn(ss.sheet, sbus).idx !== -1 && ss.sheet.cols[F.sbuColumn(ss.sheet, sbus).idx].values.some(v => mine.indexOf(F.sbuOf(v, sbus)) !== -1))
          out.push({ label: T('📝 Fill my report from this', '📝 এটা দিয়ে আমার রিপোর্ট পূরণ করুন'), run: () => prefillReport() });
      }
    }
    return out;
  }
  /* ---- a Brand person's summary sheet → their unsent report draft (never submitted) ---- */
  const brandGate = () => !!(window.MLR && MLR.myGate && MLR.myGate() === 'offline');
  async function mySbusFor() {
    try { await MLR.loadBase(); await MLR.loadMonth(MLR.reportMonth()); } catch (e) { return []; }
    return (MLR.status || []).filter(x => x.gate === 'offline' && x.covered_by_me).map(x => x.sbu);
  }
  async function prefillReport(force) {
    const F = FEED();
    if (!F || !S.file) return say(T('Open your summary sheet first — drop it here or tap 📎.', 'আগে আপনার সারাংশ শিটটা দিন — এখানে ছেড়ে দিন বা 📎 চাপুন।'), { pose: 'concern' });
    if (needsSignIn()) return say(T('Please sign in first. 🔐', 'আগে সাইন ইন করুন। 🔐'), { pose: 'concern' });
    if (!window.MLR || !MLR.openForm) return say(T('The report isn\'t available on this page.', 'এই পেজে রিপোর্ট পাওয়া যাচ্ছে না।'), { pose: 'concern' });
    if (!brandGate()) return say(T('Only Brand fills total sales, gross profit and new customers in the Monthly Leadership Report, so there is nothing for me to fill for you. You can still ask me to check this sheet against the reports.', 'Monthly Leadership Report-এ মোট বিক্রি, গ্রস প্রফিট আর নতুন গ্রাহক শুধু Brand পূরণ করে, তাই আপনার জন্য পূরণ করার কিছু নেই। চাইলে শিটটা রিপোর্টের সাথে মিলিয়ে দেখতে বলুন।'), { pose: 'concern' });
    const sbus = await loadSbus();
    const ss = sbus.length ? sbuSheet(sbus, 1) : null;
    if (!ss) return say(T('I couldn\'t find a column of brand names in this file.', 'এই ফাইলে ব্র্যান্ডের নামের কলাম পাইনি।'), { pose: 'concern' });
    let month, open;
    try { await MLR.loadBase(); month = MLR.reportMonth(); await MLR.loadMonth(month); open = MLR.openSbus(); }
    catch (e) { return say(T('I couldn\'t load your report: ', 'রিপোর্ট লোড করতে পারিনি: ') + escH((e && e.message) || e), { pose: 'concern' }); }
    const rm = month.slice(0, 7), ml = monLabel(rm);
    if (!open.length) return say(T(`Every brand you cover is already sent for ${ml}, so there is no draft to fill.`, `${ml}-এর জন্য আপনার সব ব্র্যান্ড আগেই পাঠানো হয়েছে, তাই পূরণ করার মতো খসড়া নেই।`), { pose: 'happy' });
    const fm = F.monthOf((S.file.model && S.file.model.name) || '') || F.monthOf((ss.sheet && ss.sheet.name) || '');
    if (fm && fm !== rm && !force) {
      return say(T(`This looks like <b>${monLabel(fm)}</b>'s sheet — your open report is <b>${ml}</b>. Fill ${ml} with it anyway?`, `এটা <b>${monLabel(fm)}</b>-এর শিট মনে হচ্ছে — আপনার খোলা রিপোর্ট <b>${ml}</b>-এর। তবুও এটা দিয়ে ${ml} পূরণ করব?`),
        { pose: 'think', noFb: true, chips: [{ label: T(`✅ Yes, fill ${ml}`, `✅ হ্যাঁ, ${ml} পূরণ করুন`), run: () => prefillReport(true), cls: 'solid' }, { label: T('No', 'না'), run: () => say(T('Okay, I left your report as it was. 👍', 'ঠিক আছে, রিপোর্ট যেমন ছিল তেমনই রাখলাম। 👍')) }] });
    }
    const fig = F.figures(S.file.model, ss.idx, sbus, fm || rm, { want: 'sales' });
    if (!fig.ok) return say(fig.reason === 'no_month' ? T(`This sheet has a column for each month, but none for <b>${monLabel(fm || rm)}</b>.`, `শিটে প্রতি মাসের কলাম আছে, কিন্তু <b>${monLabel(fm || rm)}</b>-এর নেই।`) : T('I couldn\'t find a total sales column in this sheet.', 'এই শিটে মোট বিক্রির কলাম পাইনি।'), { pose: 'concern' });
    let draft = {};
    try { draft = JSON.parse(localStorage.getItem(MLR.draftKey(month)) || '{}'); } catch (e) { draft = {}; }
    const m = F.mergeDraft(draft, fig, open);
    if (!m.filled.length) {
      const why = m.skipped.some(x => x.why === 'method') ? T('Those brands use direct entry or recruitment, which don\'t take these figures.', 'ওই ব্র্যান্ডগুলো ডাইরেক্ট এন্ট্রি বা রিক্রুটমেন্ট ব্যবহার করে, সেখানে এই অঙ্ক লাগে না।')
        : m.kept.length ? T('You had already typed every figure, so I kept yours.', 'সব অঙ্ক আপনি আগেই লিখেছেন, তাই আপনারটাই রাখলাম।')
        : T(`None of your open brands for ${ml} is in this sheet.`, `${ml}-এর আপনার খোলা কোনো ব্র্যান্ড এই শিটে নেই।`);
      return say(why, { pose: 'concern' });
    }
    try { localStorage.setItem(MLR.draftKey(month), JSON.stringify(m.draft)); }
    catch (e) { return say(T('I couldn\'t save the draft in this browser.', 'এই ব্রাউজারে খসড়া রাখতে পারিনি।'), { pose: 'concern' }); }
    const lab = s => escH(MLR.labelOf ? MLR.labelOf(s) : s);
    const FN = { total_sales: T('total sales', 'মোট বিক্রি'), gp_pct: T('gross profit %', 'গ্রস প্রফিট %'), new_customers: T('new customers', 'নতুন গ্রাহক') };
    const it = s => m.draft.items.find(x => x.sbu === s) || {};
    const shown = (k, v) => k === 'total_sales' ? money(+v) : k === 'gp_pct' ? v + '%' : String(v);
    const lines = m.filled.map(f => `<li><b>${lab(f.sbu)}</b>: ${f.fields.map(k => FN[k] + ' ' + escH(shown(k, it(f.sbu)[k]))).join(', ')}</li>`).join('');
    const kept = m.kept.length ? `<p>${T('Kept your figure', 'আপনার লেখা অঙ্ক রেখেছি')}: ${m.kept.map(k => lab(k.sbu) + ' ' + FN[k.field] + ' ' + escH(shown(k.field, k.value))).join('; ')}.</p>` : '';
    const skip = m.skipped.filter(x => x.why === 'method').length ? `<p class="m-muted">${T('Not filled (direct entry or recruitment)', 'পূরণ করিনি (ডাইরেক্ট এন্ট্রি বা রিক্রুটমেন্ট)')}: ${m.skipped.filter(x => x.why === 'method').map(x => lab(x.sbu)).join(', ')}.</p>` : '';
    const notes = [];
    if (fig.unit.mult !== 1) notes.push(T(`Figures read as ${fig.unit.name} taka.`, `অঙ্কগুলো ${({ lakh: 'লাখ', crore: 'কোটি', thousand: 'হাজার', million: 'মিলিয়ন' })[fig.unit.name] || fig.unit.name} টাকা ধরে পড়েছি।`));
    await say(`<p>${T(`📝 I filled your <b>${ml}</b> report draft:`, `📝 আপনার <b>${ml}</b> রিপোর্টের খসড়ায় বসিয়েছি:`)}</p><ul>${lines}</ul>${kept}${skip}${notes.length ? `<p class="m-muted">${notes.join(' ')}</p>` : ''}<p>${T('Opening the form — check the figures and submit it yourself. I never submit for you.', 'ফর্মটা খুলছি — অঙ্কগুলো দেখে নিজে জমা দিন। আমি কখনো আপনার হয়ে জমা দিই না।')}</p>`, { pose: 'happy' });
    try { await MLR.openForm({ month }); } catch (e) { /* the form shows its own errors */ }
  }
  /* ---- a sales sheet against the Monthly Leadership Reports ---- */
  async function loadSbus() {
    if (window.MLR && Array.isArray(MLR.sbus) && MLR.sbus.length) return MLR.sbus;
    try { const r = await cloudObj().sb.from('mlr_sbus').select('*'); return (r.data || []).filter(x => x.active !== false).sort((a, b) => (a.sort || 0) - (b.sort || 0)); } catch (e) { return []; }
  }
  /* the open file's sheet (or Word table) that names at least `min` brands: { idx, sheet } */
  function sbuSheet(sbus, min) {
    const F = FEED(), m = S.file && S.file.model;
    if (!F || !m) return null;
    const list = m.kind === 'doc' ? m.tables || [] : m.sheets || [];
    const cur = m.kind === 'doc' ? -1 : S.file.sheet || 0;
    const ok = i => list[i] && F.sbuColumn(list[i], sbus).n >= (min || 1);
    if (cur !== -1 && ok(cur)) return { idx: cur, sheet: list[cur] };
    const i = list.findIndex((x, j) => ok(j));
    return i === -1 ? null : { idx: i, sheet: list[i] };
  }
  const MON_EN_L = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON_BN_L = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  const monLabel = m => { const [y, mo] = m.split('-').map(Number); return T(MON_EN_L[mo - 1] + ' ' + y, MON_BN_L[mo - 1] + ' ' + y); };
  const prevMonth = () => { const d = parseD(today()); const p = new Date(d.getFullYear(), d.getMonth() - 1, 1); return p.getFullYear() + '-' + String(p.getMonth() + 1).padStart(2, '0'); };
  const GATE_NAME = g => ({ offline: 'Brand', pr: 'PR', digital: 'Digital' })[g] || g;
  /* the month a question names, else the file's, else the last report month */
  function feedMonth(orig, sh) {
    const F = FEED(), q = String(orig || '');
    if (/\blast month\b|গত মাস/i.test(q)) return { m: prevMonth(), from: 'question' };
    const a = q ? F.monthOf(q, parseD(today())) : '';
    if (a) return { m: a, from: 'question' };
    const b = F.monthOf((S.file && S.file.model && S.file.model.name) || '') || F.monthOf((sh && sh.name) || '');
    if (b) return { m: b, from: 'file' };
    return { m: prevMonth(), from: 'default' };
  }
  async function checkReports(orig) {
    const F = FEED();
    if (!F || !S.file) return say(T('Open a sales sheet first — drop it here or tap 📎.', 'আগে বিক্রির শিটটা দিন — এখানে ছেড়ে দিন বা 📎 চাপুন।'), { pose: 'concern' });
    if (needsSignIn()) return say(T('Please sign in first — I need the reports in the MMS to compare with. 🔐', 'আগে সাইন ইন করুন — মেলাতে MMS-এর রিপোর্ট লাগবে। 🔐'), { pose: 'concern' });
    const sbus = await loadSbus();
    const ss = sbus.length ? sbuSheet(sbus, 1) : null;
    if (!ss) return say(T('I couldn\'t find a column of brand names in this file, so I can\'t match it to the reports.', 'এই ফাইলে ব্র্যান্ডের নামের কলাম পাইনি, তাই রিপোর্টের সাথে মেলাতে পারছি না।'), { pose: 'concern' });
    const mo = feedMonth(orig, ss.sheet), month = mo.m, ml = monLabel(month);
    const fig = F.figures(S.file.model, ss.idx, sbus, month);
    if (!fig.ok) {
      const why = fig.reason === 'no_month' ? T(`This sheet has a column for each month, but none for <b>${ml}</b>.`, `শিটে প্রতি মাসের কলাম আছে, কিন্তু <b>${ml}</b>-এর নেই।`)
        : fig.reason === 'no_rows_for_month' ? T(`This sheet has no rows for <b>${ml}</b>.`, `শিটে <b>${ml}</b>-এর কোনো সারি নেই।`)
        : T('I couldn\'t find a sales or revenue column to compare.', 'মেলানোর মতো বিক্রি বা আয়ের কলাম পাইনি।');
      return say(why, { pose: 'concern' });
    }
    const sb = cloudObj().sb;
    let reports = [], status = [];
    try { const r = await sb.from('mlr_reports').select('*').eq('month', month + '-01'); if (r.error) throw r.error; reports = r.data || []; }
    catch (e) { return say(T('I couldn\'t load the reports: ', 'রিপোর্ট লোড করতে পারিনি: ') + escH((e && e.message) || e), { pose: 'concern' }); }
    try { const r = await sb.rpc('mlr_status', { p_month: month + '-01' }); status = (r && r.data) || []; } catch (e) { status = []; }
    /* the sheet gives a figure for a brand that reports by SKU: its SKUs count with it */
    try {
      const r = await sb.rpc('mlr_sku_links', { p_month: month + '-01' });
      ((r && !r.error && r.data) || []).filter(l => fig.per && l.brand in fig.per).forEach(l => {
        const up = list => list.concat(list.filter(x => x.sbu === l.sku).map(x => Object.assign({}, x, { sbu: l.brand })));
        reports = up(reports); status = up(status);
      });
    } catch (e) { /* no SKUs */ }
    const c = F.compare(fig, reports, status, sbus);
    const isMlr = fig.measure.kind === 'mlr';
    const what = isMlr ? T('Marketing Led Revenue', 'মার্কেটিং-লেড রেভিনিউ') : T('Brand total sales', 'ব্র্যান্ডের মোট বিক্রি');
    const bad = c.rows.filter(x => x.flag === 'diff').map(x => escH(x.label));
    const head = T(`🔎 <b>${ml}</b> · ${what} (sheet column “${escH(fig.measure.name)}”): <b>${c.nDiff} of ${c.n} brands differ</b> by more than 1%${bad.length ? ': ' + bad.join(', ') : ''}.`,
      `🔎 <b>${ml}</b> · ${what} (শিটের “${escH(fig.measure.name)}” কলাম): <b>${c.n}টির মধ্যে ${c.nDiff}টি ব্র্যান্ডে ১%-এর বেশি পার্থক্য</b>${bad.length ? ': ' + bad.join(', ') : ''}।`);
    const notes = [];
    if (fig.unit.mult !== 1) notes.push(T(`Figures read as ${fig.unit.name} taka.`, `অঙ্কগুলো ${({ lakh: 'লাখ', crore: 'কোটি', thousand: 'হাজার', million: 'মিলিয়ন' })[fig.unit.name] || fig.unit.name} টাকা ধরে পড়েছি।`));
    if (fig.monthFrom === 'assumed') notes.push(T(`The sheet doesn't say which month it is, so I took it as ${ml}.`, `শিটে মাসের উল্লেখ নেই, তাই ${ml} ধরে নিয়েছি।`));
    if (fig.monthFrom === 'column') notes.push(T(`Used the sheet's ${ml} column.`, `শিটের ${ml} কলাম ধরেছি।`));
    const cell = x => {
      const mark = x.flag === 'diff' ? '⚠️ ' : x.flag === 'ok' ? '✅ ' : '';
      const miss = x.missing.length ? ' ' + T(`(${x.missing.map(GATE_NAME).join(', ')} report not in the MMS)`, `(${x.missing.map(GATE_NAME).join(', ')} রিপোর্ট MMS-এ নেই)`) : '';
      const sent = x.sentBack ? ' ' + T('(sent back)', '(ফেরত পাঠানো)') : '';
      if (x.flag === 'none') return `<li>${escH(x.label)}: ${T('sheet', 'শিট')} ${escH(money(x.sheet))} — <b>${T('no report in the MMS', 'MMS-এ রিপোর্ট নেই')}</b>${miss}</li>`;
      const d = x.diff === 0 ? T('same', 'একই') : (x.diff > 0 ? '+' : '−') + money(Math.abs(x.diff)) + (x.pct != null ? ` (${x.pct > 0 ? '+' : ''}${x.pct.toFixed(1)}%)` : '');
      const inc = x.flag === 'incomplete' ? ' ' + T('— <b>incomplete</b>', '— <b>অসম্পূর্ণ</b>') : '';
      return `<li>${mark}<b>${escH(x.label)}</b>: ${T('sheet', 'শিট')} ${escH(money(x.sheet))} · MMS ${escH(money(x.mms))}${sent}${miss} · ${escH(d)}${inc}</li>`;
    };
    const unk = fig.unknown.length ? `<p class="m-muted">${T('Not a brand I know: ', 'চিনি না এমন নাম (ব্র্যান্ড নয়): ')}${fig.unknown.slice(0, 8).map(escH).join(', ')}${fig.unknown.length > 8 ? '…' : ''}</p>` : '';
    return ans(`<p>${head}</p>${notes.length ? `<p class="m-muted">${notes.join(' ')}</p>` : ''}<ul>${c.rows.map(cell).join('')}</ul>${unk}<p class="m-muted">${T('Only reports you are allowed to see are compared.', 'শুধু আপনার দেখার অনুমতি আছে এমন রিপোর্টের সাথে মেলানো হয়েছে।')}</p>`,
      { pose: c.nDiff ? 'concern' : 'happy', chips: window.MLR ? [{ label: T('📊 Open the reports', '📊 রিপোর্ট খুলুন'), run: () => go('mlr') }] : [] });
  }
  const actsWord = n => T(n === 1 ? 'activity' : 'activities', 'টি কাজ');
  const addLabel = n => T(`➕ Add ${n} ${actsWord(n)}`, `➕ ${n}${actsWord(n)} যোগ করুন`);
  function planConfirm() {
    const F = FEED(), sh = planSheet();
    if (!F || !S.file) return say(T('Open a plan file first — drop it here or tap 📎.', 'আগে প্ল্যানের ফাইলটা দিন — এখানে ছেড়ে দিন বা 📎 চাপুন।'), { pose: 'concern' });
    if (!sh) return say(T('I couldn\'t find an activity column and a date column in this file, so I can\'t make activities from it.', 'এই ফাইলে কাজের নাম আর তারিখের কলাম পাইনি, তাই এ থেকে কাজ বানাতে পারছি না।'), { pose: 'concern' });
    if (!writable()) return;
    const p = F.planRows(sh, { today: today(), calendar: appState().calendar, max: 40 });
    if (!p.rows.length) return say(T('I found no rows with both an activity and a date.', 'কাজ আর তারিখ দুটোই আছে এমন কোনো সারি পাইনি।'), { pose: 'concern' });
    const id = 'fp' + Date.now().toString(36);
    S.plan = { id, rows: p.rows, file: S.file.model.name || 'file' };
    const note = r => {
      const bits = [];
      if (r.dup) bits.push(T('already on your calendar', 'ক্যালেন্ডারে আগেই আছে'));
      if (r.past) bits.push(T('date passed', 'তারিখ পেরিয়ে গেছে'));
      if (!workingDay(r.date)) bits.push(holidayOn(r.date) ? T('a holiday', 'ছুটির দিন') : T('the weekend', 'সাপ্তাহিক ছুটি'));
      return bits.length ? ` <span class="m-muted">(${bits.join(' · ')})</span>` : '';
    };
    const list = p.rows.map((r, i) => `<label style="display:flex;gap:6px;align-items:flex-start;margin:3px 0"><input type="checkbox" data-feed-i="${i}"${r.tick ? ' checked' : ''}><span><b>${escH(r.activity)}</b> — ${escH(fmtD(r.date))}${r.endDate ? ' → ' + escH(fmtD(r.endDate)) : ''} · ${escH(r.hours)}h${note(r)}</span></label>`).join('');
    const sk = p.skipped.noDate + p.skipped.noAct;
    const skip = sk ? `<p class="m-muted">${T(`${plural(sk, 'row')} skipped: ${[p.skipped.noDate ? 'no date' : '', p.skipped.noAct ? 'no activity' : ''].filter(Boolean).join(', ')}.`, `${nB(sk, 'সারি')} বাদ: তারিখ বা কাজের নাম নেই।`)}</p>` : '';
    const more = p.more ? `<p class="m-muted">${T(`${p.more} more rows — I list the first 40. Split the plan to add the rest.`, `আরও ${p.more}টি সারি আছে — প্রথম ৪০টি দেখালাম। বাকিগুলোর জন্য প্ল্যানটা ভাগ করে দিন।`)}</p>` : '';
    const n = p.rows.filter(r => r.tick).length;
    return say(`<p>${T(`I found ${plural(p.rows.length, 'activity', 'activities')} in <b>${escH(S.plan.file)}</b>. Add them to ${escH(whose())} calendar?`, `<b>${escH(S.plan.file)}</b>-এ ${nB(p.rows.length, 'কাজ')} পেয়েছি। ক্যালেন্ডারে যোগ করব?`)}</p><div data-feed-list="${id}">${list}</div>${skip}${more}`,
      { pose: 'think', hold: 0, noFb: true, chips: [{ label: addLabel(n), run: () => planSave(id), cls: 'solid' }, { label: T('Cancel', 'বাতিল'), run: () => { S.plan = null; say(T('Okay, nothing added. 👍', 'ঠিক আছে, কিছু যোগ করিনি। 👍')); } }] });
  }
  document.addEventListener('change', e => {
    const b = e.target.closest && e.target.closest('[data-feed-i]'); if (!b) return;
    const box = b.closest('[data-feed-list]'), msg = box && box.closest('.maya-msg'), chips = msg && msg.nextElementSibling;
    const btn = chips && chips.classList.contains('maya-chips') ? chips.querySelector('button') : null;
    if (btn) btn.textContent = addLabel(box.querySelectorAll('[data-feed-i]:checked').length);
  });
  function planSave(id) {
    const p = S.plan;
    if (!p || p.id !== id) return say(T('That list is out of date — ask me again.', 'তালিকাটা পুরনো হয়ে গেছে — আবার বলুন।'), { pose: 'concern' });
    if (!writable()) return;
    const box = document.querySelector(`[data-feed-list="${id}"]`);
    const picked = box ? Array.from(box.querySelectorAll('[data-feed-i]:checked')).map(x => p.rows[+x.dataset.feedI]).filter(Boolean) : [];
    if (!picked.length) return say(T('Nothing is ticked, so I added nothing.', 'কিছুই টিক দেওয়া নেই, তাই কিছু যোগ করিনি।'));
    const s = appState(), sup = s.profile && s.profile.supervisor, owner = has('currentProfileName') ? currentProfileName() || '' : '';
    const made = picked.map(r => ({
      id: has('uid') ? uid('cal') : 'cal_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdOn: today(),
      timeline: r.endDate ? 'range' : 'single', date: r.date, endDate: r.endDate || '', frequency: 'once', weekdays: [], monthlyMode: 'day', lastDays: '', period: '',
      activity: r.activity, objective: r.objective || '', details: (r.details ? r.details + '. ' : '') + 'Added by MAYA from ' + p.file + '.', evidence: '',
      owner, signoff: sup ? (has('personName') ? personName(sup) : String(sup)) : '', status: 'not_started', category: 'Repetitive', hours: r.hours, statusOverrides: {}
    }));
    try { made.forEach(c => s.calendar.push(c)); persist(); }
    catch (e) { return say(T('Sorry, I couldn\'t add them: ', 'দুঃখিত, যোগ করতে পারিনি: ') + escH(e.message || e), { pose: 'concern' }); }
    S.plan = null;
    const first = made.map(c => c.date).sort()[0];
    pose('happy', 2500);
    return say(T(`✅ Added ${plural(made.length, 'activity', 'activities')} from <b>${escH(p.file)}</b> to ${escH(whose())} calendar.`, `✅ <b>${escH(p.file)}</b> থেকে ${nB(made.length, 'কাজ')} ক্যালেন্ডারে যোগ করলাম।`), {
      pose: 'happy', chips: [
        { label: T('↩️ Undo', '↩️ ফিরিয়ে নিন'), run: () => { const ids = new Set(made.map(c => c.id)), l = appState().calendar; for (let i = l.length - 1; i >= 0; i--) if (ids.has(l[i].id)) l.splice(i, 1); persist(); say(T(`↩️ Removed those ${plural(made.length, 'activity', 'activities')} again.`, `↩️ ${nB(made.length, 'কাজ')} আবার সরিয়ে দিলাম।`), { fast: true }); } },
        { label: T('📅 Open the calendar', '📅 ক্যালেন্ডার খুলুন'), run: () => { const dd = parseD(first); if (typeof ui !== 'undefined' && ui) ui.calMonth = { year: dd.getFullYear(), month: dd.getMonth() }; go('calendar'); } }] });
  }
  /* phrases about the open file that ask MAYA to put it to work */
  function kbFeed(t, orig) {
    if (!FEED() || !S.file) return null;
    const o = String(orig || '');
    /* only phrases that point at the open file — "add client visit tomorrow to my calendar" stays the single add */
    const calQ = /\b(add|put|turn|import|load|copy|move)\b.*\b(calendar)\b/.test(t) && (/\b(this|these|that|those|the|my) (plan|file|sheet|excel|rows|activities|list|table|schedule)\b|\b(this|these|them|it|all( of them)?) (in)?to (my |the )?calendar\b/.test(t))
      || /\bmake (calendar )?activities from\b|\bplan (in)?to (my |the )?calendar\b/.test(t);
    if ((calQ && planSheet()) || /(এটা|এগুলো|এগুলা|এই|সব|প্ল্যান|পরিকল্পনা|ফাইল|শিট|তালিকা).*ক্যালেন্ডারে.*(যোগ|বসাও|বসান|তোলো|তুলুন|দাও|দিন)/.test(o)) return () => planConfirm();
    /* an order, not a question: "fill my report from this", "please fill the report", "রিপোর্টে বসাও" */
    const src = /\b(from|with|using) (this|that|the|my) (sheet|file|excel|data|summary)\b|\bfrom (this|that|it)\b/;
    const fillQ = /\b(fill|prefill|pre fill)\b.*\b(report|mlr|draft)\b/.test(t) && (/^ (please |pls |maya,? |can you |could you |kindly )?(fill|prefill|pre fill)\b/.test(t) || src.test(t)) && !/^ (how|what|why|when|where|who|can i|should i|do i)\b/.test(t);
    if (fillQ || /রিপোর্টে\s*(বসাও|বসান|বসিয়ে দাও|বসিয়ে দিন|ভরো|ভরাও)|রিপোর্ট\S*\s*(পূরণ|ভর্তি)\s*(করো|করুন|করে দাও|করে দিন)/.test(o)) return () => prefillReport();
    /* "check this against the reports / against November", not "check which brands have not submitted reports" */
    const chk = /\b(check|compare|match|reconcile|verify|cross ?check|tally)\b/.test(t)
      && (/\b(against|with|to) (the )?(mms|mlr|reports?|monthly( leadership)? reports?|submitted reports?)\b/.test(t) || /\b(this|it|these|the sheet|the file|my sheet|this sheet|this file)\b.*\b(against|with)\b/.test(t));
    if (chk || /(রিপোর্ট|এমএমএস|mms).*(মিলাও|মেলাও|মিলিয়ে|যাচাই|তুলনা|মেলান|মিলান)/i.test(o)) return () => checkReports(orig);
    return null;
  }
  /* =====================================================================
     6t. Do it for me — leave, movement, sign-offs, KPI approvals, team
         rating, bulk calendar changes. Every save is the page's own
         database function, and only after the person taps confirm.
     ===================================================================== */
  const ACT_Q = /^ (how|what|whats|who|whom|where|when|why|which|can i|could i|should i|do i|does|is|are|will|tell me|explain|show me how)\b/;
  const BN_Q = /(কিভাবে|কীভাবে|কি করে|কী করে|কোথায়|কেন|কারা|কাকে|কার |নিয়ম|মানে|অবস্থা|স্ট্যাটাস|(?:^|\s)কত|(?:^|\s)(?:কী|কি|কে)(?=\s|$|\?|।)|\?)/;   /* কত: “কত দিন ছুটি” asks, it doesn't request */
  /* teach-me / how-to wording anywhere in the message: an answer, not an action */
  const ACT_HOWTO = /\b(how (do|can|should|would) (i|we|you)|how to|walk me through|teach me|guide me|steps (to|for)|show me (how|the steps)|what are the steps|explain|i want to know)\b/;
  const BN_MON_A = [['জানুয়ারি', 'jan'], ['জানুয়ারী', 'jan'], ['ফেব্রুয়ারি', 'feb'], ['ফেব্রুয়ারী', 'feb'], ['মার্চ', 'mar'], ['এপ্রিল', 'apr'], ['জুলাই', 'jul'], ['জুন', 'jun'], ['আগস্ট', 'aug'], ['আগষ্ট', 'aug'],
    ['সেপ্টেম্বর', 'sep'], ['অক্টোবর', 'oct'], ['নভেম্বর', 'nov'], ['ডিসেম্বর', 'dec'], ['মে', 'may'], ['আগামীকাল', 'tomorrow'], ['আগামী কাল', 'tomorrow'], ['আজকে', 'today'], ['আজ', 'today'], ['পরশু', 'day after tomorrow'],
    ['রবিবার', 'sunday'], ['সোমবার', 'monday'], ['মঙ্গলবার', 'tuesday'], ['বুধবার', 'wednesday'], ['বৃহস্পতিবার', 'thursday'], ['শুক্রবার', 'friday'], ['শনিবার', 'saturday']];
  /* English, lower case, Bangla digits, months and day words turned into English */
  function actText(raw) {
    let s = nfc(String(raw || '')).toLowerCase().replace(/[০-৯]/g, d => String(BN_DIG.indexOf(d)));
    if (hasBn(s)) {
      s = s.replace(/(^|\s)(ও|এবং)(?=\s)/g, ' and ').replace(/(^|\s)থেকে(?=\s)/g, ' to ').replace(/(^|\s)পর্যন্ত(?=\s|$)/g, ' ');
      BN_MON_A.forEach(([b, e]) => { s = s.split(b).join(' ' + e + ' '); });
    }
    return ' ' + s.replace(/[’']/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim() + ' ';
  }
  const MON3 = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  /* a date with no year that has already passed means next year */
  function futureYear(ds, hadYear) { return !hadYear && ds && ds < today() ? (+ds.slice(0, 4) + 1) + ds.slice(4) : ds; }
  /* "5 and 6 jan", "5-7 jan 2027", "from 5 jan to 7 jan", "sunday to tuesday", "tomorrow", "for 3 days" → { from, to } */
  function parseRange(s) {
    let m = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)? ?(?:and|&|to|-|till|until|through) ?(\\d{1,2})(?:st|nd|rd|th)? ' + MON3 + '(?: (\\d{4}))?\\b').exec(s);
    if (m) {
      const y = m[4] ? +m[4] : parseD(today()).getFullYear(), mo = MON.indexOf(m[3]);
      let a = iso(new Date(y, mo, +m[1])), b = iso(new Date(y, mo, +m[2]));
      if (!m[4] && b < today()) { a = futureYear(a, false); b = futureYear(b, false); }
      return b >= a ? { from: a, to: b } : null;
    }
    const re = new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)? ' + MON3 + '(?: \\d{4})?\\b|\\b' + MON3 + ' \\d{1,2}(?:st|nd|rd|th)?(?: \\d{4})?\\b|\\bday after tomorrow\\b|\\btoday\\b|\\btomorrow\\b|\\b(?:next |this |coming )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b', 'g');
    const found = [];
    let x;
    while ((x = re.exec(s))) {
      const txt = x[0];
      let ds = txt === 'day after tomorrow' ? addDays(today(), 2) : parseDateQ(' ' + txt + ' ');
      ds = futureYear(ds, /\d{4}/.test(txt) || !/\d/.test(txt));
      if (ds) found.push(ds);
    }
    if (!found.length) return null;
    let from = found[0], to = found[found.length - 1];
    const n = /\bfor (\d{1,2}) days?\b/.exec(s);
    if (n && found.length === 1) to = addDays(from, +n[1] - 1);
    if (to < from) to = from;
    return { from, to };
  }
  /* "from 10am to 4pm", "9am-6pm", "9:30 to 17:00" → { start, end } ('HH:MM') */
  function parseTimes(s) {
    const T1 = '(\\d{1,2}(?:[:.]\\d{2})? ?(?:am|pm)?)';
    const m = new RegExp('\\b(?:from |between )?' + T1 + ' ?(?:-|to|till|until|and) ?' + T1 + '(?= |$)').exec(s);
    if (!m || !/am|pm|:/.test(m[1] + m[2])) return null;
    const a = MEET.normTime(m[1].replace(/ /g, '').replace('.', ':')), b = MEET.normTime(m[2].replace(/ /g, '').replace('.', ':'));
    return a && b ? { start: a, end: b } : null;
  }
  const hm12 = t => { const [h, mi] = String(t).split(':').map(Number); return ((h % 12) || 12) + ':' + String(mi || 0).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const rangeTxt = (a, b) => a === b ? fmtD(a) : fmtD(a) + ' – ' + fmtD(b);
  const nDays = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5) + 1;
  /* the reason: "for a family event", "because …", "কারণ …" (not "for 2 days") */
  function reasonOf(orig) {
    const o = String(orig || '');
    let m = /(?:^|\s)(?:because(?: of)?|due to|reason[:\s]|as)\s+(.{2,})$/i.exec(o) || /(?:^|\s)for\s+(?!\d+\s*days?\b)(?!the day\b)(.{2,})$/i.exec(o) || /কারণ[:\s]+(.{2,})$/.exec(o);
    if (!m) return '';
    return m[1].replace(/\s+(?:on|from)\s+\d.*$/i, '').replace(/\s+(?:tomorrow|today)\s*$/i, '').trim().replace(/[.।]+$/, '').slice(0, 300);
  }
  const approverName = () => { const a = has('leaveApprover') ? leaveApprover() : null; return a ? a.name : ''; };
  const goesTo = () => { const n = approverName(); return n ? T(`Goes to <b>${escH(n)}</b> (your supervisor) for approval.`, `অনুমোদনের জন্য যাবে <b>${escH(n)}</b>-এর কাছে (আপনার সুপারভাইজার)।`) : T('Goes to <b>the System Admin</b> for approval — no supervisor is on file for you.', 'অনুমোদনের জন্য যাবে <b>সিস্টেম অ্যাডমিন</b>-এর কাছে — আপনার সুপারভাইজারের নাম নেই।'); };
  function actReady(what) {
    if (needsSignIn() || !signedIn()) { say(T('Please sign in first. 🔐', 'আগে সাইন ইন করুন। 🔐'), { pose: 'concern' }); return false; }
    if (guest()) { say(T(`Only registered employees can ask for ${what}. 🙂`, `শুধু নিবন্ধিত কর্মীরা ${what === 'leave' ? 'ছুটি' : 'মুভমেন্ট'} চাইতে পারেন। 🙂`), { pose: 'concern' }); return false; }
    return true;
  }
  const actCard = (html, chips) => say(html, { pose: 'think', noFb: true, chips });

  /* ---- leave ---- */
  function parseLeave(t, orig) {
    const o = String(orig || ''), s = actText(orig);
    const bnLeave = /ছুটি/.test(o) && /(চাই|নেব|নিব|নিতে|দরকার|লাগবে|দিন|দাও|আবেদন|চাচ্ছি)/.test(o) && !BN_Q.test(o);
    if (!bnLeave) {
      if (!/\b(leave|day off|days off|off day)\b/.test(t) || ACT_Q.test(t)) return null;
      if (/\b(policy|balance|rules?|status|approved?|approval|reject\w*|pending|history|list|who|whos|everyone|anyone|anybody|someone|somebody|team)\b/.test(t)) return null;
      const ask = /\b(i need|i want|i d like|i would like|apply|apply for|request|take|taking|book|ask for|want|need)\b/.test(t);
      const lead = /^ (please |pls )?(leave|day off|days off|off day|on leave|i ?ll be on leave|i will be on leave|i ?m on leave|i am on leave)\b/.test(t);
      if (!ask && !lead) return null;
    }
    const r = parseRange(s);
    return { from: r ? r.from : '', to: r ? r.to : '', reason: reasonOf(o) };
  }
  function startLeave(d) {
    if (!actReady('leave')) return;
    S.flow = { name: 'leave', data: d, step: '', handle: leaveHandle };
    leaveNext();
  }
  function leaveNext() {
    const f = S.flow, d = f.data;
    if (!d.from) { f.step = 'dates'; return say(T('Which day or days? e.g. <i>tomorrow</i>, <i>5 and 6 Jan</i>, <i>Sunday to Tuesday</i>. (Type <i>cancel</i> to stop.)', 'কোন দিন বা কোন কোন দিন? যেমন <i>আগামীকাল</i>, <i>৫ ও ৬ জানুয়ারি</i>। (থামাতে <i>cancel</i> লিখুন।)'), { pose: 'think', noFb: true }); }
    S.flow = null;
    const n = nDays(d.from, d.to);
    let off = 0; for (let x = d.from; x <= d.to; x = addDays(x, 1)) if (!workingDay(x)) off++;
    const past = d.from < today();
    actCard(`<p>🌴 ${T('Leave', 'ছুটি')}: <b>${escH(rangeTxt(d.from, d.to))}</b> (${T(plural(n, 'day'), n + ' দিন')})${off ? ` <span class="m-muted">${T(`— ${off} of them ${off === 1 ? 'is' : 'are'} not working days`, `— এর ${off} দিন কর্মদিবস নয়`)}</span>` : ''}</p>` +
      `<p>${T('Reason', 'কারণ')}: ${d.reason ? escH(d.reason) : `<span class="m-muted">${T('none given', 'দেওয়া হয়নি')}</span>`}</p>` +
      (past ? `<p class="m-muted">${T('This starts in the past.', 'এটা অতীতের তারিখ থেকে শুরু।')}</p>` : '') + `<p>${goesTo()}</p>`,
      [{ label: T('📨 Send', '📨 পাঠান'), cls: 'solid', run: () => sendLeave(d) }, { label: T('Cancel', 'বাতিল'), run: () => say(T('Okay, not sent. 👍', 'ঠিক আছে, পাঠাইনি। 👍'), { fast: true }) }]);
  }
  function leaveHandle(text) {
    const f = S.flow, d = f.data;
    if (f.step === 'dates') {
      const r = parseRange(actText(text));
      if (!r) return say(T('I didn\'t catch the dates. Try <i>tomorrow</i> or <i>5 and 6 Jan</i>.', 'তারিখটা বুঝিনি। যেমন <i>আগামীকাল</i> বা <i>৫ ও ৬ জানুয়ারি</i>।'), { hold: 0 });
      d.from = r.from; d.to = r.to; if (!d.reason) d.reason = reasonOf(text);
      return leaveNext();
    }
  }
  async function sendLeave(d) {
    if (!actReady('leave')) return;
    let r;
    try { r = await cloudObj().sb.rpc('leave_request', { p_from: d.from, p_to: d.to, p_reason: d.reason || null }); } catch (e) { r = { error: e }; }
    if (r.error) return say(T('Not sent: ', 'পাঠানো যায়নি: ') + escH(r.error.message || r.error), { pose: 'concern' });
    if (has('ordersLoad')) ordersLoad(false);
    const n = approverName();
    say(T(`📨 Leave request sent to <b>${escH(n || 'the System Admin')}</b> for ${escH(rangeTxt(d.from, d.to))}. You'll see the answer under the 🔔 bell. To withdraw it, say <i>cancel my leave</i>.`,
      `📨 ${escH(rangeTxt(d.from, d.to))}-এর ছুটির আবেদন <b>${escH(n || 'সিস্টেম অ্যাডমিন')}</b>-এর কাছে পাঠানো হয়েছে। উত্তর 🔔 বেলে দেখবেন। ফিরিয়ে নিতে বলুন <i>cancel my leave</i>।`), { pose: 'happy' });
  }

  /* ---- movement (Official Tour / Out Station Duty) ---- */
  const MV_KIND = { official_tour: ['Official Tour', 'অফিসিয়াল ট্যুর'], out_station: ['Out Station Duty', 'আউট স্টেশন ডিউটি'] };
  function parseMovement(t, orig) {
    const o = String(orig || ''), s = actText(orig);
    const bn = /(অফিসিয়াল ট্যুর|অফিশিয়াল ট্যুর|ট্যুর|আউট ?স্টেশন|মুভমেন্ট)/.test(o) && !BN_Q.test(o) && (/(চাই|নেব|নিব|যাব|যাচ্ছি|দরকার|লাগবে|আবেদন|দিন|দাও)/.test(o) || !!parseRange(s));
    if (!bn) {
      if (!/\b(official tour|out ?station|outstation|movement|tour duty|field tour)\b/.test(t) || ACT_Q.test(t)) return null;
      if (/\b(meeting|policy|rules?|status|approved|pending|history|list|who|team)\b/.test(t)) return null;
      if (/\b(anyone|anybody|someone|somebody|everyone|approve|approved|reject\w*|whos)\b/.test(t)) return null;
      if (!/\b(i need|i want|apply|apply for|request|ask for|going|go on|want|need|new)\b/.test(t) && !/^ (please |pls )?(official tour|out ?station|outstation|movement|tour duty|field tour|i ?m going|i am going)\b/.test(t)) return null;
    }
    const kind = /out ?station|outstation|আউট ?স্টেশন/.test(s) ? 'out_station' : /official tour|tour|ট্যুর/.test(s) ? 'official_tour' : '';
    const r = parseRange(s), tm = parseTimes(s);
    /* location: "to / at / in <place>", else what is left of the sentence */
    let loc = '';
    const lm = /(?:^|\s)(?:to|at|in)\s+(?!\d)(.+?)(?=\s+(?:on|from|for|because|due|tomorrow|today|next|this|coming|between)\b|\s+\d|$)/i.exec(o.replace(/official tour|out ?station(?: duty)?|outstation/ig, ' '));
    if (lm) loc = lm[1];
    else {
      const rest = o.replace(/official tour|out ?station(?: duty)?|outstation|movement|tour duty|অফিসিয়াল ট্যুর|অফিশিয়াল ট্যুর|ট্যুর|আউট ?স্টেশন(?: ডিউটি)?|মুভমেন্ট/ig, ' ')
        .replace(/\b(i need|i want|apply|apply for|request|ask for|going|go on|want|need|new|an?|on|for|please)\b/ig, ' ')
        .replace(new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?\\s+' + MON3 + '(?:\\s+\\d{4})?', 'ig'), ' ')
        .replace(/\b(today|tomorrow|next|this|coming|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/ig, ' ')
        .replace(/আগামীকাল|আগামী কাল|আজকে|আজ|চাই|দরকার|যাব|যাচ্ছি|[০-৯\d]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (rest.length >= 3 && /[a-z\u0980-\u09ff]/i.test(rest)) loc = rest;
    }
    loc = loc.replace(/\s+(?:for|because)\s+.*$/i, '').trim().slice(0, 200);
    const rsn = reasonOf(o.replace(/\s+from\s+\d.*?(?=\s+for\s|$)/i, ' '));
    return { kind, from: r ? r.from : '', to: r ? r.to : '', start: tm ? tm.start : '09:00', end: tm ? tm.end : '18:00', location: loc, reason: rsn };
  }
  function startMovement(d) {
    if (!actReady('movement')) return;
    if (typeof movement !== 'undefined' && movement.missing) return say(T('Movement isn\'t switched on in the database yet. Ask the System Admin to run supabase/movement.sql.', 'ডাটাবেসে মুভমেন্ট এখনো চালু হয়নি। সিস্টেম অ্যাডমিনকে supabase/movement.sql চালাতে বলুন।'), { pose: 'concern' });
    S.flow = { name: 'move', data: d, step: '', handle: mvHandle };
    mvNext();
  }
  function mvNext() {
    const f = S.flow, d = f.data;
    const stop = T(' (Type <i>cancel</i> to stop.)', ' (থামাতে <i>cancel</i> লিখুন।)');
    if (!d.kind) { f.step = 'kind'; return say(T('Official Tour or Out Station Duty?', 'অফিসিয়াল ট্যুর, না আউট স্টেশন ডিউটি?') + stop, { pose: 'think', noFb: true, chips: [{ label: T('Official Tour', 'অফিসিয়াল ট্যুর'), run: () => { d.kind = 'official_tour'; mvNext(); } }, { label: T('Out Station Duty', 'আউট স্টেশন ডিউটি'), run: () => { d.kind = 'out_station'; mvNext(); } }] }); }
    if (!d.from) { f.step = 'dates'; return say(T('Which day or days?', 'কোন দিন বা কোন কোন দিন?') + stop, { pose: 'think', noFb: true }); }
    const sofar = `🚗 <b>${T(MV_KIND[d.kind][0], MV_KIND[d.kind][1])}</b> · ${escH(rangeTxt(d.from, d.to))}${d.location ? ' · ' + escH(d.location) : ''}<br>`;
    if (!d.location) { f.step = 'location'; return say(sofar + T('Where to? (the location)', 'কোথায় যাবেন? (জায়গা)') + stop, { pose: 'think', noFb: true }); }
    if (!d.reason) { f.step = 'reason'; return say(sofar + T('What is it for? (the reason)', 'কী কাজে? (কারণ)') + stop, { pose: 'think', noFb: true }); }
    f.step = 'card';
    const k = MV_KIND[d.kind];
    actCard(`<p>🚗 <b>${T(k[0], k[1])}</b>: ${escH(fmtD(d.from))} ${escH(hm12(d.start))} – ${d.to !== d.from ? escH(fmtD(d.to)) + ' ' : ''}${escH(hm12(d.end))}</p>` +
      `<p>${T('Location', 'জায়গা')}: <b>${escH(d.location)}</b> · ${T('Reason', 'কারণ')}: ${escH(d.reason)}</p>` +
      `<p class="m-muted">${T('Type other times to change them, e.g. <i>10am to 4pm</i>.', 'সময় বদলাতে লিখুন, যেমন <i>10am to 4pm</i>।')}</p><p>${goesTo()}</p>`,
      [{ label: T('📨 Send', '📨 পাঠান'), cls: 'solid', run: () => { S.flow = null; sendMovement(d); } }, { label: T('Cancel', 'বাতিল'), run: () => { S.flow = null; say(T('Okay, not sent. 👍', 'ঠিক আছে, পাঠাইনি। 👍'), { fast: true }); } }]);
  }
  function mvHandle(text, t) {
    const f = S.flow, d = f.data, v = String(text).trim();
    if (f.step === 'kind') { if (/out|আউট/i.test(v)) d.kind = 'out_station'; else if (/tour|official|ট্যুর/i.test(v)) d.kind = 'official_tour'; else return say(T('Please choose Official Tour or Out Station Duty.', 'অফিসিয়াল ট্যুর বা আউট স্টেশন ডিউটি বেছে নিন।'), { hold: 0 }); return mvNext(); }
    if (f.step === 'dates') { const r = parseRange(actText(text)); if (!r) return say(T('I didn\'t catch the dates. Try <i>tomorrow</i> or <i>7 Jan</i>.', 'তারিখটা বুঝিনি। যেমন <i>আগামীকাল</i> বা <i>৭ জানুয়ারি</i>।'), { hold: 0 }); d.from = r.from; d.to = r.to; const tm = parseTimes(actText(text)); if (tm) { d.start = tm.start; d.end = tm.end; } return mvNext(); }
    if (f.step === 'location') { if (v.length < 2) return say(T('Please type the place.', 'জায়গার নাম লিখুন।'), { hold: 0 }); d.location = v.slice(0, 200); return mvNext(); }
    if (f.step === 'reason') { if (v.length < 2) return say(T('Please type the reason.', 'কারণটা লিখুন।'), { hold: 0 }); d.reason = v.slice(0, 500); return mvNext(); }
    if (f.step === 'card') { const tm = parseTimes(actText(text)); if (tm) { d.start = tm.start; d.end = tm.end; return mvNext(); } S.flow = null; return respond(text); }
  }
  async function sendMovement(d) {
    if (!actReady('movement')) return;
    if (d.to + ' ' + d.end <= d.from + ' ' + d.start) return say(T('The end time must be after the start time.', 'শেষের সময় শুরুর পরে হতে হবে।'), { pose: 'concern' });
    let r;
    try { r = await cloudObj().sb.rpc('movement_request', { p_kind: d.kind, p_from: d.from, p_to: d.to, p_start: d.start, p_end: d.end, p_location: d.location, p_reason: d.reason }); } catch (e) { r = { error: e }; }
    if (r.error) return say(T('Not sent: ', 'পাঠানো যায়নি: ') + escH(r.error.message || r.error), { pose: 'concern' });
    if (has('ordersLoad')) ordersLoad(false);
    const n = approverName();
    say(T(`📨 Movement request sent to <b>${escH(n || 'the System Admin')}</b>. To withdraw it, say <i>cancel my movement</i>.`, `📨 মুভমেন্টের আবেদন <b>${escH(n || 'সিস্টেম অ্যাডমিন')}</b>-এর কাছে পাঠানো হয়েছে। ফিরিয়ে নিতে বলুন <i>cancel my movement</i>।`), { pose: 'happy' });
  }
  /* ---- "cancel my leave / movement" ---- */
  function cancelMine(which) {
    if (!actReady(which === 'mv' ? 'movement' : 'leave')) return;
    const lv = which === 'mv' ? (has('mvMine') ? mvMine().filter(m => has('mvCanCancel') ? mvCanCancel(m) : m.status === 'pending') : [])
      : (has('leaveMine') ? leaveMine().filter(l => has('leaveCanCancel') ? leaveCanCancel(l) : l.status === 'pending') : []);
    if (!lv.length) return say(which === 'mv' ? T('You have no movement request that can still be cancelled.', 'বাতিল করা যায় এমন কোনো মুভমেন্ট আবেদন নেই।') : T('You have no leave request that can still be cancelled.', 'বাতিল করা যায় এমন কোনো ছুটির আবেদন নেই।'), { pose: 'happy' });
    const fn = which === 'mv' ? 'movement_cancel' : 'leave_cancel';
    const st = x => x.status === 'approved' ? T('approved', 'অনুমোদিত') : T('waiting', 'অপেক্ষায়');
    actCard(`<p>${which === 'mv' ? T('Which movement request should I cancel?', 'কোন মুভমেন্ট আবেদন বাতিল করব?') : T('Which leave request should I cancel?', 'কোন ছুটির আবেদন বাতিল করব?')}</p><ul>${lv.slice(0, 5).map(x => `<li>${escH(rangeTxt(x.from_date, x.to_date))} · ${st(x)}${x.reason ? ' · ' + escH(x.reason) : ''}</li>`).join('')}</ul>`,
      lv.slice(0, 5).map(x => ({ label: T('Cancel ', 'বাতিল ') + rangeTxt(x.from_date, x.to_date), run: async () => {
        let r; try { r = await cloudObj().sb.rpc(fn, { p_id: x.id }); } catch (e) { r = { error: e }; }
        if (r.error || !r.data) return say(T('Could not cancel it', 'বাতিল করা যায়নি') + (r.error ? ': ' + escH(r.error.message || r.error) : T(' — it may have started already.', ' — হয়তো শুরু হয়ে গেছে।')), { pose: 'concern' });
        if (has('ordersLoad')) ordersLoad(false);
        say(T('✅ Cancelled: ', '✅ বাতিল হয়েছে: ') + escH(rangeTxt(x.from_date, x.to_date)) + '.', { pose: 'happy' });
      } })).concat([{ label: T('Keep them', 'রেখে দিন'), run: () => say(T('Okay, nothing changed. 👍', 'ঠিক আছে, কিছু বদলাইনি। 👍'), { fast: true }) }]));
  }
  /* ---- sign-off decisions (the same signoff_decide the 🔔 bell uses) ---- */
  const soPending = () => (typeof orders !== 'undefined' && Array.isArray(orders.so) ? orders.so : [])
    .filter(x => x.kind === 'done' && x.decision === 'pending' && x.signoff_enroll === (cloudObj().me || {}).enroll);
  const soWho = x => has('nameOfEnroll') ? nameOfEnroll(x.owner_enroll) : x.owner_enroll;
  const soAct = x => String(x.activity || T('(untitled)', '(শিরোনামহীন)'));
  const NO_UNDO = () => `<p class="m-muted">${T('A decision can\'t be undone here once saved.', 'সিদ্ধান্ত একবার সেভ হলে এখান থেকে ফেরানো যাবে না।')}</p>`;
  function soReady() {
    if (needsSignIn() || !signedIn()) { say(T('Please sign in first. 🔐', 'আগে সাইন ইন করুন। 🔐'), { pose: 'concern' }); return false; }
    if (guest()) { say(T('Guests don\'t review sign-offs. 🙂', 'অতিথিরা সাইন-অফ রিভিউ করেন না। 🙂'), { pose: 'concern' }); return false; }
    return true;
  }
  async function showSignoffs(all) {
    if (!soReady()) return;
    if (has('ordersLoad')) { try { await ordersLoad(false); } catch (e) { /* show what is loaded */ } }
    const l = soPending();
    if (!l.length) return say(T('✅ No sign-offs are waiting for you.', '✅ আপনার জন্য কোনো সাইন-অফ অপেক্ষায় নেই।'), { pose: 'happy' });
    const row = x => `<li><b>${escH(soWho(x))}</b> — ${escH(soAct(x))}${x.occ_date ? ' · ' + escH(fmtD(x.occ_date)) : ''}${x.evidence && /^https?:\/\//i.test(x.evidence) ? ` · <a href="${escH(x.evidence)}" target="_blank" rel="noopener">${T('evidence', 'এভিডেন্স')}</a>` : ` · <span class="m-muted">${T('no evidence link', 'এভিডেন্স লিংক নেই')}</span>`}${x.note ? `<br><span class="m-muted">“${escH(String(x.note).slice(0, 160))}”</span>` : ''}</li>`;
    if (all) {
      return actCard(`<p>✍️ ${T(`Approve all <b>${l.length}</b> sign-offs waiting for you?`, `অপেক্ষায় থাকা <b>${l.length}</b>টি সাইন-অফ সব অনুমোদন করব?`)}</p><ul>${l.slice(0, 30).map(row).join('')}</ul>${l.length > 30 ? `<p class="m-muted">${T(`…and ${l.length - 30} more.`, `…আরও ${l.length - 30}টি।`)}</p>` : ''}${NO_UNDO()}`,
        [{ label: T(`✅ Approve all ${l.length}`, `✅ সব ${l.length}টি অনুমোদন`), cls: 'solid', run: () => soDecide(l.map(x => x.id), 'approved', null, l) }, { label: T('Cancel', 'বাতিল'), run: () => say(T('Okay, nothing decided. 👍', 'ঠিক আছে, কোনো সিদ্ধান্ত নিইনি। 👍'), { fast: true }) }]);
    }
    const shown = l.slice(0, 5), chips = [];
    shown.forEach(x => {
      const a = soAct(x).slice(0, 30);
      chips.push({ label: T('✅ Approve · ', '✅ অনুমোদন · ') + a, run: () => soDecide([x.id], 'approved', null, [x]) });
      chips.push({ label: T('↩️ Revision · ', '↩️ সংশোধন · ') + a, run: () => soNote(x, 'revision') });
      chips.push({ label: T('❌ Reject · ', '❌ বাতিল · ') + a, run: () => soNote(x, 'rejected') });
    });
    if (l.length > 1) chips.push({ label: T(`✅ Approve all ${l.length}`, `✅ সব ${l.length}টি অনুমোদন`), run: () => showSignoffs(true) });
    actCard(`<p>✍️ ${T(`<b>${l.length}</b> sign-off${l.length === 1 ? '' : 's'} waiting for you:`, `আপনার জন্য <b>${l.length}</b>টি সাইন-অফ অপেক্ষায়:`)}</p><ul>${shown.map(row).join('')}</ul>${l.length > 5 ? `<p class="m-muted">${T(`${l.length - 5} more — say <i>approve all sign-offs</i> or open the 🔔 bell.`, `আরও ${l.length - 5}টি — বলুন <i>approve all sign-offs</i> বা 🔔 বেল খুলুন।`)}</p>` : ''}${NO_UNDO()}`, chips);
  }
  function soNote(x, decision) {
    if (!soReady()) return;
    const rev = decision === 'revision';
    S.flow = { name: 'so-note', data: { x, decision }, step: 'note', handle: soNoteHandle };
    say((rev ? T(`What needs to change in <b>${escH(soAct(x))}</b>? ${escH(soWho(x))} will see your note and resubmit.`, `<b>${escH(soAct(x))}</b>-এ কী বদলাতে হবে? ${escH(soWho(x))} আপনার নোট দেখে আবার জমা দেবেন।`)
      : T(`Why reject <b>${escH(soAct(x))}</b>? (a short reason)`, `<b>${escH(soAct(x))}</b> কেন বাতিল? (সংক্ষেপে কারণ)`)) + T(' (Type <i>cancel</i> to stop.)', ' (থামাতে <i>cancel</i> লিখুন।)'), { pose: 'think', noFb: true });
  }
  function soNoteHandle(text) {
    const f = S.flow, d = f.data, note = String(text).trim();
    if (note.length < 2) return say(T('Please write a short note.', 'ছোট একটা নোট লিখুন।'), { hold: 0 });
    S.flow = null;
    const rev = d.decision === 'revision';
    actCard(`<p>${rev ? T(`↩️ Send <b>${escH(soAct(d.x))}</b> back to ${escH(soWho(d.x))} for revision, with:`, `↩️ <b>${escH(soAct(d.x))}</b> সংশোধনের জন্য ${escH(soWho(d.x))}-কে ফেরত পাঠাব, এই নোটসহ:`) : T(`❌ Reject <b>${escH(soAct(d.x))}</b> from ${escH(soWho(d.x))}, with:`, `❌ ${escH(soWho(d.x))}-এর <b>${escH(soAct(d.x))}</b> বাতিল করব, এই কারণে:`)}</p><p>“${escH(note.slice(0, 1000))}”</p>${NO_UNDO()}`,
      [{ label: rev ? T('↩️ Send back', '↩️ ফেরত পাঠান') : T('❌ Reject', '❌ বাতিল করুন'), cls: 'solid', run: () => soDecide([d.x.id], d.decision, note.slice(0, 1000), [d.x]) }, { label: T('Cancel', 'বাতিল'), run: () => say(T('Okay, nothing decided. 👍', 'ঠিক আছে, কোনো সিদ্ধান্ত নিইনি। 👍'), { fast: true }) }]);
  }
  async function soDecide(ids, decision, note, rows) {
    if (!soReady()) return;
    let r;
    try { r = await cloudObj().sb.rpc('signoff_decide', { p_ids: ids, p_decision: decision, p_note: note || null, p_fields: null }); } catch (e) { r = { error: e }; }
    if (r.error) return say(T('Not saved: ', 'সেভ হয়নি: ') + escH(r.error.message || r.error), { pose: 'concern' });
    if (has('ordersLoad')) { try { await ordersLoad(false); } catch (e) { /* the bell reloads later */ } }
    const n = +r.data || 0;
    if (!n) return say(T('Nothing changed — it was already decided, or it is no longer yours to review.', 'কিছু বদলায়নি — আগেই সিদ্ধান্ত হয়েছে, অথবা এটা আর আপনার রিভিউয়ের নয়।'), { pose: 'concern' });
    const word = { approved: T('approved', 'অনুমোদিত'), revision: T('sent back for revision', 'সংশোধনে ফেরত'), rejected: T('rejected', 'বাতিল') }[decision];
    const one = rows && rows.length === 1 ? ` — <b>${escH(soAct(rows[0]))}</b> (${escH(soWho(rows[0]))})` : '';
    const left = soPending().length;
    say(T(`✅ ${n} ${n === 1 ? 'sign-off' : 'sign-offs'} ${word}${one}.`, `✅ ${n}টি সাইন-অফ ${word}${one}।`) + (left ? ' ' + T(`${left} still waiting.`, `আরও ${left}টি অপেক্ষায়।`) : ''),
      { pose: 'happy', chips: left ? [{ label: T('✍️ Next sign-off', '✍️ পরের সাইন-অফ'), run: () => showSignoffs(false) }] : [] });
  }
  /* ---- KPI report approvals (kpi_queue / kpi_approval_decide, as the My KPIs page) ---- */
  function kpiReady() {
    if (needsSignIn() || !signedIn()) { say(T('Please sign in first. 🔐', 'আগে সাইন ইন করুন। 🔐'), { pose: 'concern' }); return false; }
    if (guest()) { say(T('Guests have no KPI approvals. 🙂', 'অতিথিদের KPI অনুমোদন নেই। 🙂'), { pose: 'concern' }); return false; }
    return true;
  }
  const kpiReload = () => { if (window.KPIM) { if (KPIM.team) KPIM.team.rows = null; if (KPIM.ms) KPIM.ms.loaded = false; } };
  async function showKpiQueue() {
    if (!kpiReady()) return;
    const me = (cloudObj().me || {}).enroll;
    let r;
    try { r = await cloudObj().sb.rpc('kpi_queue'); } catch (e) { r = { error: e }; }
    if (r.error) return say(T('I couldn\'t load the KPI approvals: ', 'KPI অনুমোদন লোড করতে পারিনি: ') + escH(r.error.message || r.error), { pose: 'concern' });
    const rows = (r.data || []).filter(x => x.status === 'submitted' && x.enroll !== me);
    if (!rows.length) return say(T('✅ No KPI reports are waiting for your approval.', '✅ আপনার অনুমোদনের জন্য কোনো KPI রিপোর্ট অপেক্ষায় নেই।'), { pose: 'happy' });
    const groups = [];
    rows.forEach(x => { const k = x.enroll + '|' + String(x.month).slice(0, 7); let g = groups.find(y => y.k === k); if (!g) { g = { k, enroll: x.enroll, name: x.emp_name || (has('nameOfEnroll') ? nameOfEnroll(x.enroll) : x.enroll), month: String(x.month).slice(0, 7), rows: [] }; groups.push(g); } g.rows.push(x); });
    const multi = e => groups.filter(g => g.enroll === e).length > 1;
    const shown = groups.slice(0, 6), chips = [];
    shown.forEach(g => {
      const tag = escH(g.name) + (multi(g.enroll) ? ' · ' + monLabel(g.month) : '');
      chips.push({ label: T(`✅ Approve ${g.rows.length} · `, `✅ ${g.rows.length}টি অনুমোদন · `) + tag, run: () => kpiDecide(g, 'approved', null) });
      chips.push({ label: T('↩️ Send back · ', '↩️ ফেরত · ') + tag, run: () => kpiNote(g) });
    });
    const line = x => `${escH(x.kpi_name || x.kpi_code)}: <b>${escH(x.actual)}</b>${x.target ? ' / ' + escH(x.target) : ''}${x.unit ? ' ' + escH(x.unit) : ''}`;
    actCard(`<p>🎯 ${T(`<b>${rows.length}</b> KPI line${rows.length === 1 ? '' : 's'} waiting for your approval:`, `আপনার অনুমোদনের জন্য <b>${rows.length}</b>টি KPI লাইন অপেক্ষায়:`)}</p><ul>${shown.map(g => `<li><b>${escH(g.name)}</b> · ${escH(monLabel(g.month))}<br><span class="m-muted">${g.rows.slice(0, 6).map(line).join(' · ')}${g.rows.length > 6 ? ' …' : ''}</span></li>`).join('')}</ul>${groups.length > 6 ? `<p class="m-muted">${T(`${groups.length - 6} more people — open My KPIs.`, `আরও ${groups.length - 6} জন — My KPIs খুলুন।`)}</p>` : ''}${NO_UNDO()}`, chips);
  }
  function kpiNote(g) {
    if (!kpiReady()) return;
    S.flow = { name: 'kpi-note', data: g, step: 'note', handle: text => {
      const note = String(text).trim();
      if (note.length < 2) return say(T('Please write what needs to change.', 'কী বদলাতে হবে লিখুন।'), { hold: 0 });
      S.flow = null;
      actCard(`<p>${T(`↩️ Send <b>${escH(g.name)}</b>'s ${escH(monLabel(g.month))} KPI report (${g.rows.length} line${g.rows.length === 1 ? '' : 's'}) back, with:`, `↩️ <b>${escH(g.name)}</b>-এর ${escH(monLabel(g.month))}-এর KPI রিপোর্ট (${g.rows.length}টি লাইন) ফেরত পাঠাব, এই নোটসহ:`)}</p><p>“${escH(note.slice(0, 1000))}”</p>${NO_UNDO()}`,
        [{ label: T('↩️ Send back', '↩️ ফেরত পাঠান'), cls: 'solid', run: () => kpiDecide(g, 'revision', note.slice(0, 1000)) }, { label: T('Cancel', 'বাতিল'), run: () => say(T('Okay, nothing decided. 👍', 'ঠিক আছে, কোনো সিদ্ধান্ত নিইনি। 👍'), { fast: true }) }]);
    } };
    say(T(`What needs to change in <b>${escH(g.name)}</b>'s KPI report? (Type <i>cancel</i> to stop.)`, `<b>${escH(g.name)}</b>-এর KPI রিপোর্টে কী বদলাতে হবে? (থামাতে <i>cancel</i> লিখুন।)`), { pose: 'think', noFb: true });
  }
  async function kpiDecide(g, decision, note) {
    if (!kpiReady()) return;
    let r;
    try { r = await cloudObj().sb.rpc('kpi_approval_decide', { p_ids: g.rows.map(x => x.id), p_decision: decision, p_note: note || null }); } catch (e) { r = { error: e }; }
    if (r.error) return say(T('Not saved: ', 'সেভ হয়নি: ') + escH(r.error.message || r.error), { pose: 'concern' });
    kpiReload();
    const n = +r.data || 0;
    if (!n) return say(T('Nothing changed — these were already decided, or are no longer yours to approve.', 'কিছু বদলায়নি — আগেই সিদ্ধান্ত হয়েছে, অথবা এগুলো আর আপনার অনুমোদনের নয়।'), { pose: 'concern' });
    say(decision === 'approved' ? T(`✅ Approved ${n} KPI line${n === 1 ? '' : 's'} for <b>${escH(g.name)}</b> (${escH(monLabel(g.month))}).`, `✅ <b>${escH(g.name)}</b>-এর ${escH(monLabel(g.month))}-এর ${n}টি KPI লাইন অনুমোদিত।`)
      : T(`↩️ Sent <b>${escH(g.name)}</b>'s KPI report back for correction.`, `↩️ <b>${escH(g.name)}</b>-এর KPI রিপোর্ট সংশোধনের জন্য ফেরত পাঠানো হয়েছে।`), { pose: 'happy', chips: [{ label: T('🎯 More KPI approvals', '🎯 আরও KPI অনুমোদন'), run: () => showKpiQueue() }] });
  }

  /* ---- rate a team member (supervisors and the CBDO) ---- */
  const RATE_PTS = [['quality', 'Quality of work', 'কাজের মান'], ['ownership', 'Ownership and reliability', 'দায়িত্ব ও নির্ভরযোগ্যতা'], ['collaboration', 'Working with others', 'অন্যদের সাথে কাজ'],
    ['communication', 'Communication', 'যোগাযোগ'], ['initiative', 'Initiative and improvement', 'উদ্যোগ ও উন্নতি']];
  const nmKey = x => String(x || '').split(' (')[0].toLowerCase().replace(/[^a-z\u0980-\u09ff]/g, '');
  const isCbdo = () => ((cloudObj() || {}).me || {}).function_key === 'cbdo';
  const reportsToMe = e => !!e && nmKey(e.supervisor) !== '' && nmKey(e.supervisor) === nmKey((cloudObj().me || {}).name);
  function canRate(e) { return !!e && e.enroll !== (cloudObj().me || {}).enroll && (reportsToMe(e) || isCbdo()); }
  const rateMonth = last => { const d = parseD(today()); const m = new Date(d.getFullYear(), d.getMonth() - (last ? 1 : 0), 1); return m.getFullYear() + '-' + pad(m.getMonth() + 1); };
  /* the people whose name contains every word typed */
  function rosterMatch(q) {
    const qw = norm(q).trim().split(' ').filter(w => w.length >= 2);
    if (!qw.length) return [];
    const ros = ((cloudObj() || {}).roster || []).filter(e => e.active !== false && String(e.enroll).indexOf('guest:') !== 0);
    const hit = ros.filter(e => { const nt = norm(e.name).trim().split(' '); return qw.every(w => nt.some(n => n === w || (w.length >= 3 && n.indexOf(w) === 0))); });
    const exact = hit.filter(e => norm(e.name).trim() === qw.join(' '));
    return exact.length === 1 ? exact : hit;
  }
  function parseRate(t, orig) {
    const o = String(orig || '').trim();
    if (!/^ (please |pls )?rate\b/.test(t) && !/^(রেট|রেটিং)/.test(o)) return null;
    if (/^ (please |pls )?rate( (my )?(team|staff|people))? $/.test(t) || /^(রেটিং|রেট)( দাও| করো)?$/.test(o)) return { team: true };
    let body = o.replace(/^(please\s+|pls\s+)?(rate|score)\s+/i, '').replace(/^(রেটিং দাও|রেটিং|রেট করো|রেট)\s*/, '');
    let note = '';
    const nm = /\bnote[:\s]+(.+)$/i.exec(body); if (nm) { note = nm[1].trim().slice(0, 1000); body = body.slice(0, nm.index); }
    const last = /\b(for )?(last|previous) month\b|গত মাস/i.test(body);
    body = body.replace(/\b(for )?(last|previous|this) month\b|গত মাসের?|এই মাসের?/ig, ' ');
    body = enDigitsA(body);
    const sm = /((?:[\s,]+[1-5]){5})\s*$/.exec(' ' + body);
    const scores = sm ? sm[1].trim().split(/[\s,]+/).map(Number) : null;
    if (sm) body = (' ' + body).slice(0, sm.index);
    const who = body.replace(/\b(for|my|team member|member)\b/ig, ' ').replace(/\s+/g, ' ').trim();
    if (/^(my team|team|everyone|all)?$/i.test(who)) return { team: true };
    return { who, scores, month: rateMonth(last), note };
  }
  const enDigitsA = s => String(s).replace(/[০-৯]/g, d => String(BN_DIG.indexOf(d)));
  function rateReady() {
    if (needsSignIn() || !signedIn()) { say(T('Please sign in first. 🔐', 'আগে সাইন ইন করুন। 🔐'), { pose: 'concern' }); return false; }
    if (guest()) { say(T('Guests can\'t rate anyone. 🙂', 'অতিথিরা কাউকে রেটিং দিতে পারেন না। 🙂'), { pose: 'concern' }); return false; }
    return true;
  }
  const NOT_RATER = () => T('Rating a team member is for their <b>supervisor</b> and the <b>CBDO</b>. 🔒', 'টিম মেম্বারকে রেটিং দেন তাঁর <b>সুপারভাইজার</b> ও <b>CBDO</b>। 🔒');
  function startRate(p) {
    if (!rateReady()) return;
    const ros = ((cloudObj() || {}).roster || []);
    if (p.team) {
      const mine = ros.filter(e => e.active !== false && reportsToMe(e) && e.enroll !== cloudObj().me.enroll);
      if (!mine.length) return say(isCbdo() ? T('Who should I rate? e.g. <i>rate Rahim 4 4 5 3 4</i> (quality, ownership, working with others, communication, initiative).', 'কাকে রেটিং দেব? যেমন <i>rate Rahim 4 4 5 3 4</i>।') : NOT_RATER(), { pose: 'think' });
      return actCard(`<p>${T('Who should I rate? The five scores are quality, ownership, working with others, communication and initiative, each 1–5.', 'কাকে রেটিং দেব? পাঁচটি স্কোর: কাজের মান, দায়িত্ব, অন্যদের সাথে কাজ, যোগাযোগ, উদ্যোগ — প্রতিটি ১–৫।')}</p>`,
        mine.slice(0, 10).map(e => ({ label: '⭐ ' + e.name, run: () => rateFor(e, { scores: null, month: rateMonth(false), note: '' }) })));
    }
    if (!p.who) return say(T('Who should I rate? e.g. <i>rate Rahim 4 4 5 3 4</i>.', 'কাকে রেটিং দেব? যেমন <i>rate Rahim 4 4 5 3 4</i>।'), { pose: 'think' });
    const me = cloudObj().me || {};
    if (nmKey(p.who) === nmKey(me.name) || rosterMatch(p.who).some(e => e.enroll === me.enroll) && rosterMatch(p.who).length === 1) return say(T('You can\'t rate yourself. 🙂', 'নিজেকে রেটিং দেওয়া যায় না। 🙂'), { pose: 'concern' });
    const hits = rosterMatch(p.who).filter(e => e.enroll !== me.enroll);
    if (!hits.length) return say(T(`I couldn't find anyone called “${escH(p.who)}” on the team list.`, `টিম তালিকায় “${escH(p.who)}” নামে কাউকে পাইনি।`), { pose: 'concern' });
    if (hits.length > 1) return actCard(`<p>${T('Which one?', 'কোনজন?')}</p>`, hits.slice(0, 6).map(e => ({ label: e.name + (e.designation ? ' · ' + String(e.designation).slice(0, 24) : ''), run: () => rateFor(e, p) })));
    rateFor(hits[0], p);
  }
  function rateFor(e, p) {
    if (!rateReady()) return;
    if (!canRate(e)) return say(NOT_RATER(), { pose: 'concern' });
    const d = { e, scores: (p.scores || []).slice(), month: p.month, note: p.note || '' };
    if (d.scores.length === 5) return rateCard(d);
    d.scores = [];
    S.flow = { name: 'rate', data: d, step: 0, handle: rateHandle };
    rateAsk();
  }
  function rateAsk() {
    const f = S.flow, d = f.data, pt = RATE_PTS[d.scores.length];
    say(T(`<b>${escH(pt[1])}</b> for ${escH(d.e.name)}? (1 weak – 5 excellent; type <i>cancel</i> to stop)`, `${escH(d.e.name)}-এর <b>${escH(pt[2])}</b>? (১ দুর্বল – ৫ চমৎকার; থামাতে <i>cancel</i>)`), { pose: 'think', noFb: true, hold: 0, chips: [1, 2, 3, 4, 5].map(n => ({ label: String(n), run: () => rateHandle(String(n)) })) });
  }
  function rateHandle(text) {
    const f = S.flow; if (!f || f.name !== 'rate') return;
    const d = f.data, v = /^\s*([1-5])\s*$/.exec(enDigitsA(text));
    if (!v) return say(T('Please give a number from 1 to 5.', '১ থেকে ৫-এর মধ্যে একটা সংখ্যা দিন।'), { hold: 0 });
    d.scores.push(+v[1]);
    if (d.scores.length < 5) return rateAsk();
    S.flow = null;
    rateCard(d);
  }
  async function rateCard(d) {
    let prev = null;
    try { const r = await cloudObj().sb.from('kpi_assessments').select('*').eq('enroll', d.e.enroll).eq('month', d.month + '-01'); prev = (r && r.data && r.data[0]) || null; } catch (e) { prev = null; }
    const avg = d.scores.reduce((a, b) => a + b, 0) / 5;
    const me = (cloudObj().me || {}).enroll;
    const rep = prev ? `<p class="m-muted">${prev.rated_by && prev.rated_by !== me
      ? T(`This replaces ${(prev.score * 5).toFixed(1)} from ${escH(has('nameOfEnroll') ? nameOfEnroll(prev.rated_by) : prev.rated_by)}${prev.rated_at ? ', ' + escH(fmtD(String(prev.rated_at).slice(0, 10))) : ''}.`, `এটা ${escH(has('nameOfEnroll') ? nameOfEnroll(prev.rated_by) : prev.rated_by)}-এর দেওয়া ${(prev.score * 5).toFixed(1)}-এর জায়গায় বসবে।`)
      : T(`This replaces your earlier ${(prev.score * 5).toFixed(1)}.`, `এটা আপনার আগের ${(prev.score * 5).toFixed(1)}-এর জায়গায় বসবে।`)}</p>` : '';
    actCard(`<p>⭐ ${T(`Rating for <b>${escH(d.e.name)}</b> — ${escH(monLabel(d.month))}`, `<b>${escH(d.e.name)}</b>-এর রেটিং — ${escH(monLabel(d.month))}`)}</p><ul>${RATE_PTS.map((pt, i) => `<li>${escH(T(pt[1], pt[2]))}: ${d.scores[i]}</li>`).join('')}</ul><p>${T(`Average <b>${avg.toFixed(1)}</b> of 5 (15% of the monthly score).`, `গড় <b>${avg.toFixed(1)}</b> / ৫ (মাসিক স্কোরের ১৫%)।`)}</p>${d.note ? `<p>${T('Note', 'নোট')}: “${escH(d.note)}”</p>` : ''}${rep}`,
      [{ label: T('💾 Save', '💾 সেভ করুন'), cls: 'solid', run: () => saveRate(d) }, { label: T('Cancel', 'বাতিল'), run: () => say(T('Okay, not saved. 👍', 'ঠিক আছে, সেভ করিনি। 👍'), { fast: true }) }]);
  }
  async function saveRate(d) {
    if (!rateReady()) return;
    const ratings = {}; RATE_PTS.forEach((pt, i) => { ratings[pt[0]] = d.scores[i]; });
    let r;
    try { r = await cloudObj().sb.rpc('kpi_assessment_save', { p_enroll: d.e.enroll, p_month: d.month + '-01', p_ratings: ratings, p_note: d.note || null }); } catch (e) { r = { error: e }; }
    if (r.error) {
      const msg = String(r.error.message || r.error);
      return say(T('Not saved: ', 'সেভ হয়নি: ') + escH(msg) + (/supervisor can rate/i.test(msg) && isCbdo() ? '<br>' + T('The System Admin needs to run <code>supabase/kpi_assessments_cbdo.sql</code> once so the CBDO can rate anyone.', 'CBDO যেন যে কাউকে রেটিং দিতে পারেন, সে জন্য সিস্টেম অ্যাডমিনকে একবার <code>supabase/kpi_assessments_cbdo.sql</code> চালাতে হবে।') : ''), { pose: 'concern' });
    }
    kpiReload();
    say(T(`✅ Saved: <b>${escH(d.e.name)}</b> rated ${(d.scores.reduce((a, b) => a + b, 0) / 5).toFixed(1)} of 5 for ${escH(monLabel(d.month))}. You can change it until the month is locked.`, `✅ সেভ হয়েছে: ${escH(monLabel(d.month))}-এ <b>${escH(d.e.name)}</b>-এর রেটিং ${(d.scores.reduce((a, b) => a + b, 0) / 5).toFixed(1)} / ৫। মাস লক হওয়া পর্যন্ত বদলাতে পারবেন।`), { pose: 'happy' });
  }
  /* ---- bulk: mark done / start / move many calendar items at once ---- */
  const BULK_FILL = new Set(['all', 'every', 'everything', 'my', 'the', 'of', 'todays', 'today', 'tasks', 'task', 'activities', 'activity', 'items', 'overdue', 'late', 'pending', 'open',
    'as', 'done', 'complete', 'completed', 'for', 'to', 'in', 'progress', 'remaining', 'rest', 'left', 'from', 'that', 'are', 'still', 'and', 'work', 'stuff', 'things', 'on']);
  const BULK_DAY = /\b(day after tomorrow|today|tomorrow|yesterday|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/;
  const isOnce = c => (c.frequency || 'once') === 'once' && c.timeline !== 'range';
  const ownCal = () => { const cl = cloudObj(); return !!(cl && cl.me && cl.viewing === cl.me.name); };
  const soOf = c => (ownCal() && has('signoffPerson')) ? signoffPerson(c) : null;
  const hasEv = c => (has('evidLink') ? evidLink(c.evidence) : /https?:\/\/\S+/i.test(String(c.evidence || ''))) || !!c.noEvidence;
  /* scope: 'today' | 'overdue' | 'day' (with day); words: what is left of the message after the filler words */
  function bulkPool(scope, words, action, day) {
    let pool = scope === 'overdue' ? overduePool() : scope === 'day' ? occ(day).map(c => ({ c, ds: day })) : todayPool();
    const w = String(words || '').trim();
    if (w) { const hits = findTasks(w, pool); pool = hits.map(h => ({ c: h.c, ds: h.ds })); }
    return pool.filter(o => st(o.c, o.ds) !== 'done').filter(o => action !== 'start' || st(o.c, o.ds) !== 'in_progress').map(o => {
      const so = soOf(o.c), ev = hasEv(o.c);
      let why = '';
      if (o.c.mlr) why = 'mlr';
      else if (action === 'move' && !isOnce(o.c)) why = 'repeats';
      else if (action === 'done' && so && !ev) why = 'needs evidence';
      return { c: o.c, ds: o.ds, so, ev, why };
    });
  }
  function parseBulk(t) {
    /* "move Friday's work to Sunday" = "move all of Friday's work to Sunday" */
    t = t.replace(/^( (?:please |pls )?(?:mark|set|tick off|tick|check off|close|complete|finish|start|begin|move|reschedule|shift|postpone|push) )(?:the )?((?:today|tomorrow|yesterday|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s )/, '$1all $2');
    let m = /^ (?:please |pls )?(?:mark|set|tick off|tick|check off|close|complete|finish) (?:all|every|everything)\b(.*?)(?: as)?(?: done| complete| completed| finished)? $/.exec(t);
    let action = m ? 'done' : '';
    if (!m) { m = /^ (?:please |pls )?(?:start|begin) (?:all|every|everything)\b(.*?) $/.exec(t); if (m) action = 'start'; }
    let when = '';
    if (!m) {
      m = /^ (?:please |pls )?(?:move|reschedule|shift|postpone|push) (?:all|every|everything)\b(.*?) (?:to|till|until|on) (.+?) $/.exec(t);
      if (m) { action = 'move'; when = m[2]; }
    }
    if (!m || ACT_Q.test(t)) return null;
    if (action === 'done' && !/\b(done|complete|completed|finished)\b/.test(t) && !/^ (please |pls )?(complete|finish)\b/.test(t)) return null;
    const rest = m[1];
    let scope = /\b(overdue|late|missed|past)\b/.test(rest) ? 'overdue' : 'today', day = '';
    const dm = BULK_DAY.exec(rest);
    if (scope === 'today' && dm && dm[1] !== 'today') {
      day = dm[1] === 'day after tomorrow' ? addDays(today(), 2) : parseDateQ(' ' + dm[1] + ' ');
      if (day) scope = 'day';
    }
    const words = rest.replace(/\bday after tomorrow\b/g, ' ').split(' ').filter(x => x && !BULK_FILL.has(x) && !/^(overdue|late|missed|past|s)$/.test(x) && !BULK_DAY.test(x)).join(' ');
    return { action, scope, words, when, day };
  }
  function startBulk(p) {
    if (!writable()) return;
    let to = '';
    if (p.action === 'move') {
      to = parseDateQ(' ' + p.when + ' ');
      if (to) to = futureYear(to, /\d{4}/.test(p.when) || !/\d/.test(p.when));
      if (to && to < today()) return say(T(`${escH(fmtD(to))} is already past — choose today or a later day.`, `${escH(fmtD(to))} পেরিয়ে গেছে — আজ বা পরের কোনো দিন বলুন।`), { pose: 'concern' });
      if (!to) return say(T(`Which day should they move to? I couldn't read “${escH(p.when)}”. Try <i>tomorrow</i> or <i>next Monday</i>.`, `কোন দিনে সরাব? “${escH(p.when)}” বুঝিনি। যেমন <i>tomorrow</i>।`), { pose: 'concern' }); }
    const rows = bulkPool(p.scope, p.words, p.action, p.day);
    const where = p.scope === 'overdue' ? T('overdue', 'বাকি পড়া') : p.scope === 'day' ? T('on ' + fmtD(p.day), fmtD(p.day) + '-এর') : T('today', 'আজকের');
    if (!rows.length) return say(p.words ? T(`I found nothing ${where} matching “${escH(p.words)}”.`, `“${escH(p.words)}”-এর সাথে মেলে এমন ${where} কোনো কাজ পাইনি।`)
      : T(`There's nothing ${p.scope === 'overdue' ? 'overdue' : p.scope === 'day' ? 'open on ' + escH(fmtD(p.day)) : 'open today'} to ${p.action === 'move' ? 'move' : p.action === 'start' ? 'start' : 'mark done'}. 🙂`, `${where} এমন কোনো কাজ নেই। 🙂`), { pose: 'happy' });
    const id = 'b' + Date.now().toString(36);
    const WHY = { mlr: T('Marketing Led Revenue — use its own page', 'মার্কেটিং লেড রেভিনিউ — নিজস্ব পেজে করুন'), repeats: T('repeats — move one day of it in the Calendar', 'নিয়মিত কাজ — ক্যালেন্ডারে একদিন সরান'), 'needs evidence': T('needs evidence first — mark it done on its own', 'আগে এভিডেন্স লাগবে — আলাদা করে ডান করুন') };
    const shown = rows.slice(0, 30);
    const li = shown.map((r, i) => `<li><label><input type="checkbox" data-act-i="${i}"${r.why ? ' disabled' : ' checked'}> ${escH(r.c.activity)}${r.ds !== today() || p.scope === 'overdue' ? ' · ' + escH(fmtD(r.ds)) : ''}${r.so && !r.why ? ` <span class="m-muted">· ${T('sign-off', 'সাইন-অফ')}: ${escH(r.so.name)}</span>` : ''}${r.why ? ` <span class="m-muted">— ${WHY[r.why]}</span>` : ''}</label></li>`).join('');
    const can = shown.filter(r => !r.why).length;
    const head = p.action === 'move' ? T(`Move these to <b>${escH(dayName(to))}, ${escH(fmtD(to))}</b>?`, `এগুলো <b>${escH(fmtD(to))}</b>-এ সরাব?`)
      : p.action === 'start' ? T('Start these (in progress)?', 'এগুলো শুরু (চলমান) করব?') : T('Mark these done?', 'এগুলো ডান করব?');
    const verb = n => p.action === 'move' ? T(`📆 Move ${n}`, `📆 ${n}টি সরান`) : p.action === 'start' ? T(`🟡 Start ${n}`, `🟡 ${n}টি শুরু`) : T(`✅ Mark ${n} done`, `✅ ${n}টি ডান`);
    const soNote = shown.some(r => r.so && !r.why) ? `<p class="m-muted">${T('Items with a sign-off person are sent to them; that part can\'t be undone here.', 'সাইন-অফ ব্যক্তি থাকা কাজ তাঁর কাছে যাবে; সেটা এখান থেকে ফেরানো যাবে না।')}</p>` : '';
    actCard(`<p>${head}</p><ul data-act-list="${id}" style="list-style:none;padding-left:0">${li}</ul>${rows.length > 30 ? `<p class="m-muted">${T(`…and ${rows.length - 30} more — do the first 30, then ask again.`, `…আরও ${rows.length - 30}টি — প্রথম ৩০টি করে আবার বলুন।`)}</p>` : ''}${p.action === 'move' && !workingDay(to) ? `<p class="m-muted">${T('That isn\'t a working day.', 'ওই দিন কর্মদিবস নয়।')}</p>` : ''}${soNote}`,
      can ? [{ label: verb(can), cls: 'solid', run: () => runBulk(p, id, shown, to) }, { label: T('Cancel', 'বাতিল'), run: () => say(T('Okay, nothing changed. 👍', 'ঠিক আছে, কিছু বদলাইনি। 👍'), { fast: true }) }] : []);
  }
  async function runBulk(p, id, shown, to) {
    if (!writable()) return;
    const box = document.querySelectorAll(`[data-act-list="${id}"]`);
    const el = box[box.length - 1];
    const pick = el ? [...el.querySelectorAll('input[data-act-i]')].filter(i => i.checked && !i.disabled).map(i => shown[+i.dataset.actI]).filter(Boolean) : shown.filter(r => !r.why);
    if (!pick.length) return say(T('Nothing is ticked, so nothing changed.', 'কিছু টিক দেওয়া নেই, তাই কিছু বদলায়নি।'), { fast: true });
    const undo = [], sent = [], sends = [];
    try {
      pick.forEach(r => {
        const c = r.c;
        if (p.action === 'move') { if (c.mlr || !isOnce(c)) return; undo.push({ c, date: c.date }); c.date = to; return; }
        const val = p.action === 'start' ? 'in_progress' : 'done', prev = st(c, r.ds);
        if (prev === val || c.mlr) return;
        if (val === 'done' && r.so && !hasEv(c)) return;
        calSetStatus(c, r.ds, val);
        const date = isOnce(c) ? null : r.ds;
        if (r.so && has('signoffSend')) {
          const x = val === 'done' ? { status: 'done', date, evidence: c.evidence || '', note: c.noEvidence && !(has('evidLink') && evidLink(c.evidence)) ? 'No evidence to link.' : '' } : { status: val, date };
          sends.push(() => Promise.resolve(signoffSend(c, val === 'done' ? 'done' : 'status', x)).catch(() => false).then(ok => ({ r, prev, ok: !!ok })));
        } else undo.push({ c, ds: r.ds, prev });
      });
      persist();
    } catch (e) { return say(T('Sorry, I couldn\'t update all of them: ', 'দুঃখিত, সবগুলো বদলাতে পারিনি: ') + escH(e.message || e), { pose: 'concern' }); }
    const results = await Promise.all(sends.map(f => f()));
    const failed = results.filter(x => !x.ok);
    results.filter(x => x.ok).forEach(x => sent.push(x.r));
    if (failed.length) { failed.forEach(x => calSetStatus(x.r.c, x.r.ds, x.prev)); persist(); }
    const failTxt = failed.length ? `<p>⚠️ ${T(`Couldn't send ${failed.map(x => escH(x.r.c.activity)).join(', ')} for sign-off, so I put ${failed.length === 1 ? 'it' : 'them'} back as before. Try again, or mark ${failed.length === 1 ? 'it' : 'them'} in the Calendar.`, `${failed.map(x => escH(x.r.c.activity)).join(', ')} সাইন-অফে পাঠানো যায়নি, তাই আগের মতো রেখে দিয়েছি। আবার চেষ্টা করুন বা ক্যালেন্ডারে করুন।`)}</p>` : '';
    const n = undo.length + sent.length;
    const word = p.action === 'move' ? T(`📆 Moved ${plural(n, 'activity', 'activities')} to ${escH(fmtD(to))}.`, `📆 ${n}টি কাজ ${escH(fmtD(to))}-এ সরানো হয়েছে।`)
      : p.action === 'start' ? T(`🟡 Started ${plural(n, 'activity', 'activities')}.`, `🟡 ${n}টি কাজ শুরু হয়েছে।`) : T(`✅ Marked ${plural(n, 'activity', 'activities')} done.`, `✅ ${n}টি কাজ ডান হয়েছে।`);
    const byWho = {}; sent.forEach(r => { (byWho[r.so.name] = byWho[r.so.name] || []).push(r.c.activity); });
    const sentTxt = Object.keys(byWho).map(nm => T(`${byWho[nm].map(escH).join(', ')} — sent to <b>${escH(nm)}</b> for sign-off; this can't be undone here.`, `${byWho[nm].map(escH).join(', ')} — সাইন-অফের জন্য <b>${escH(nm)}</b>-এর কাছে গেছে; এটা এখান থেকে ফেরানো যাবে না।`)).join('<br>');
    say(`${n ? `<p>${word}</p>` : ''}${sentTxt ? `<p>${sentTxt}</p>` : ''}${failTxt}`, { pose: failed.length ? 'concern' : 'happy', chips: undo.length ? [{ label: T(`↩️ Undo${sent.length ? ' the other ' + undo.length : ''}`, '↩️ ফিরিয়ে দিন'), run: () => {
      if (!writable()) return;
      undo.forEach(u => { if (p.action === 'move') u.c.date = u.date; else calSetStatus(u.c, u.ds, u.prev); });
      persist();
      say(T(`↩️ Put back ${plural(undo.length, 'activity', 'activities')}.`, `↩️ ${undo.length}টি কাজ আগের মতো করা হয়েছে।`), { fast: true });
    } }] : [] });
  }
  /* "আজকের সব কাজ শেষ", "শুক্রবারের কাজ রবিবারে নাও" → the English bulk command, or '' */
  const BN_DAY_POS = { 'আজকের': 'todays', 'আগামীকালের': 'tomorrows', 'কালকের': 'tomorrows', 'গতকালের': 'yesterdays', 'রবিবারের': 'sundays', 'সোমবারের': 'mondays', 'মঙ্গলবারের': 'tuesdays',
    'বুধবারের': 'wednesdays', 'বৃহস্পতিবারের': 'thursdays', 'শুক্রবারের': 'fridays', 'শনিবারের': 'saturdays', 'বকেয়া': 'overdue', 'বাকি পড়া': 'overdue' };
  const BN_DAY_TO = { 'আগামীকাল': 'tomorrow', 'রবিবার': 'sunday', 'সোমবার': 'monday', 'মঙ্গলবার': 'tuesday', 'বুধবার': 'wednesday', 'বৃহস্পতিবার': 'thursday', 'শুক্রবার': 'friday', 'শনিবার': 'saturday' };
  function bnBulk(o) {
    if (!hasBn(o) || BN_Q.test(o)) return '';
    const m = /(আজকের|আগামীকালের|কালকের|গতকালের|(?:রবি|সোম|মঙ্গল|বুধ|বৃহস্পতি|শুক্র|শনি)বারের|বকেয়া|বাকি পড়া)?\s*(সব)?\s*কাজ/.exec(o);
    if (!m || (!m[1] && !m[2])) return '';
    const src = m[1] ? BN_DAY_POS[m[1]] : 'todays';
    const after = o.slice(m.index + m[0].length);
    const mv = /((?:রবি|সোম|মঙ্গল|বুধ|বৃহস্পতি|শুক্র|শনি)বার|আগামীকাল)(?:ে|এ)?\s*(?:নাও|নিয়ে যাও|সরাও|সরিয়ে দাও|সরিয়ে নাও|দাও|শিফট করো|পিছিয়ে দাও)/.exec(after);
    if (mv) return ` move all ${src} tasks to ${BN_DAY_TO[mv[1]]} `;
    if (/(শেষ|ডান|সম্পন্ন|হয়ে গেছে|হয়েছে)/.test(after)) return ` mark all ${src} tasks done `;
    if (/শুরু/.test(after)) return ` start all ${src} tasks `;
    return '';
  }
  function kbAct(q, orig) {
    const t = q.t, o = nfc(String(orig || q.text || ''));
    if (/^ (please |pls )?(cancel|withdraw|take back)\b.*\b(leave|ছুটি)\b/.test(t) || /ছুটি.*(বাতিল|ফিরিয়ে)/.test(o)) return () => cancelMine('lv');
    if (/^ (please |pls )?(cancel|withdraw|take back)\b.*\b(movement|tour|out ?station)\b/.test(t) || /(মুভমেন্ট|ট্যুর).*(বাতিল|ফিরিয়ে)/.test(o)) return () => cancelMine('mv');
    if (!hasBn(o) && ACT_HOWTO.test(t)) return null;   /* Bangla is checked on its own words (BN_Q): its translation turns "ছুটি চাই" into "how do i ask for leave" */
    const bk = parseBulk(t) || parseBulk(bnBulk(o));
    if (bk) return () => startBulk(bk);
    if (/\bkpi\b/.test(t) && /\b(approv\w*|queue|to review|waiting|pending)\b/.test(t) && !ACT_Q.test(t) && !/\b(my kpi report|submit)\b/.test(t) && !/\bmy kpis?\b(?! approvals)/.test(t)) return () => showKpiQueue();
    if (/kpi/i.test(o) && /অনুমোদন/.test(o) && !BN_Q.test(o)) return () => showKpiQueue();
    const rt = parseRate(t, o);
    if (rt && !ACT_Q.test(t)) return () => startRate(rt);
    const SO = /\b(sign ?-?offs?|signoffs?)\b/;
    const soWhoQ = /\b(person|people|who|whom|signs? off for)\b/.test(t);
    if (SO.test(t) && !ACT_Q.test(t) && !soWhoQ && /^ (please |pls )?(approve|accept) (all|every)\b/.test(t)) return () => showSignoffs(true);
    if (SO.test(t) && !ACT_Q.test(t) && !soWhoQ && /^ (please |pls )?(my|show( me)?( my)?|review( my)?|open( my)?|list( my)?|any|pending|waiting)\b|\b(waiting|pending|to review|for me)\b/.test(t) && !/\b(send|ask|request)\b/.test(t)) return () => showSignoffs(false);
    if (/সাইন ?-?অফ/.test(o) && !BN_Q.test(o) && !/(পারসন|ব্যক্তি|কারা)/.test(o)) return () => showSignoffs(/সব.*(অনুমোদন|approve)/.test(o));
    const mv = parseMovement(t, o);
    if (mv) return () => startMovement(mv);
    const lv = parseLeave(t, o);
    if (lv) return () => startLeave(lv);
    return null;
  }
  /* a 📊 button after every Google Sheet link on the page (ROMI links, evidence links…) */
  function sheetButtons() {
    const F = FILES(); if (!F) return;
    qsa('a[href*="docs.google.com/spreadsheets/d/"]:not([data-maya-sheet])').forEach(a => {
      a.dataset.mayaSheet = '1';
      if (a.closest('.maya-panel') || !F.sheetIdOf(a.href)) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'maya-sheet-btn'; b.textContent = '📊';
      b.title = 'Ask MAYA to analyse this sheet'; b.setAttribute('aria-label', 'Ask MAYA to analyse this sheet');
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openPanel(); addMe(T('📊 Analyse this sheet', '📊 এই শিটটা বিশ্লেষণ করো')); openFile(null, a.href); });
      a.insertAdjacentElement('afterend', b);
    });
  }
  function watchSheetLinks() {
    let tm = null;
    const run = () => { tm = null; try { sheetButtons(); } catch (e) { /* ignore */ } };
    run();
    if (typeof MutationObserver === 'undefined') return;
    new MutationObserver(() => { if (!tm) tm = setTimeout(run, 400); }).observe(document.body, { childList: true, subtree: true });
  }
  /* one progress line per file, updated in place, with a Stop chip */
  function fileProgress(msg) {
    S.progMsg = msg;
    if (S.progEl) { const t = S.progEl.querySelector('.maya-prog'); if (t) t.textContent = msg; return; }
    if (S.progWait) return;
    S.progWait = true;
    queue = queue.then(() => {
      S.progWait = false;
      if (!S.progOn) return;
      S.progEl = addBotNow(`<p>⏳ <span class="maya-prog">${escH(S.progMsg)}</span></p>`, [{ label: T('⏹ Stop', '⏹ থামান'), run: () => { const F = FILES(); if (F) F.cancel(); } }]);
      pose('think', 0);
    });
  }
  function progressDone(stopped) {
    S.progOn = false;
    const el = S.progEl; S.progEl = null;
    if (!el) return;
    const t = el.querySelector('.maya-prog'); if (t) t.textContent = stopped ? T('Stopped.', 'থামানো হয়েছে।') : T('Done.', 'শেষ।');
    const c = el.nextElementSibling; if (c && c.classList.contains('maya-chips')) c.classList.add('used');
  }

  /* =====================================================================
     6g. Daily brief — what needs attention: today, overdue, due soon,
         sign-offs and tasks waiting on you, and (admins) problem reports
     ===================================================================== */
  function dueSoon() {
    if (!has('calOccursOn')) return [];
    const out = []; let ds = today();
    for (let i = 0; i < 2; i++) {
      ds = nextWorking(ds);
      occ(ds).forEach(c => { if ((c.frequency || 'once') === 'once' && st(c, ds) !== 'done') out.push({ c, ds }); });
    }
    return out;
  }
  function inbox() {
    if (!signedIn() || guest() || !has('notifCounts')) return { orders: 0, so: 0, mine: 0, meet: 0, evid: 0 };
    try { const n = notifCounts(); return { orders: n.orders || 0, so: n.so || 0, mine: n.mine || 0, meet: n.meet || 0, evid: n.evid || 0 }; } catch (e) { return { orders: 0, so: 0, mine: 0, meet: 0, evid: 0 }; }
  }
  function attention() {
    let todayOpen = 0, overdue = 0, soon = [];
    try { if (has('calOccursOn') && calList().length && !needsSignIn()) { todayOpen = todayOpenCount(); overdue = overdueList().length; soon = dueSoon(); } } catch (e) { /* calendar not ready */ }
    const ib = inbox();
    const rep = S.repNews || 0;
    return { todayOpen, overdue, soon, ib, rep, total: todayOpen + overdue + soon.length + ib.orders + ib.so + ib.mine + ib.meet + ib.evid + rep };
  }
  function refreshAttention() {
    const a = attention();
    S.attn = a.total; updateBadge();
    if (elLaunch) elLaunch.title = a.total ? 'MAYA: ' + plural(a.total, 'thing') + ' need your attention' : 'Ask MAYA';
    return a;
  }
  async function showBrief() {
    if (needsSignIn()) return say('Please sign in first, then I can brief you. 🔐', { pose: 'concern' });
    const a = refreshAttention(), k = await adminOpenCount(), ds = today(), rows = [], chips = [];
    if (workingDay(ds)) { rows.push(a.todayOpen ? T(`📅 <b>${plural(a.todayOpen, 'task')}</b> still open today`, `📅 আজ <b>${nB(a.todayOpen, 'কাজ')}</b> এখনো বাকি`) : T('📅 Today\'s tasks are all done ✅', '📅 আজকের সব কাজ শেষ ✅')); if (a.todayOpen) chips.push({ label: T('📅 Today', '📅 আজ'), run: showToday }); }
    else rows.push(T(`🌴 No work today (${holidayOn(ds) ? escH(holidayOn(ds).name) : 'weekend'})`, `🌴 আজ কাজ নেই (${holidayOn(ds) ? escH(holidayOn(ds).name) : 'সাপ্তাহিক ছুটি'})`));
    if (a.overdue) { rows.push(T(`⏰ <b>${plural(a.overdue, 'activity', 'activities')}</b> with past days not marked done`, `⏰ <b>${nB(a.overdue, 'কাজ')}</b> আগের দিনের, এখনো শেষ চিহ্নিত হয়নি`)); chips.push({ label: T('⏰ Overdue', '⏰ বাকি কাজ'), run: showOverdue }); }
    if (a.soon.length) { rows.push(`🔜 ${T('Due in the next 2 working days', 'পরের ২ কর্মদিবসে')}: ${a.soon.slice(0, 4).map(x => `<b>${escH(x.c.activity)}</b> (${escH(dayName(x.ds).slice(0, 3))})`).join(', ')}${a.soon.length > 4 ? ` and ${a.soon.length - 4} more` : ''}`); chips.push({ label: '📆 This week', run: showWeek }); }
    const ib = a.ib;
    if (meetOn()) {
      const mt = MEET.meetings().filter(m => m.date === ds && !m.cancelled && m.myStatus !== 'declined');
      if (mt.length) rows.push('🎥 Meetings today: ' + mt.map(m => `<b>${escH(MEET.fmtTime(m.time))}</b> ${escH(m.title)}${m.link ? ` (<a href="${escH(m.link)}" target="_blank" rel="noopener">join</a>)` : m.mode === 'offline' ? ' (📍 ' + escH(MEET.whereText(m)) + ')' : ''}`).join(', '));
      if (ib.meet) { rows.push(`📩 <b>${plural(ib.meet, 'meeting invite')}</b> waiting for your reply`); chips.push({ label: '🎥 My meetings', run: showMeetings }); }
    }
    if (ib.evid) { rows.push(T(`📎 <b>${plural(ib.evid, 'request')}</b> to add evidence to done work`, `📎 শেষ কাজে evidence যোগ করার <b>${nB(ib.evid, 'অনুরোধ')}</b>`)); chips.push({ label: T('📎 Add evidence', '📎 Evidence দিন'), run: showMyEvRequests, cls: 'solid' }); }
    if (teamOK()) chips.push({ label: T('📈 Team progress today', '📈 আজ টিমের অগ্রগতি'), run: () => teamProgress(' today ') });
    if (ib.so) rows.push(`✍️ <b>${plural(ib.so, 'sign-off request')}</b> waiting for your review`);
    if (ib.orders) rows.push(`📨 <b>${plural(ib.orders, 'assigned task')}</b> to accept`);
    if (ib.mine) rows.push(`🔁 <b>${plural(ib.mine, 'decision')}</b> on your submitted work (approved, revision or rejected)`);
    if ((ib.so || ib.orders || ib.mine) && has('openOrdersModal')) chips.push({ label: '🔔 Open notifications', run: () => openOrdersModal(), cls: 'solid' });
    if (k) { rows.push(`🛠 <b>${plural(k, 'problem report')}</b> from users (admin)`); chips.push({ label: '🛠 Reports', run: showAdminReports }); }
    if (a.rep) { rows.push('📬 The admin answered ' + (a.rep === 1 ? 'one of your <b>problem reports</b>' : '<b>' + a.rep + ' of your problem reports</b>')); chips.push({ label: '📬 See the reply', run: () => followUp(''), cls: 'solid' }); }
    const al = AL() && AL().signedIn() ? AL().unseen().length : 0;
    if (al) { rows.push(T(`🔔 <b>${plural(al, 'alert')} from MAYA</b> you haven't seen`, `🔔 MAYA-র <b>${nB(al, 'অ্যালার্ট')}</b> এখনো দেখেননি`)); chips.unshift({ label: T('🔔 MAYA alerts', '🔔 MAYA-র অ্যালার্ট'), run: openAlertsTab, cls: 'solid' }); }
    const quiet = !al && !a.overdue && !a.soon.length && !ib.so && !ib.orders && !ib.mine && !ib.meet && !ib.evid && !k && !a.todayOpen && !a.rep;
    return ans(`<p>${greetWord()}${firstName() ? ', <b>' + escH(firstName()) + '</b>' : ''}! ${T('Here\'s what needs your attention:', 'যেগুলোতে আপনার নজর দরকার:')}</p><ul>${rows.map(r => '<li>' + r + '</li>').join('')}</ul>${quiet ? T('<p>Nothing else waiting. Enjoy the calm. 😌</p>', '<p>আর কিছু বাকি নেই। একটু আরাম করুন। 😌</p>') : ''}`,
      { pose: quiet ? 'happy' : 'point', chips: chips.concat(workingDay(ds) && a.todayOpen ? [{ label: '🗓 Plan my day', run: planDay }] : []) });
  }
  /* ---------- MAYA's alerts (maya/alerts.js): stop, restart and list them ---------- */
  const AL = () => window.MAYAALERTS || null;
  const AL_NAME = { brief: ['Morning brief', 'সকালের ব্রিফ'], deadline: ['Report deadline reminders', 'রিপোর্টের শেষ তারিখের রিমাইন্ডার'], kpi: ['KPI deadline reminders', 'KPI-র শেষ তারিখের রিমাইন্ডার'],
    team: ['Weekly team note', 'টিমের সাপ্তাহিক নোট'], figures: ['Figure alerts', 'হিসাবের বড় পরিবর্তনের অ্যালার্ট'],
    learn: ['Unanswered questions (weekly)', 'উত্তর না পাওয়া প্রশ্ন (সাপ্তাহিক)'], answered: ['Answers to your questions', 'আপনার প্রশ্নের উত্তর'] };
  const alName = k => T(AL_NAME[k][0], AL_NAME[k][1]);
  /* which alert a command names. English needs the alert's own name; Bangla needs an alert noun */
  function alertKind(q, o) {
    if (o) {
      if (/উত্তর না পাওয়া/.test(o)) return 'learn';
      if (/প্রশ্নের উত্তর/.test(o)) return 'answered';
      if (/ব্রিফ/.test(o)) return 'brief';
      if (/kpi|কেপিআই/i.test(o) && /রিমাইন্ডার|অ্যালার্ট/.test(o)) return 'kpi';
      if (/(রিপোর্ট|শেষ তারিখ)\S*\s*(রিমাইন্ডার|অ্যালার্ট)/.test(o)) return 'deadline';
      if (/(সাপ্তাহিক|টিমের)\s*(টিম\s*)?নোট/.test(o)) return 'team';
      if (/(হিসাবের|ফিগার)\S*\s*(অ্যালার্ট|পরিবর্তনের অ্যালার্ট)/.test(o)) return 'figures';
      return '';
    }
    const remind = /\b(reminders?|alerts?|notices?|notifications?|nudges?)\b/.test(q);
    if (/\bunanswered questions? (alerts?|notes?|reminders?|notifications?)\b|\bunanswered questions? \(?weekly\)?\b|\bweekly (unanswered )?questions? (alerts?|notes?)\b/.test(q)) return 'learn';
    if (/\banswers to (my|your) questions\b/.test(q)) return 'answered';
    if (/\b(morning|daily) brief(ing)?s?\b|\b(the|my) brief(ing)?s?\b/.test(q)) return 'brief';
    if (/\bkpis?\b/.test(q)) return remind ? 'kpi' : '';
    if (/\b(deadline|due date|leadership report|mlr|report)s?\b/.test(q)) return remind ? 'deadline' : '';
    if (/\b(weekly|team) (team )?(note|summary|update)s?\b|\bweekly note\b/.test(q)) return 'team';
    if (/\b(figures?|numbers?|revenue|romi) (alerts?|changes?|warnings?)\b|\bfigure alerts?\b/.test(q)) return 'figures';
    return '';
  }
  function openAlertsTab() {
    if (!has('openOrdersModal')) return;
    openOrdersModal(); setTimeout(() => { const b = qs('#ordersModal [data-tab="maya"]'); if (b) b.click(); }, 60);
  }
  async function showAlertSettings() {
    const A = AL(); if (!A) return;
    if (A.signedIn() && A.loadedFor !== (cloudObj().me || {}).enroll) await A.reload();
    const kinds = A.KINDS.filter(k => AL_NAME[k] && (k !== 'learn' || editor()));   /* the weekly questions note is for editors only */
    const rows = kinds.map(k => `${alName(k)} — <b>${A.muted(k) ? T('off', 'বন্ধ') : T('on', 'চালু')}</b>`);
    const n = A.unseen().length;
    const chips = kinds.map(k => ({ label: (A.muted(k) ? '🔔 ' + T('Turn on: ', 'চালু: ') : '🔕 ' + T('Turn off: ', 'বন্ধ: ')) + alName(k), run: () => setAlert(k, A.muted(k)) }));
    if (n || A.list().length) chips.unshift({ label: T('🔔 See my MAYA alerts', '🔔 MAYA-র অ্যালার্ট দেখুন'), run: openAlertsTab, cls: 'solid' });
    return ans(`<p>${T('Your alerts from MAYA:', 'MAYA-র অ্যালার্ট:')}</p>${listHtml(rows, 7)}${n ? `<p>${T(`${plural(n, 'alert')} you haven't seen yet.`, `${nB(n, 'অ্যালার্ট')} এখনো দেখেননি।`)}</p>` : ''}<p class="m-muted">${T('They appear in the 🔔 bell under “MAYA”.', 'এগুলো 🔔 বেলের “MAYA” ট্যাবে আসে।')}</p>`, { pose: 'point', chips });
  }
  async function setAlert(kind, on) {
    const A = AL(); if (!A) return;
    if (!A.signedIn()) return say(T('Please sign in first — your alert settings are kept with your account. 🔐', 'আগে সাইন ইন করুন — অ্যালার্টের সেটিং আপনার অ্যাকাউন্টে থাকে। 🔐'), { pose: 'concern' });
    await A.mute(kind, !on);
    return ans(on ? T(`🔔 Done — <b>${alName(kind)}</b>: back on.`, `🔔 ঠিক আছে — <b>${alName(kind)}</b> আবার চালু হলো।`)
      : T(`🔕 Okay — I'll stop the <b>${alName(kind)}</b>. Say “turn the ${AL_NAME[kind][0].toLowerCase()} back on” any time.`, `🔕 ঠিক আছে — <b>${alName(kind)}</b> বন্ধ করলাম। আবার চাইলে বলুন “${AL_NAME[kind][1]} চালু করো”।`),
      { pose: 'happy', chips: [{ label: T('🔔 My alerts', '🔔 আমার অ্যালার্ট'), run: showAlertSettings }] });
  }
  function kbAlerts(t, orig) {
    if (!AL()) return null;
    const q = ' ' + String(t || '').trim() + ' ', bnq = /[\u0980-\u09ff]/.test(String(orig || '')) ? String(orig) : '';
    if (/\b(my alerts|alert settings|which alerts|what alerts|alerts? from maya|maya alerts)\b/.test(q) || /আমার অ্যালার্ট|অ্যালার্ট সেটিং/.test(bnq)) return () => showAlertSettings();
    const kind = alertKind(q, bnq);
    if (!kind) return null;
    let onV, offV;
    if (bnq) {
      /* an order, not a question: "… বন্ধ করো / চালু করুন" */
      onV = /চালু\s*(করো|করুন|কর|করে দাও|করে দিন|রাখো|রাখুন)/.test(bnq);
      offV = /বন্ধ\s*(করো|করুন|কর|করে দাও|করে দিন|রাখো|রাখুন)/.test(bnq);
    } else {
      /* the sentence starts with the order ("stop the morning brief", "please mute figure alerts") or ends in on/off */
      const lead = /^ (please |maya,? |can you |could you |kindly )?(stop|mute|turn|switch|pause|disable|silence|unmute|resume|restart|enable|start sending|start showing|no more|don ?t send|don ?t show)\b/.test(q);
      const tail = /\b(off|on) $/.test(q);
      if (!lead && !tail) return null;
      onV = /\b(turn (it |them )?(back )?on|turn \w+( \w+){0,3} (back )?on|back on|unmute|resume|restart|enable|switch (it )?on|start (sending|showing))\b|\bon $/.test(q);
      offV = /\b(stop|mute|turn (it |them )?off|turn \w+( \w+){0,3} off|switch off|pause|disable|silence|no more|don ?t (send|show))\b|\boff $/.test(q);
    }
    if (onV === offV) return null;
    return () => setAlert(kind, onV);
  }
  function kbBrief(q) {
    return /\b(brief|briefing|catch me up|needs? my attention|anything (for me|new|i should know|pending)|whats? (new|waiting|pending for me)|my reminders|reminders?|notifications?|what do i need to do)\b/.test(q.t) ? () => { S.fbQ = null; showBrief(); } : null;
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
  function refreshBadge() { if (!S.open) refreshAttention(); }
  function tourRunning() { return typeof tour !== 'undefined' && tour.on; }
  function nudge() {
    if (S.open || needsSignIn() || gateUp()) { if (gateUp()) setTimeout(nudge, 4000); return; }
    if (tourRunning() || qs('#modalRoot .modal-overlay')) { setTimeout(nudge, 4000); return; }
    const td = today(), n = firstName();
    if (!lsGet('met', false)) {
      bubble(`Hi${n ? ' <b>' + escH(n) + '</b>' : ''}! I'm <b>MAYA</b> 👋 New to the MMS? I can show you around.`, () => guideMenu(), 16000);
      return;
    }
    const a = refreshAttention();
    if (lsGet('greeted', '') !== td) {
      lsSet('greeted', td);
      const bits = [];
      if (workingDay(td) && a.todayOpen) bits.push(plural(a.todayOpen, 'task') + ' today');
      if (a.overdue) bits.push(a.overdue + ' overdue');
      if (a.soon.length) bits.push(a.soon.length + ' due soon');
      const inb = a.ib.so + a.ib.orders + a.ib.mine + a.ib.meet + a.ib.evid; if (inb) bits.push(plural(inb, 'notification'));
      Promise.all([adminOpenCount(), reportNews().catch(() => [])]).then(([k, news]) => {
        if (k) bits.push(plural(k, 'problem report'));
        S.repNews = news.length; if (news.length) { bits.push(plural(news.length, 'reply', 'replies') + ' on your reports'); noteNotified(news); refreshAttention(); }
        if (bits.length) bubble(`${greetWord()}${n ? ', <b>' + escH(n) + '</b>' : ''}! You have <b>${bits.join(' · ')}</b>. Want your brief?`, () => showBrief(), 20000);
      });
      return;
    }
    /* the admin answered a report since the user last looked */
    reportNews().then(news => {
      S.repNews = news.length; refreshAttention();
      const n0 = lsGet('repNotified', {}), fresh = news.filter(x => n0[x.ticket] !== repSig(x));
      if (!fresh.length || S.open) return;
      noteNotified(fresh);
      const x = fresh[0];
      bubble(`📬 The admin ${x.status === 'resolved' ? 'marked your report <b>' + escH(x.ticket) + '</b> as fixed' : 'replied to your report <b>' + escH(x.ticket) + '</b>'}${fresh.length > 1 ? ' (and ' + (fresh.length - 1) + ' more)' : ''}. Tap to read.`, () => followUp(''), 25000);
    }).catch(() => { /* offline */ });
    /* once a day near the end of work: a reminder to close the day */
    const h = new Date().getHours() * 60 + new Date().getMinutes();
    if (workingDay(td) && h >= 16 * 60 + 30 && h < 20 * 60 && lsGet('eod', '') !== td && a.todayOpen) {
      lsSet('eod', td);
      bubble(`⏳ ${plural(a.todayOpen, 'task')} still open today. Mark what's done before you leave, and add evidence while it's fresh.`, () => showToday(true), 20000);
    }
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
    watchSheetLinks();
    watchGate(); setInterval(watchGate, 1200);
    setTimeout(nudge, 3500);
    setInterval(() => { if (!S.open) nudge(); }, 10 * 60 * 1000);   /* new day, end-of-day reminder, fresh badge */
    document.addEventListener('keydown', e => { if (e.altKey && (e.key === 'm' || e.key === 'M')) { e.preventDefault(); toggle(); } });
  }
  window.MAYA = { tell: (html, chips) => { if (S.flow || VOICE.rec) return false; openPanel(); say(html, { chips, pose: 'talk', noFb: true }); return true; }, _brief: briefData, openFile: f => openFile(f), file: () => S.file, setLang: l => { setLang(l); }, lang: () => LANG.v, live: LIVE, open: openPanel, close: closePanel, ask: t => { openPanel(); addMe(t); respond(t); }, refreshLearning: () => Promise.all([loadLearned(true), loadPolicies(true)]), pose, report: startReport, toEnglish, walk: k => walkStart(WALKS.find(w => w.k === k)) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
