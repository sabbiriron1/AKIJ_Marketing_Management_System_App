# Employee Performance Evaluation — Specification (Draft v0.1)

**Owner:** Strategic Planning · **Approver:** CBDO · **Status:** Draft for review · **Date:** 25 Dec 2026

## 1. Purpose and scope

This specification defines how each marketing employee is evaluated, from the Job Description (JD) down to the daily activity and the evidence behind it, and how approvals and the monthly score are produced in the MMS.

It covers marketing staff in the SBUs and the department. It does not cover HR appraisal, pay or promotion decisions, which stay with HR and the CBDO.

## 2. Principles

1. **Line of sight.** Every activity traces to a task, the task to a KPI, the KPI to the role profile, and the role profile to the JD.
2. **Outcomes count, activities don't.** Activities are the record of work. The score comes from KPI achievement and task delivery, never from the number of activities logged.
3. **No evidence, no credit.** Work counts only when its evidence link is present and approved.
4. **One source of truth per fact.** Each field is entered once and reused everywhere else.
5. **Everything changed is recorded.** Every submission, revision, approval and lock is kept in the audit log.

## 3. Definitions

| Term | Definition |
|---|---|
| **JD** | The employee's job description, versioned, with an effective date. Lists the duties. |
| **Role Profile** | The role's competencies and standard KPIs. One role can serve several people. |
| **KPI** | A measurable result for one month, with a target, a weight and a unit. Assigned per employee. |
| **Task** | A unit of work that moves a KPI. Typed as **Innovative** or **Repetitive** (section 6). |
| **Activity** | A dated record of work done on a task, with start/end dates and an evidence link. |
| **Evidence** | The proof behind an activity or KPI result: a link to a file, post, report or screenshot. |
| **Approval** | A supervisor's decision on a KPI report, a task or an evidence request. |
| **Monthly score** | The weighted sum of KPI achievement for the month (section 9). |

## 4. The chain and its identifiers

```
JD (version) → Role Profile → KPI (per employee, per month) → Task → Activity → Evidence
                                      ↓
                                  Approval (supervisor)  →  Monthly score
```

Each record carries a stable ID so the chain can be traced end to end:

| Record | ID pattern | Links to |
|---|---|---|
| Employee | Enroll ID (existing) | Role, JD |
| JD | `JD-<enroll>-v<n>` | Employee, effective date |
| Role Profile | `ROLE-<code>` | JDs, default KPIs |
| KPI | KPI code, e.g. `<SBU>-F01` (existing) | Employee, month |
| Task | `TSK-<enroll>-<yyyymm>-<nnn>` | KPI, type |
| Activity | `ACT-<enroll>-<yyyymmdd>-<nnn>` | Task |
| Evidence | Evidence URL plus record ID | Activity or KPI report |
| Approval | `APR-<record id>-<n>` | Any record above |

## 5. Data model

Existing tables are reused where they exist. New fields are marked **(new)**.

| Entity | Key fields | Notes |
|---|---|---|
| `employees` (existing) | enroll, name, role, sbu, supervisor_enroll | Supervisor is required for every active employee. |
| `kpi_definitions` (new, or the current KPI List sheet) | code, name, unit, polarity, target basis, weight, min, stretch | Polarity: higher or lower is better. Min is the floor (scores 0 below it). Stretch is the cap (120% by default). |
| `kpi_assignments` (new) | enroll, kpi_code, month, target, weight, effective_from, effective_to | Target is set per month. Weights per employee sum to 100 points. |
| `kpi_reports` (existing, extended) | enroll, kpi_code, month, actual, achievement, status, submitted_at, locked_at | Status: Draft, Submitted, Revision requested, Approved, Locked. |
| `tasks` (new) | id, kpi_code, enroll, type (Innovative / Repetitive), title, measure, target, due, status | Status: Planned, In progress, Done, Verified, Cancelled. |
| `maya_reports` / calendar activities (existing) | id, task_id, start, end, description, evidence_url, status | Each activity links to one task. Evidence URL must be http or https. |
| `evidence_requests` (existing) | id, from_enroll, to_enroll, record_id, status, note, evidence | Status: Open, Done, Withdrawn. Used for revision requests. |
| `signoff_events` (existing) | id, record_id, action, by_enroll, at, comment | One row per approval action. |
| `audit_log` (existing) | id, actor, action, table, record_id, before, after, at | Append-only. No edits or deletes. |

## 6. Task rules

Each task has one type. The type decides how it is measured.

