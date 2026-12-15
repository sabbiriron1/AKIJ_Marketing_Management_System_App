---
name: build-akij-marketing-mms
description: >-
  Builds AKIJ Resource — Marketing Management System as a single-file HTML/CSS/vanilla-JS app
  (localStorage persistence, hash router, seed data, CRUD, computed KPIs) by cloning the exact
  architecture of the "AKIJ Resource — PR & Reputation Management System" index.html template and
  populating it with the Marketing Target Operating Model (11 processes C1–C6 + S1–S5, 18 roles,
  34 SBUs, Brand Custodian Gateway G0–G4, Control Tower, campaign/scheme registers, award registry,
  crisis protocol). Use when the user asks to build, rebuild or regenerate the
  "Akij Resource — Marketing Management System" index.html file.
---

# Skill: Build AKIJ Resource — Marketing Management System

## When to use

Use this skill when the user wants to create the **AKIJ Resource — Marketing Management System**
as a single local HTML file, modelled on the existing **AKIJ Resource — PR & Reputation Management
System** template. The result is one `index.html` that runs entirely over `file://` with pure HTML,
CSS and vanilla JavaScript, storing all data in `localStorage` as JSON.

## Inputs (required)

1. **Reference template** — `index.html` of the PR & Reputation Management System. This is the
   skeleton to clone. Read it first.
2. **Source document** — `AKIJ_Resource_Marketing_Management_System_Fixed.pdf` (or its extracted
   text `AKIJ_Marketing_MMS_extracted.txt`). This is the Marketing domain content.

If the PDF cannot be read, use the seed data embedded in this SKILL.md (§4) and the process/role/
RACI/risk/calendar tables from the source document.

## Master rule

> **Same skeleton, different organs.** Keep the exact technical architecture, layout, design
> system, routing, storage, form/modal/toast system and view organisation of the PR template.
> Replace every PR-specific entity with its Marketing equivalent. Never introduce a framework,
> build step, external library, CDN asset or network call. Everything must work over `file://`.

---

## Step 1 — Clone the template's architecture (non-negotiable)

Reproduce these elements 1:1, only changing domain text/data:

1. **Single `index.html`** with: `<!DOCTYPE html>` → `<head>` (`<meta>`, title
   `AKIJ Resource — Marketing Management System`) → one `<style>` block → `<body>` with
   `#app` (sidebar + topbar + content), `#modalRoot`, `#toastRoot` → first `<script>` = `data.js`
   (constants + `SEED` + `buildDemoState()`), second `<script>` = `app.js` (`'use strict'`).

2. **CSS design system** — keep every component class from the template: `:root` + `[data-theme="dark"]`
   variables; `.sidebar/.brand/.nav/.nav-section/.nav-item/.sidebar-foot`; `.main/.topbar/.content`;
   `.card/.kpi-card/.stat-card/.callout`; `.btn/.icon-btn/.badge`; `.progress/.stack-bar/.legend`;
   `.bar-row/.bar-track/.bar-fill`; `.obj-list/.list/.attention-list`; `.toolbar/.search-box/.input/.filter-select`;
   `.inline-select`; `.table-wrap/.data-table`; `.tabs/.tab`; `.board/.board-col/.kanban-card`;
   `.stakeholder-card/.avatar/.statement-card/.review-grid`; `.pillar-card/.policy-hero/.check-list/.kv/.pdca`;
   the full `.raci-*` matrix system; `.charter-*` role charter; `.cal-*` month calendar;
   `.form-grid/.field/.check-field/.modal-*`; `#toastRoot/.toast`; `.settings-*`; and the responsive
   `@media` breakpoints (1180 / 1024 / 720).

3. **app.js mechanisms** — mirror the template exactly:
   - `STORAGE_KEY = 'akij_marketing_mms_v1'`
   - Helpers: `icon()`, `esc()`, `clone()`, `uid()`, `pad2()`, `todayISO()`, `nowLocalInput()`,
     `parseLocalDate()`, `fmtDate()`, `fmtDateTime()`, `daysUntil()`, `daysSince()`, `hoursBetween()`,
     `fmtHrs()`, `initials()`, `truncate()`, `hasValue()`.
   - State: `freshSeed()`, `normalizeState()`, `loadState()`, `save()`, `updateSaveIndicator()`,
     `ui = { view, tabs, filters, calMonth, raciFocus }`.
   - Meta badge maps (label + tone) for every enum (gateway status, gate, campaign/scheme status,
     sentiment, crisis level, incident status, risk status, screening, tier, audit/NC/review/calendar status, frequency).
   - `metrics()` computing all dashboard KPIs.
   - `toast()`, `renderField()`, `openFormModal()`, `confirmDialog()`, `askDelete()`.
   - `pageHead()`, `renderTabs()`, per-view `render*()` functions.
   - `VIEWS` registry, `NAV` sections, hash router (`parseHash`, `goto`, `hashchange` listener),
     global `click`/`change`/`input`/`keydown` listeners, `handleAction()` dispatcher, `handleChange()`.
   - CRUD `*Form()` builders + `*Fields()` definitions for every collection.
   - `buildDemoState()`, `exportData()`, `importData()`, `loadDemo()`, `resetSeed()`, `init()`.

