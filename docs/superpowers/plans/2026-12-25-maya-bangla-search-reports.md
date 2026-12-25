# MAYA Bangla replies, web lookup and report analysis — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MAYA answers in Bangla or English, looks general questions up on Wikipedia, and answers analytical questions about Monthly Leadership Reports and activity evidence.

**Architecture:** All in `maya.js` (one IIFE). A language helper `T(en, bn)` picks the wording; three new knowledge sections (6o web, 6p reports, 6q evidence stats) plug into `respond()`. Report figures come from the existing access-controlled RPCs `mlr_status(p_month)` and `mlr_offline_calc(p_month)` with the user's own session.

**Tech Stack:** Plain browser JS, Supabase JS client (`cloud.sb`), Wikipedia REST/Action APIs (CORS, no key), Web Speech API.

**Spec:** `docs/superpowers/specs/2026-12-25-maya-bangla-search-reports-design.md`

## Global Constraints

- No AI model, no paid search API, no API keys.
- Never send people's names, SBU names, report data or MMS-page questions to the web.
- Report figures only through `mlr_status` / `mlr_offline_calc` (database rules decide what each person sees).
- English is the fallback for any answer without a Bangla version.
- maya.js uses CRLF; edit with LF-normalise → edit → write CRLF; `node --check maya.js` after each edit.
- Copy `maya.js` to `v2.0/maya.js` and to the test kit before browser checks; run `graphify update .` after code changes.

## Review Focus

1. A Bangla question in English mode → the reply for that message is in Bangla (test in Task 1).
2. A person or SBU name in a "who is / what is" question → answered from the MMS, never sent to Wikipedia (test in Task 2).
3. Wikipedia offline / slow (>6 s) → the normal "not sure" fallback, no hang (test in Task 2).
4. A month with no submitted reports, or a person who may not see figures → "no reports I can see", not zeros dressed as results (test in Task 3).
5. A quarter or year question → one RPC call per month, at most 12, totals add up across months (test in Task 3).

---

### Task 1: Language switch and Bangla replies

**Files:**
- Modify: `maya.js` (state near `VOICE`; header markup near line 580; `say()`; `respond()`; `greetWord`, `mainChips`, `fallback`, `runIntent` greet/thanks/bye, `helpMenu`, `showToday`, `showBrief`, `deny`, `teamPerformance`/`teamProgress`/`evidenceList` headings, `showMyEvRequests`)

**Interfaces:**
- Produces: `bn(): boolean` — true when `lsGet('lang','en') === 'bn'` or the current message was Bangla/Banglish (`S.msgBn`). `T(en: string, bnText: string): string`. `setLang(l: 'en'|'bn')`. `window.MAYA.setLang`.

- [ ] **Step 1: Write the browser check** (mayatest, local mode) — expectations:
  - `MAYA.setLang('bn'); ask('hi')` → reply contains `শুভ` or `হ্যালো`; main chips show `📅 আজকের কাজ`.
  - `MAYA.setLang('en'); ask('আজ আমার কাজ কী')` → reply heading in Bangla (`আজ`), next English question → English.
  - `ask('xyzzy qwerty')` in bn mode → fallback text `বুঝতে পারিনি`.
- [ ] **Step 2: Run it** — expect failures (`MAYA.setLang` undefined).
- [ ] **Step 3: Implement** `bn`, `T`, `setLang`; header button `.mh-lang` (label `বাং` / `EN`, `aria-pressed`) next to `.mh-spk`; `setLang('bn')` also calls `setVoiceLang('bn-BD')`, `'en'` → `'en-US'`. In `respond()` set `S.msgBn = !!(hasBn(orig) || bnTranslated)` at the start and clear it after the reply is queued. Wrap the listed answers' fixed sentences and chip labels in `T()`; data (activity names, numbers) stays as is. Bangla numerals not required.
- [ ] **Step 4: Run the check** — all pass; English regression set (today, add, meeting, team performance, report, fallback) unchanged.
- [ ] **Step 5: Commit** `MAYA: Bangla/English switch and Bangla replies`.

### Task 2: Web lookup (Wikipedia)

**Files:** Modify `maya.js` (new section 6o before 6g; hook in `respond()`).

**Interfaces:**
- Consumes: `bn()`, `T()` from Task 1; `findPeople(toks)`; `sectionFor(t)`; `rankPlaces`.
- Produces: `kbWeb(q): (() => Promise) | null`; `webLookup(query: string, lang: 'en'|'bn'): Promise<{title, extract, url} | null>`.

- [ ] **Step 1: Browser check** (meettest, signed in) — expectations:
  - `ask('what is inflation')` → bubble with `🌐`, an extract, a link to `wikipedia.org`, label `from the web`.
  - `ask('who is Rasel')` → the MMS person card, **no** request to `wikipedia.org` (check `read_network_requests`).
  - `ask('what is ROMI')` → glossary answer, no web request.
  - With `window.__mayaWebFail = true` (test hook makes `webLookup` reject) → normal fallback within 7 s.