| Type | Used for | Measured by | Example |
|---|---|---|---|
| **Repetitive** | Recurring work | Volume against plan, on-time delivery (SLA), accuracy | 4 weekly reports on time, out of 4 |
| **Innovative** | New work that changes results | Milestones reached on time, and the outcome against its target | New pilot launched by 30 Jun; 15% lift in leads |

1. Each KPI is split between its repetitive and innovative tasks. The default split is **70% repetitive / 30% innovative**. Strategic Planning sets a different split for a role where justified.
2. Innovative tasks carry a milestone plan (date and deliverable for each milestone).
3. A task is **Verified** only when its supervisor has approved it.
4. Tasks assigned by a supervisor are flagged **Assigned**. Their completion is approved as in section 8.

## 7. Activity rules

1. Each activity must link to one task, and carry a start date and an end date (a single day uses the same date for both).
2. Each activity needs an evidence link (http or https) unless the task is marked "no evidence needed" by its supervisor. Without one, the activity is saved as **Draft**.
3. Activities are not scored on their own. They support the task and KPI results.
4. An activity may be edited until its KPI report is locked for the month.

## 8. Evidence and approval

### 8.1 Evidence
- Accepted evidence: a link to a file, post, report, dashboard, approved document or screenshot.
- The supervisor can ask for evidence on an activity marked Done without it. This creates an evidence request (Open). The employee answers it (Done) or withdraws it.
- Evidence must be verifiable by the supervisor. A private or expired link does not count.
- Evidence is kept for at least **24 months** after the month it covers.

### 8.2 KPI report approval
```
Draft ──submit──► Submitted ──approve──► Approved ──month close──► Locked
                     │
                     └──request revision──► Revision requested ──resubmit──► Submitted
```

1. The employee submits the KPI report for the month, with actual results and evidence.
2. The supervisor approves it or requests a revision with a written reason.
3. An approved report is **Locked** when the month closes. A locked report can only be changed by Strategic Planning, and every change is logged.
4. A revision request is answered within **3 working days** (proposed). Overdue requests escalate to the supervisor's supervisor.
5. If the supervisor is away, a named delegate approves. The delegate is recorded on the approval.

> **Correction (built 25 Dec 2026):** the KPI report has no self-lock. The **Lock** tick in the code is only in "Review – SBU revenue you check", where a peer locks an SBU figure someone else entered. Under this spec, the supervisor approves each KPI report in Supabase (`supabase/kpi_approvals.sql`, Team approvals tab). The SBU review lock is unchanged. See open decision D1.

## 9. Scoring

### 9.1 KPI achievement
For each KPI:

```
achievement = actual / target          (higher-is-better)
achievement = target / actual          (lower-is-better)
achievement = min(achievement, stretch cap)     default cap 120%
```

Below the KPI's minimum, achievement is 0. A KPI with no approved actual counts as 0, not as missing.

### 9.2 Monthly score
```
KPI score      = achievement × KPI weight  (weight in points, summed to 100)
Monthly score  = Σ KPI scores              (0 to 100)
```

This matches the rule already in the MMS: each KPI's contribution is capped at its own weight.

### 9.3 Full model (phase 2)
> **Replaced on 2 January 2027.** The MMS now has one score: effectiveness (50) + efficiency (50), plus grace points and showcause points, between 0 and 100. The rules are on the page Governance & RACI → Points & Rewards, and in `supabase/mms_score.sql`. The table below is kept as history.

Once task data is in use, the monthly score adds the delivery and supervisor components:

| Component | Share | Source |
|---|---|---|
| KPI achievement | 60% | Section 9.2 |
| Task delivery | 25% | Repetitive tasks on SLA; innovative tasks on milestones on time |
| Supervisor assessment | 15% | Rating against the role profile's competencies, calibrated across the team |

**Gate:** a month with any KPI report or task marked **Done** but lacking approved evidence is scored at most 80. This is a proposed rule, see D4.

### 9.4 Roll-up
- **Quarter:** the mean of the three monthly scores, weighted by each month's KPI weights.
- **Year:** the mean of the four quarterly scores.
- Scores are reported as whole numbers with one decimal place internally.

## 10. Cadence

| Event | Timing (proposed) |
|---|---|
| KPI targets set for the month | By the 1st working day |
| Reporting window opens | 1st working day |
| Reporting window closes | 5th working day |
| Supervisor approval deadline | 8th working day |
| Month locked | 10th working day |
| Calibration meeting (supervisors and Strategic Planning) | Monthly, after lock |
| Quarterly review with the CBDO | Quarter-end + 10 working days |

## 11. Roles and access