---

## Step 2 — The view map (Marketing content onto the template's views)

Reuse the template's view list, re-labelled. Recommended final `VIEWS`/`NAV`:

| # | view key | Marketing title | Content source |
|---|---|---|---|
| 1 | `dashboard` | Marketing Control Tower | §8.1 metric families |
| 2 | `processes` | Process Architecture | 11-process TOM §0.1, §5 |
| 3 | `gateway` | Brand Custodian Gateway | §4.5, §5.8, §7.3 (34 SBUs, G0–G4) |
| 4 | `campaigns` | Campaign & Scheme Register | §5.2, §5.3, §5.5 (Campaign ID / Scheme ID / leads) |
| 5 | `coverage` | Coverage & Sentiment Log (C4) | §5.4 PR |
| 6 | `crisis` | Crisis Center | §5.9 (L1–L4, spokesperson, statements, drills) |
| 7 | `registry` | Award Registry | §7.6 (22 awards) |
| 8 | `tracker` | Award Tracker | §7 (submissions, 6-point checklist, win-rate) |
| 9 | `stakeholders` | Stakeholders & Media | §1.2 |
| 10 | `objectives` | Objectives & Risks | §3.1, §3.2 (R1–R10) |
| 11 | `governance` | Governance, Policy & RACI | §2, §5.3, §6.1 (4 RACI matrices), §10 sign-off |
| 12 | `evidence` | Evidence & Docs | §4.4 |
| 13 | `performance` | Performance & Improvement | §8.2 audits, §5.10/§9.1 NC, §8.3 review, win/loss |
| 14 | `calendar` | Calendar | §11 (90-day launch + annual) |
| 15 | `settings` | Settings | profile/theme, export/import/demo/reset |

Use the template's `NAV` section groupings (Overview / Awards & Recognition / Marketing Operations /
Planning / Governance / Assurance / System), adapted for Marketing.

---

## Step 3 — Required seed data (hard-code into `data.js`)

### 3.1 Constants

- **Sectors (7):** Building Materials; Essentials/FMCG; Agro & Food; Healthcare; Technology;
  Mobility/Consumer; Logistics.
- **Pillars (4):** P1 Operational Excellence; P2 Build & Diversify; P3 Good Governance; P4 Strategic
  Alliance — with **Marketing** objective wording (§3.1) and `Mission`/`Values` category.
- **Gateway statuses:** `Active`, `Activate`, `Amber`, `Lapsed`.
- **Gateway gates:** G0 Register, G1 Plan, G2 Evidence, G3 Review, G4 Renew.
- **Campaign/scheme statuses:** `Draft`, `Brief gate`, `Approved`, `Active`, `Settled`, `Closed`.
- **Crisis levels:** L1 routine, L2 elevated, L3 severe, L4 critical.

### 3.2 SBU list (34 businesses + Cross-SBU Digital) — §7.3

Sector + gateway status per SBU (role titles only, never names):