- [ ] **Step 2: Run it** — expect the inflation check to fail (fallback shown).
- [ ] **Step 3: Implement.** Trigger only when the text matches `/^(what|who|when|where) (is|are|was|were)\b|^(define|explain|tell me about)\b/` after `norm`, and none of: `findPeople(toks).length`, `sectionFor(t)`, an SBU/brand name from `mlr_sbus`/state, words `my|our|mms|calendar|activity|report|leave|meeting|evidence|sbu|kpi`. Call it in `respond()` after `kbAnswer` fails and before the weak (`>= 1.2`) intent/place matches. `webLookup`: Action API `https://{lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=<q>&srlimit=1&format=json&origin=*`, then `https://{lang}.wikipedia.org/api/rest_v1/page/summary/<title>`; `AbortController` 6000 ms; bn mode tries `bn` then `en`. Extract cut to 600 chars, HTML-escaped. Chips: `🔗 Read more` (opens URL, `noopener`), `🔎 Search Google` (opens `https://www.google.com/search?q=` in a new tab — user-initiated).
- [ ] **Step 4: Run the check** — all pass.
- [ ] **Step 5: Commit** `MAYA: look general questions up on Wikipedia`.

### Task 3: Monthly Leadership Report questions

**Files:** Modify `maya.js` (section 6p; hook in `respond()` early list after `kbTeam`). Test kit: add `mlr_status` / `mlr_offline_calc` fixtures to `meettest/mock.js` (scratchpad, not the repo).

**Interfaces:**
- Consumes: `T()`, `periodOf(t)`, `cloud.sb.rpc`.
- Produces: `kbReports(q)`, `reportMonths(t): string[]` (`'YYYY-MM-01'`, max 12; default = the previous calendar month), `loadReports(months): Promise<{status: Row[], calc: Row[], err?}>`.

- [ ] **Step 1: Browser check** (meettest, admin; fixtures for Nov 2026: SBU A offline approved revenue 5,000,000 spend 1,000,000 romi 40; SBU B offline pending romi -10; SBU C missing; digital A approved revenue 2,000,000 spend 500,000; Oct 2026: SBU A revenue 3,000,000 romi 20) — expectations:
  - `ask('highest ROMI SBU in November')` → `A` first with `40%`.
  - `ask('which SBUs have not submitted')` (default Nov) → lists `C`.
  - `ask('total marketing led revenue this quarter')` with today 25 Dec 2026 → Oct+Nov(+Dec) sum, shows `1.00 crore`-style figure `10,000,000 BDT` and months listed.
  - `ask('pending reports')` → `B`.
  - Signed in as an employee with no rows → `I can't see any reports for …`.
- [ ] **Step 2: Run it** — fails (falls to the reports page answer).
- [ ] **Step 3: Implement.** Trigger: `/\b(romi|mlr|leadership reports?|monthly reports?|marketing led revenue|mlr revenue|marketing spend|submitted|not submitted|late reports?|pending reports?|approved reports?)\b/` plus an analytic cue (`highest|lowest|top|best|worst|total|sum|average|how much|how many|which|who|compare|trend|list|show`) or a status word; skip when `NAV_CUE` and no analytic cue (so "open the MLR page" still navigates). Answers: ranking by ROMI (offline calc, `romi` not null), revenue/spend totals by SBU and gate, submission status counts and lists (`missing`, `pending`, `revision`, `approved`, `late`), month-over-month for one SBU when an SBU label is named. Money via `toLocaleString('en-IN')` BDT plus crore when ≥ 1 crore. Chip `📊 Open Monthly Reports` → `go('mlr')`. Not signed in → ask to sign in.
- [ ] **Step 4: Run the check** — all pass.
- [ ] **Step 5: Commit** `MAYA: answer questions about Monthly Leadership Reports`.

### Task 4: Evidence statistics, sync and wrap-up

**Files:** Modify `maya.js` (section 6q; hook in `kbTeam` path), `v2.0/maya.js`, `supabase/SETUP.md` (MAYA section: what she can now answer, the Wikipedia note).

**Interfaces:** Consumes `scoreRows`, `perfSpan`, `teamOK`, `T`. Produces `evidenceStats(t, onlyEnroll?)`, `evKind(v): 'drive'|'facebook'|'youtube'|'link'|'note'`.

- [ ] **Step 1: Browser check** (meettest) — `ask('evidence breakdown this month')` as SP → counts by kind (`Drive 2`); as an employee → their own only; `ask('my evidence breakdown')` works for everyone.
- [ ] **Step 2: Run it** — fails.
- [ ] **Step 3: Implement** with trigger `/\bevidence (breakdown|stats|statistics|summary|types?|kinds?)\b|\bhow many .*evidence\b/`; group done units with evidence by `evKind` (hosts `drive.google|docs.google` → drive, `facebook.com|fb.watch` → facebook, `youtube.com|youtu.be` → youtube, other `http` → link, else note). Help menu lines for all three features (Bangla too).
- [ ] **Step 4: Full regression** in mayatest and meettest (Task 1–3 checks + earlier set), no console errors; copy to `v2.0/`; `graphify update .`.
- [ ] **Step 5: Commit** `MAYA: evidence breakdown; docs`.