| Role | Can do | Cannot do |
|---|---|---|
| **Employee** | Create tasks and activities, submit KPI reports, answer evidence requests | Approve own work, edit a locked report |
| **Supervisor** | Assign tasks, approve or request revision, request evidence, mark a task Verified | Approve own KPI report |
| **Delegate** | Approve for a supervisor who is away, recorded per approval | Change targets |
| **Strategic Planning** | Set KPIs, targets, weights and splits; reopen locked months with reason | Approve their own KPI report |
| **CBDO** | Final approval for Strategic Planning and supervisor-level reports; read all | Edit records directly |
| **System admin** | Maintain tables and access | Change an approval or score without a logged reason |

## 12. Governance

1. **Versioning.** A JD or KPI change creates a new version with an effective date. Past months keep the version they were scored on.
2. **Monthly calibration.** Supervisors and Strategic Planning review score distributions and outliers each month. Changes are logged with a reason.
3. **Safeguards against gaming.** Strategic Planning samples 10% of approved evidence each month, and any evidence found invalid reverses the approval. Activity counts are shown for context but never scored.
4. **Audit.** Every create, edit, submit, approve, revision and lock is written to `audit_log`.
5. **Privacy.** Evaluation data is visible to the employee, their supervisor, Strategic Planning and the CBDO only.

## 13. Acceptance criteria

The first release is complete when:

- [ ] Every active employee has a supervisor, a JD version and a role profile.
- [ ] Every KPI has a definition, unit, polarity, min and stretch, and weights per employee sum to 100.
- [ ] An activity cannot be saved without a task link and an http(s) evidence link (or the no-evidence flag).
- [ ] A KPI report moves through the states in section 8.2 and cannot be locked without supervisor approval.
- [ ] The monthly score matches section 9.2 for a test set of 10 employees checked by hand.
- [ ] A locked month cannot be edited by anyone except Strategic Planning, and every change appears in `audit_log`.
- [ ] Revision requests are answered within the proposed deadline, or escalated.

## 14. Rollout

| Phase | Scope | Exit |
|---|---|---|
| **1. Rules** | Confirm this spec and the open decisions | Sign-off by CBDO |
| **2. KPI and approval** | Supervisor approval states, weights, locking, audit | Acceptance criteria 2, 4, 6 and 7 met |
| **3. Tasks and evidence gate** | Task types, activity-to-task links, evidence gate | Criteria 1, 3 and 5 met |
| **4. Full score** | Delivery and supervisor components, quarter and year roll-up | Calibration run for one full quarter |

## 15. Open decisions

| # | Question | Proposed default |
|---|---|---|
| D1 | Should the employee's Lock be replaced by supervisor approval? | Yes |
| D2 | Innovative/repetitive split per role | 70/30 unless Strategic Planning sets otherwise |
| D3 | Stretch cap | 120% |
| D4 | Evidence gate: cap the score at 80, or zero the missing KPI? | Cap at 80 |
| D5 | Revision answer deadline | 3 working days |
| D6 | Supervisor assessment (15%) in the first release? | No, phase 4 |
| D7 | Evidence retention | 24 months |

## 16. Notes on the current system

- The KPI report, activity and evidence features already exist in the MMS and follow most of section 5. The main gaps are the KPI approval state (D1), the task type and task link (section 6), and the evidence gate (section 9.3).
- The monthly score already caps each KPI at its weight (section 9.2).
- **Built 25 Dec 2026 (phase 4, team table and roll-ups):** My KPIs → Team scores (Strategic Planning and admin) lists everyone's score by month, quarter or year, with a CSV download. A quarter is the plain average of its scored months, not the KPI-weighted average of 9.4; a year is the average of its scored quarters. The Monthly score tab shows the person's own quarter and year. The month the year starts in and the lock on months that have ended are set by the System Admin in Admin → KPI Responses (`supabase/kpi_settings.sql`). The lock stops the app and the approval record; the KPI sheet's own service is not changed. Not built: calibration, and freezing a score when its month is locked.
- **Built 29 Dec 2026 (KPI score, kept apart from the MMS score):** the KPI score is the sum of achievement ÷ target (never above 100%) × weight; an unreported KPI counts as 0. Previous KPIs shows it by month. The MMS score (60/25/15) is unchanged and shown beside it. My KPIs → CBDO & team KPI averages the people of a section, rolls sections up to categories and the team, and fills in the CBDO's KPIs; provisional until everyone has reported. Excel downloads in the KPI sheet's format (`kpiscore.js`). The weights are in `kpi_score_setup` (`supabase/kpi_score_setup.sql`; values added by a private script).
- **Built 25 Dec 2026 (phase 4, own score):** My KPIs → Monthly score shows the person's full score: KPI achievement 60 (only approved KPIs count once approvals are recorded), task delivery 25 (due work done on time, 70% repetitive / 30% innovative) and supervisor assessment 15 (five ratings, 1 to 5; `supabase/kpi_assessments.sql`). A part that cannot be measured is left out and the score is marked provisional. Not built: a team-wide score table, quarter and year roll-up, and calibration.
- **Built 25 Dec 2026 (phase 3, first part):** tasks and activities carry an optional KPI link (`kpi`, the KPI code). Marking work done for sign-off needs an http(s) evidence link, or the "no evidence to link" tick, which the sign-off person sees. The evidence gate (D4, cap at 80) applies to the People Scorecard composite from January 2027; before that, the scorecard only warns. The tick is set by the employee, not the supervisor as section 7 proposes.
- The Governance RACI guide's Document Approvals tab covers governing documents only, not this daily process.