1 AAFL — Agro & Food — Active (ICP) · 2 AAIL (Tyre) — Mobility/Consumer — Activate ·
3 ABSL (Asphalt) — Building Materials — Activate · 4 ABSL (Lube Oil & Bitumen) — Building Materials — Active (ICP — Benzol) ·
5 ACCL — Building Materials — Active (ICP) · 6 ACEL (ORCA) — Mobility/Consumer — Active (ICP) ·
7 ACL (Food & Beverage) — Agro & Food — Activate · 8 AEFL — Building Materials — Activate ·
9 AEL — Essentials/FMCG — Active (ICP) · 10 AEL (Trading) — Essentials/FMCG — Activate ·
11 Agrilife — Agro & Food — Activate · 12 AHBL — Healthcare — Activate ·
13 AIL — Building Materials — Active (ICP) · 14 AKIJ Air — Mobility/Consumer — Active (ICP) ·
15 AKIJ Consulting — Technology — Activate · 16 AKIJ ENGINEERING LTD — Building Materials — Activate ·
17 AKIJ Infotech Ltd. — Technology — Activate · 18 Akij Logistics Ltd. — Logistics — Activate ·
19 AKIJ Mediplex Ltd. (AMPL) — Healthcare — Active (ICP) · 20 AKIJ Mediquip Ltd. (AMQL) — Healthcare — Activate ·
21 AKIJ Telecom — Technology — Activate · 22 ALCL (Pharmacy) — Healthcare — Active (ICP) ·
23 ALEL — Building Materials — Active (ICP) · 24 APFIL — Building Materials — Activate ·
25 ARMCL — Building Materials — Active (ICP) · 26 ASLL — Logistics — Activate ·
27 Blue Pill Ltd. — Essentials/FMCG — Activate · 28 Bongo Traders Ltd. — Agro & Food — Activate ·
29 Broadcast Media — Technology — Activate · 30 Daily Trading Company Ltd. — Agro & Food — Activate ·
31 iBOS Ltd. — Technology — Active (ICP) · 32 Nextjobz Ltd. — Technology — Active (ICP) ·
33 Nobayon Traders Ltd. — Agro & Food — Activate · 34 SAT & HS — Mobility/Consumer — Activate ·
+ **Cross-SBU Digital** — Active (ICP) — central Digital Lead + brand custodians (ICP/KB missing, must be completed before campaign gate).

### 3.3 Process architecture — 11 processes (C1–C6 + S1–S5)

Each entry: `{ id, type (core|capability), name, purpose, owner, deputy, processManager, record, loop }`.

- **C1 Insight-to-Strategy** — core — turn market/customer/ICP/brand/performance insight into choices,
  targets and one costed plan — owner Strategic Planner / Strategy & Planning — record: plan-base register,
  research & ICP evidence.
- **C2 Lead-to-Order** — core — audience → qualified lead → order — owner CBDO with Brand Custodian delegate —
  record: lead register, campaign ID, order interface.
- **C3 Brief-to-Campaign** — core — approved brief → costed, measured campaign — owner CBDO with Cluster HoCM
  process manager — record: campaign ID, brief & gate record.
- **C4 Engage-to-Reputation (PR)** — core — build/protect trust via media & narrative — owner Media & PR Lead —
  record: PR plan, coverage & sentiment log.
- **C5 Scheme-to-Settlement** — core — design/approve/validate/settle trade schemes; test incrementality —
  owner CBDO + Finance Controller (joint) — record: scheme ID, claim & settlement record.
- **C6 Order-to-Cash** — core — validate order, invoice, collect, reconcile — owner Head of Sales + Finance
  Revenue Assurance — record: order/invoice ID, campaign/scheme tag.
- **S1 Digital & always-on** — capability — always-on digital channels, tracking, performance — owner Head of
  Digital Management — record: campaign ID, UTM/channel data.
- **S2 Partnership-to-Revenue** — capability — partnership prospect → revenue & reputation — owner Partnership
  Lead — record: partner pipeline, MoU-to-revenue record.
- **S3 Customer-Experience-to-Retention** — capability — resolve, retain, grow customers — owner Customer
  Experience Lead — record: complaint/NPS/retention record.
- **S4 Activation & Field Execution** — capability — field activation, POSM, visibility — owner Activation Lead —
  record: activation brief, coverage & sell-out evidence.
- **S5 Content & Video Production** — capability — produce & reuse brand content/video — owner Cluster HoCM —
  record: asset register, brief-to-delivery log.

Note in UI: **Research & Insights is a sub-process of C1**, not an orphan process.

### 3.4 Roles (18) + authorities + KPIs (§2.2, §6)

Role codes → title, responsibility, KPI durable form (target variable each cycle), sign-off type:

| Code | Role | Responsibility | KPI (durable form) |
|---|---|---|---|
| CBDO | Chief Business Development Officer | Sponsor; owns process architecture; delegates process mgmt | Process charter completion; RACI coverage; audit closure; management-review actions |
| SPL | Strategic Planner / Strategy & Planning | C1 owner; plan-base register; Control Tower; mgmt review | Plan-base reconciliation; forecast accuracy; strategy action closure; Control Tower currency |
| MKA | Market Analyst / Research & Insights | ICP, brand health, market share evidence | ICP coverage; insight-to-action closure; research cycle time; brand health baseline |
| BDM | Brand Manager / Brand Custodian | Brand-level plan & evidence in gateway; brand P&L interface | Gateway status; brand plan renewal; guideline compliance; local/national award eligibility |
| CHC | Cluster Head of Creative Management | C3 process mgr; S5 content & video | Brief-to-delivery time; first-pass approval; asset reuse; guideline compliance |
| DGM | Head of Digital Management | S1 digital; tracking & lead data quality | UTM/pixel compliance; lead conversion; digital channel performance |
| PRL | Media & PR Lead | C4 PR; crisis; PR measurement | Positive share of voice; crisis response time; coverage quality; PR plan completion |
| PNL | Partnership Lead | S2 partnership-to-revenue | Partner pipeline conversion; partner revenue; partner engagement |
| CXL | Customer Experience Lead | S3 customer experience & retention | Complaint resolution time; NPS/CSAT; retention/repeat |
| ACL | Activation Lead | S4 activation & field execution | Activation coverage; execution compliance; sell-out lift |
| SLH | Head of Sales / National Sales Manager | C6 order-to-cash | Order-to-invoice cycle; collection days; order value vs plan |
| FIN | Finance Controller / FP&A | Plan-base, scheme settlement, journal fields | Scheme claim accuracy; settlement cycle; campaign/scheme ID coverage; financial-claim accuracy |
| LGL | Legal & Compliance | Claim vetting; legitimacy; regulatory interface | Claim clearance turnaround; zero material misstatement; award legitimacy clearance |
| HRP | HR / PeopleDesk | Role, JD, KPI, functional-role master | Role/JD/KPI coverage; data accuracy; Role Status completion |
| ITB | IT / MIS / BI and ERP admin | ERP fields, access, dashboard, audit trail | Data availability; access compliance; audit-trail completeness |
| RSK | Risk Management | Risk register & control test | Risk register currency; closure of risk actions |
| IA | Internal Audit | Independent assurance | Audit plan completion; finding closure; repeat-finding rate |
| CS | Company Secretary | Board/statutory interface | Governance compliance; board note timeliness |

Also include `authorities` (role → responsibility → authority → decision right) from §2.2 and the
**reserved decisions / escalation** table from §2.3 (policy exception → CBDO+MD; financial envelope → MD/CFO;
new certification/award class → CBDO+Legal; L3/L4 crisis → CBDO+MD; role/JD/KPI master → HR+CBDO; system change → CBDO).

### 3.5 RACI — four matrices (§6.1)

Legend R/A/C/I; role codes = the 18 above. Reproduce the template's interactive RACI renderer
(`raciFocus`, `raci-matrix-card`, `raci-code R/A/C/I`, role-focus chips, legend with cell counts):

- **Matrix 1 — Insight-to-Strategy & Research (C1)** (roles CBDO SPL MKA BDM FIN LGL ITB IA; 6 steps exactly as §6.1).
- **Matrix 2 — Brief-to-Campaign, Brand/ICP Gate, Digital & Content (C3, S1, S5)** (roles CBDO BDM CHC DGM PRL ACL FIN LGL ITB IA; 7 steps).
- **Matrix 3 — Scheme-to-Settlement & Order-to-Cash (C5, C6)** (roles CBDO BDM FIN SLH SPL LGL ITB IA; 6 steps).
- **Matrix 4 — Performance, Brand Custodian Gateway & Governance** (roles CBDO SPL MKA BDM FIN HRP ITB IA CS RSK; 5 steps).

### 3.6 Marketing objectives (§3.1) — durable forms

Each `{ id, name, metric, statement, target(placeholder), unit, note, owner, indicatorFamily }`:
- P1 Operational Excellence → process charter completion, RACI coverage, audit findings, conformance closure (owner CBDO).
- P2 Build & Diversify → gateway active ratio, launch-readiness gate pass rate, brand plan renewal (owner Brand Custodian + Strategic Planner).
- P3 Good Governance → role/JD/KPI coverage, campaign/scheme ID coverage, misstatement incidents, audit closure (owner HR + Finance + Internal Audit).
- P4 Strategic Alliance → partner engagement, share of voice, award eligibility & evidence readiness (owner Partnership Lead + Media & PR Lead).

### 3.7 Risks R1–R10 (§3.2)

Hard-code all ten with `{ id, risk, likelihood, impact, control, owner, category, status }`:
R1 process fragmentation · R2 plan-base/forecast conflict · R3 campaign spend untied to sale ·
R4 scheme leakage/unvalidated settlement · R5 role/JD/KPI gaps · R6 ICP/brand/KB missing or not a gate ·
R7 digital tracking/lead data ungoverned · R8 crisis or award legitimacy failure · R9 custodians not
completing gateway plans · R10 key-person dependency / single-point ownership.

### 3.8 Award registry (22, §7.6) + tiering + sector focus