### Reporting window and revenue roll-up (added 25 December 2026)

- **Reporting window.** Reporting for a month opens on a set day of that month (27 by default) and stays open until the day before the same day of the next month: December is reported from 27 December to 26 January. A month "has ended" once its window has passed, and the past-month lock follows that. The System Admin changes the day in Admin → KPI Responses → KPI settings; day 1 gives the calendar month. Files: `supabase/kpi_report_window.sql`.
- **Limit.** While reports are kept in the Google Sheet, the window is applied by the app and by the approvals table, not by the sheet's own service.
- **Marketing-Led Revenue roll-up.** With reports kept in the MMS, each SBU's revenue is typed by its own people and everybody else's revenue KPI is filled in by the database, following the sheet's rules (enter, pair, review, copy, and sums from the SBU mapping). Reviewers can correct or lock an SBU figure. Files: `supabase/kpi_revenue.sql`, plus a private seed for the roles and mapping.
- **Not built.** A screen to edit the revenue roles and SBU mapping (they are changed in Supabase for now).

### KPI admin screens on the MMS (added 25 December 2026)

With KPI reports kept in the MMS, the System Admin can, without the Google Sheet: correct or delete a saved report (Admin → KPI Responses), set any person's KPIs, weights, monthly targets and revenue SBUs (Admin → Employee KPIs), and change who types, pairs, reviews and copies each SBU's revenue (Marketing-Led Revenue roles, on the KPI Responses page). A KPI removed from a person is switched off, not deleted, so old reports stay. File: `supabase/kpi_admin.sql`.

Not moved from the sheet: the manager check picked from a list of people's own checks is kept as a plain field; the sheet's Summary, Calendar and Form tabs; and old (demo) reports.

### Decisions taken on 25 December 2026

- **Percent KPIs.** Typing `4` or `4%` both mean 4%. This is how the form already reads them.
- **Calibration: build it in the app.** After a month is locked, Strategic Planning sees every team's supervisor ratings side by side and can change a rating with a written reason. Each change is logged. Not built yet.
- **Freeze scores at lock.** When Strategic Planning locks a month, each person's score for that month is stored and shown from then on; reopening the month lets it be worked out again. Not built yet.
- **Public holidays.** The System Admin keeps a holiday list in the app, and the 3-working-day deadlines skip those days as well as the weekend. Not built yet.
- **Overdue reminders.** An approval or revision past its deadline gets a draft-email button addressed to whoever must act. Nothing is sent automatically. Not built yet.

### Role test

`supabase/tests/kpi_role_test.sql` acts as an ordinary employee, their supervisor, a colleague, a Strategic Planning member, a System Admin, an outsider and the revenue roles, by setting the signed-in email inside the database. It covers the reporting window, the past-month lock, approvals, ratings, the month lock, the revenue roll-up and the admin functions, then rolls everything back.

### First reporting month (added 25 December 2026)

KPIs and targets start in December 2026, so nothing can be reported or sent for approval for an earlier month, by anyone, the System Admin included. The role test had shown that November 2026 was "the open month" until 27 December and accepted a report with no target. The first month is kept in `kpi_settings.first_month`; file: `supabase/kpi_first_month.sql`. Until 27 December the form shows December with a note saying when it opens.

### KPI data is hidden from guests (added 25 December 2026)

A company email address that is not on the team list signs in as a read-only guest with leadership access, so it could read every KPI report, target, approval request and rating. Now a guest reads none of them, nor the revenue roles and SBU mapping. People on the team list with oversight, leadership or admin access still read everything. The other MMS screens are unchanged. File: `supabase/kpi_hide_from_guests.sql`; the role test checks it with six "Outsider" steps.