Reuse the PR template's 22-award structure, but with **Marketing owner roles** (e.g. National Export
Trophy → "Strategy & Planning Lead + Media & PR Lead"; NPQEA → "Quality Lead + Media & PR Lead";
BASIS/National ICT → "IT & MIS Head + Media & PR Lead"; Bangladesh Brand Forum → "Brand Custodian +
Media & PR Lead"; BSHRM/South Asian Employer → "CPO / HR"). Keep tiering (§7.1), 7-sector focus (§7.2),
6-point submission checklist, and control rules (Legal legitimacy screen, no certification over-claim,
CFO-owned resource, role titles only, no currency).

### 3.9 Stakeholders (§1.2) — 8 parties

Customers & dealers; Media & journalists; Regulators & statutory bodies; Employees; Partners/sponsors/
communities; Board & senior management; Awarding bodies & associations; Finance & audit — each with
need, engagement channel, owner role.

### 3.10 Crisis (§5.9)

L1–L4 levels with definition/trigger, declaration authority, response expectation, spokesperson, evidence.
Spokesperson matrix per SBU + holding statements + quarterly drills.

### 3.11 Documented information (§4.4) + Sign-off register (§10)

Evidence items: Marketing Management System; governance policy; 11 process charters + RACI; Role/JD/KPI
master; Brand Custodian Gateway template & brand plans; plan-base register; campaign & scheme registers;
crisis plan & spokesperson matrix; award registry & eligibility map; internal audit & mgmt-review records.

Sign-off items (owner/approver/status) exactly from §10: MMS v1.0 (CBDO → CBDO+HBC, Draft); governance
policy; 11 charters+RACI; Role/JD/KPI master (Pending — ERP load); gateway template & plans; plan-base
register (Pending — first issue); crisis plan (Pending — 90-day launch); award registry (Pending — Legal
reconfirmation); resource envelope (CFO/sponsor — Reserved, not stated in no-currency system);
process-register confirmation (Pending — ERP update); management review calendar.

### 3.12 Calendar (§11)

90-day launch (21–31 Dec 2026: activate system, confirm 11 processes/owners, issue charters/gateway/ID
standard; 1–31 Jan 2027: role/JD/KPI load, RACI signed, gateway G0–G1; 1–28 Feb 2027: gateway G2–G3,
IDs live, first Control Tower, first drill, Digital ICP/KB; 1–31 Mar 2027: first quarterly insight-to-action,
first audit sample, mgmt-review readiness). Annual Q1–Q4 + monthly Control Tower + quarterly drills.
Reuse the template's full month-calendar recurrence engine.

### 3.13 Gap register (Appendix B, M-01…M-11)

Seed as nonconformities/gaps: process architecture (M-01), ownership (M-02), process roles (M-03),
role/JD/KPI (M-04), plan-base & forecast (M-05), campaign/scheme/lead data (M-06), ICP/brand/KB (M-07),
Brand Custodian Gateway (M-08), technology/master data (M-09), awards & recognition (M-10), audit & review (M-11)
— each with baseline finding, gap rating, control action, owner.

---

## Step 4 — Hard guardrails (enforced in UI copy AND stored data)

1. **No currency** — no currency amount, financial figure, contract value or cost-saving; use percentages,
   ratios, counts, tiers, timeframes and evidence status. The financial envelope is reserved to sponsor/CFO.
2. **Aligned, not certified** — every award dossier / external credential states it; no ISO certification
   claim for any SBU.
3. **No personal data** — owners are role titles only; brand custodians by role/SBU, never individual name.
4. **No invented targets** — numeric targets are variables; the system stores the durable form + owner only.
5. **Respect decision rights** — process owners decide within mandate; sponsor holds final sign-off.
6. Default user display name: **Hasanul Islam**.

---

## Step 5 — Output & acceptance criteria

Produce exactly one file: `index.html`. It must:

- Open over `file://` with zero console errors; all 15 views render; hash routing + navigation work.
- Persist CRUD to `localStorage` key `akij_marketing_mms_v1`, auto-saving on change.
- Include export/import JSON backup, "Load sample data", and "Reset to seed data".
- Compute live KPIs: gateway active ratio, process charter/RACI coverage, campaign/scheme ID coverage,
  role/JD/KPI coverage, positive share of voice, award win-rate, crisis response time.
- Match the template's visual design (CSS variables, sidebar, dark/light toggle, badges, cards, kanban,
  RACI matrix, month calendar, modals, toasts).
- Honor all six guardrails in UI copy and stored data.

---

## Step 6 — Verification (run after generating)

1. Open the file via `file://` and click through every nav item.
2. Add → edit → delete one record in each collection; confirm persistence after reload.
3. Toggle dark/light; confirm it persists.
4. Load sample data → export JSON → reset to seed; confirm all three work.
5. Grep output for currency symbols and personal names; confirm none present in data (role titles only).
