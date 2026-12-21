# Login & Function-Based Access — Plan

**System:** AKIJ Resource Marketing Management System (MMS) v2
**Prepared:** 20 Dec 2026 · Strategic Planning & Analysis
**Status:** Phase 1 built (v2.4, 20 Dec 2026), switched off until the Supabase project is connected. Decisions taken: Supabase; the five roles below; Md. Abir Ul Islam is System Admin; sign-in with the company Google account, email + password, or an emailed one-time code; only AKIJ company addresses are allowed (@akijresource.com and nine sister-company domains), and a company address that is not on the team list gets the read-only Leadership view (enforced on screen, in the database and by a sign-up hook); Microsoft sign-in ready to switch on. Setup steps: [`supabase/SETUP.md`](../supabase/SETUP.md).

---

## 1. The problem to solve first

Today every entry is stored **only in the browser of the person who typed it** (`localStorage`).
That has three consequences:

| Today | Effect |
|---|---|
| Data lives on each person's PC | Strategic Planning **cannot see** anyone else's activities, so oversight is impossible. |
| Anyone can pick any name in the employee search | No accountability: entries can be made "as" someone else. |
| Clearing the browser or changing PC loses the data | No backup and no audit trail. |

So "login" is really two projects:

1. **A shared database**, so everyone's entries reach one place.
2. **Login and roles** on top, deciding who can see and change what.

A login screen *without* a shared database would only look like security. Anyone can bypass rules that run only in the browser. The access rules therefore have to be enforced **on the server**.

---

## 2. Recommended approach

**Supabase** (managed Postgres + Auth + Row-Level Security), called from the existing Vercel site.

| Option | Fit | Notes |
|---|---|---|
| **Supabase (recommended)** | Best | Login, database and per-row access rules in one service. No server code to maintain. Free tier covers 59 users. Singapore region. Supports email login and Microsoft 365 sign-in. |
| Vercel + Neon Postgres + Auth.js | Good | More custom code: an API route per table, and access checks written by hand. |
| Firebase | OK | Document database; the reporting the Strategic team needs is harder to build. |
| Keep local storage + shared Excel export | Weak | No real access control; manual consolidation each month. |

**Sign-in method.** Choose one in decision D1:
- **Microsoft 365 / company email single sign-on.** Best if every marketing employee has a company account. No passwords to manage, and leavers are blocked automatically.
- **Company email + one-time login link.** No passwords; works with any email address.
- Email + password. Last resort, because it needs a reset flow and a password policy.

The enrolment ID (e.g. `569816`) stays the employee's key in the database. Email is only used to sign in.

---

## 3. Roles

Each person gets **one function** (from their JD section, already in the roster) and **one role**.

| Role | Who | In short |
|---|---|---|
| **Employee** | All 59 marketing staff | Owns their own calendar and tasks; logs operations for their own function. |
| **Function Lead** | One or two per function (the supervisors in the roster) | Everything an employee can do, for the **whole function team**: sees team calendars, assigns, signs off. |
| **Strategic Oversight** | Strategic Planning & Analysis team | **Reads every function and every employee.** Owns the cross-functional registers: objectives, risks, process architecture, governance, controls, performance, holidays, glossary. |
| **Leadership (view)** | CBDO / Head of Marketing | Read-only across everything, plus the dashboards. |
| **System Admin** | 1–2 named people in Strategic Planning | Adds and removes users, assigns roles, imports and exports, resets the year. |

Roster today: Brand 21 · Creative 13 · Motion 5 · Strategic Planning 4 · Digital 4 · PR 4 · CRM/CEC 3 · Networking/BD 3 · OOH 2 = **59**.

---

## 4. Access matrix

R = read · W = create / edit · S = sign off / approve · — = hidden

| Section | Employee | Function Lead | Strategic Oversight | Leadership | Admin |
|---|---|---|---|---|---|
| My Tasks / Calendar (own) | W | W | W | — | W |
| Team members' calendars | — | R W S (own function) | **R** (all) | R (all) | R |
| My Function workspace (own function) | W (own items), R (team items) | W S | **R** (all functions) | R | R |
| Other functions' workspaces | — | — | **R** | R | R |
| PR registers (pipeline, coverage, crisis, stakeholders, awards) | PR staff: W | PR lead: W S | R | R | R |
| Brand Custodian Gateway, Campaign register | Brand staff: W | Brand lead: W S | R | R | R |
| MarTech Stack | R | W (own function's tools) | W | R | W |
| Objectives & Risks, Process Architecture | R | R | **W** | R | W |
| Governance, Controls, Evidence, Performance | R | R (own function) | **W** | R | W |
| Control Tower / Functions Overview | own-function view | own-function view | **all functions** | all functions | all |
| Holidays, Glossary, Settings | R | R | W | R | W |
| Users & roles, import/export | — | — | — | — | W |

Decision D3: should Strategic Oversight also be able to **edit or flag** other functions' entries, or only read and comment? The recommendation is **read + comment/flag**, so every entry keeps one accountable owner.

### Task orders (built)

Every calendar activity now records a **Task objective** (Revenue, Market Share or Brand Equity), **Activity related to the task** (details) and **Evidence (if any)** (a link or note).

- **Who can send a task order** (Calendar → **Assign task**):
  - A **supervisor**, to the people who report to them. "Reports to" is the *Supervisor* field on the team list (Users & Roles), matched by name. The supervisor picks the person, then a task from that person's own task list.
  - **Strategic Planning** (function `sp`), to anyone: tick whole functions and/or individual employees, and one order goes to each person.
  - Nobody else. Leadership and guest accounts cannot send.
- **The recipient** sees a red count on the bell in the top bar (checked every minute and whenever the tab is reopened). In **Task orders → For me** they press **Receive**, which puts the activity, with its objective, details and evidence, into their own calendar.
- **The sender** sees their orders under **Sent by me** and can **Withdraw** one until it is received.
- The database enforces all of this (`public.task_orders`, `public.receive_task_order()`), and every send, receive and withdrawal goes into the audit log.
- Notifications arrive live (Supabase Realtime) in the bell, and the browser tab shows the count, e.g. "(3) AKIJ Resource …".
- **Desktop notifications:** in the bell panel, **Turn on desktop notifications** (the browser asks once). Windows then shows a notice for new tasks, status updates and sign-off results while the site is open in any tab and you are not looking at it; clicking it opens the panel. No email is sent, and nothing arrives while the site is fully closed.

### Sign-off review (built)

- The **day view** shows each activity's **Category** (✦ Innovative or Repetitive) and **Sign-off** person, with the latest review result.
- The **sign-off person** (the *Sign-off* field of the activity) is notified in the bell when the owner:
  - receives a task order;
  - changes an activity's status (with the time, and the day for repeating activities);
  - marks it **Done**. The owner is asked for evidence and a note, and the item waits for review. Cancelling puts the status back.
- In **Notifications → Sign-off** the sign-off person can **Approve**, ask for a **Revision** (a comment is required) or **Reject**, one at a time or with **Approve all / Reject all**.
- The owner sees the results in **Notifications → My reviews** and on the activity in the day view.
- **Revision checklist:** when asking for a revision, the sign-off person can tick what must be updated (Note, Evidence, Activity details, Hours, Task objective) and/or write a comment.
- **Resubmit:** in **My reviews** the owner clicks **Resubmit**; the ticked fields are required, prefilled with the current values, and must actually change. The activity is updated, and a new item goes to the sign-off person marked **Resubmitted**, showing the revision asked and **What changed** (old → new). A revision can be answered once (`prev_id`, `changes`, `revision_fields` on `signoff_events`).
- **Open activity:** rows in **My reviews** and received **Task orders** have **Open activity**, which opens the activity in the owner's calendar.
- Only status changes the owner makes on their **own** calendar send notices. The database checks that an item can only be filed about your own work, and only the named sign-off person can decide it (`public.signoff_events`, `signoff_decide()`, `signoff_mark_seen()`).

---

### People Scorecard (built)

**Control Tower → People Scorecard** scores each person on the manpower-audit rubric (section 23): effectiveness /50 + efficiency /50, composite = 70% effectiveness + 30% efficiency, same bands (Exemplary 80+, Strong 65, Adequate 50, Developing 35, Weak).

- **Effectiveness /50:** objective linkage 20 (done hours tagged Revenue / Brand Equity / Market Share; untagged counts half) + verified outcome 12 (done items approved by the sign-off person) + innovation 8 (innovative share of done hours, full at 30%) + assigned-task delivery 10 (assigned tasks done ÷ assigned tasks due, orders not yet received counted as not done).
- **Efficiency /50:** completion 12 (done ÷ due) + on time 12 (marked done on or before its date) + right first time 6 (approved without revision) + revisions per task 5 (approved ÷ (approved + revision rounds): none = full, one per task = half) + responsiveness 5 (orders received within 2 days, revisions resubmitted within 3) + evidence 5 + assigned tasks on time 5.
- **Live score only, no free marks:** scored only from what people log here. A part with nothing to measure yet (no assigned tasks, nothing decided by a sign-off person…) is left out and the dimension is scaled back to 50 from the parts that apply. Anyone with no done work in the month is *Not scored yet*. The audit score (average of R1–R3, kept in `perf_baseline`) is shown only as a reference column with the change since it.
- **Who sees it:** the person; their Function Lead (own function); oversight, admin and listed leadership (all). Unlisted company addresses see none. `perf_stats(from, to)` returns sign-off and task-order counts under the same rule. The audit scores are confidential and are loaded into the database only — never into the page or the repository.
- **Start day = sign-up day:** `employees.joined_on` is set once, on the person's first sign-in (`mark_joined()`, Bangladesh date), and never moved. Nothing before it is due or overdue; people who have not signed up show *Not signed up yet*. People who signed up before this existed were back-filled from their account creation date. The System Admin can change it in Users & Roles → Start day (for example, someone who signed in and then went on leave gets the day they are back); only admins can change it, and every change is in the audit log.
- **Leave:** the account menu (click your name/role, top right) shows role, name, email, start day, an **On leave today** button and Sign out. A request (one day or a range, up to 7 days back, 60 days long) goes to the person's recorded supervisor, or to the System Admin when none is on file (`leave_requests`, `leave_request()` / `leave_decide()` / `leave_cancel()`). The approver approves or rejects in Notifications → Leave. Approved days are striped and tagged *Leave* on the calendar and are not counted in the People Scorecard unless the work was done anyway; days asked for but not yet approved are outlined and tagged *Leave asked* (still counted until approved). Every change is in the audit log.
- **Function dashboards:** each function page has *Team performance & daily activities* — the function's effectiveness and efficiency (People Scorecard rules) and every person's daily activities, filtered by month, employee, dates, task category and status and sortable by date, employee, task, category, hours and status. Seen only by Strategic Planning & Analysis (oversight role or the SP function), management (leadership, admin) and that function's lead. SP staff can read every calendar and the sign-off counts (`es_read`, `perf_stats`), but not the confidential audit scores (`perf_baseline` is unchanged). Team lists show the team leader first (Function Lead role, else the person most of the team reports to), then by seniority of designation.
- **Documentation:** Evidence & Docs → *Submitted by employees* lists every evidence link or note people attached to their tasks, with the task, its date and when it was done. Evidence links are clickable everywhere (sign-off, day view, dashboards).
- **Guided tour:** shown once after first sign-in (15 steps, role-aware, skippable with Skip tour or Esc); replay any time from the ? button in the top bar. Seen-state is kept per person in the browser (`mms_tour_v1:<enroll>`).
- **What counts:** only the person's own activities (no owner set, or owned by them). A daily or weekly routine (usually loaded from the JD) counts only once it has been ticked done at least once; a daily routine is judged once per week — done if ticked on any day that week. One-off and monthly items count per occurrence.
- The day an activity is marked done is recorded (`doneOn`) for the on-time measure; work marked done before this release counts as unmeasured.

## 5. What changes in the app

1. **Sign-in screen** before the app loads; sign-out in the top bar; the session expires after inactivity.
2. **The employee search becomes role-aware.**
   - Employees: fixed to themselves; the box shows their own name.
   - Function Leads: can switch to members of their own function.
   - Strategic, Leadership and Admin: can switch to anyone, shown as "Viewing as X (read-only)".
3. **The sidebar is filtered by role.** Hidden sections are not loaded at all, not just greyed out.
4. **The data layer moves from browser storage to the database.**
   - Each register becomes a table, and every row carries `owner_id`, `function_key`, `created_at`, `updated_at`.
   - A local copy is kept for speed and offline reading; changes sync when the connection returns.
5. **New Strategic Oversight pages:**
   - **Compliance board:** who logged activity today or this week, by function.
   - **Overdue by function and by person.**
   - **Activity heat-map:** employee × week.
   - **Flags / comments** on any entry, with notification to its owner.
   - **Monthly export** (Excel/PDF) for the management report.
6. **Audit log:** who created, changed or deleted what, and when. It is read-only, including for Admins.

---

## 6. Security rules (non-negotiable)

- Access is enforced by **database row-level policies**, never only by hiding buttons.
- No keys or tokens in the code or the repository. Only the public "anon" key goes to the browser; all permissions come from the policies.
- Leavers: deactivate the account (sign-in blocked) but keep their records.
- Customer personal data stays out of the system (CX cases store a ticket reference only).
- Deployment credentials (GitHub, Supabase service keys) are personal, rotated regularly and never shared in chat or documents.

---

## 7. Moving existing data

1. Clean the roster:
   - Give everyone a company email.
   - Turn the free-text `supervisor` field into a link to the supervisor's employee record. Today it is inconsistent: titles only, trailing spaces, and 16 distinct values.
   - Mark the Function Leads.
2. Import the 59 profiles and their JD task calendars as the starting data.
3. On first sign-in, each person sees **"Upload my existing data from this browser"**. That sends their local entries to the database, tagged with their ID. It is a one-time step, and Strategic Planning reviews duplicates.
4. Keep the current local-only version available read-only for one month as a fallback.

---

## 8. Phases

| Phase | Work | Estimate | Exit check |
|---|---|---|---|
| **0 · Decide** | Answer D1–D6 below; clean the roster | 1 week | Signed-off role list |
| **1 · Backend** | Supabase project, tables, row-level policies, sign-in | 1 week | Policy tests pass: an employee cannot read another function's rows |
| **2 · Data layer** | Replace browser storage with database calls; offline cache; audit log | 2 weeks | All 33 sections work against the database |
| **3 · Roles in the UI** | Role-aware sidebar and employee search, sign-out, "viewing as" | 1 week | Each role tested with a test account |
| **4 · Oversight pages** | Compliance board, overdue, heat-map, flags, export | 1 week | Strategic team uses it for one weekly review |
| **5 · Pilot** | Strategic Planning + one function (e.g. Digital, 4 people) | 1–2 weeks | No data loss; feedback fixed |
| **6 · Roll-out** | All functions; one-time data upload; short training | 1 week | 59/59 signed in; first monthly report from the system |

**About 8–9 weeks end to end**, with one developer plus Strategic Planning time for decisions, testing and roll-out.

---

## 9. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| D1 | Sign-in method: Microsoft 365, email link, or password? | Microsoft 365 if all 59 have accounts; otherwise email link |
| D2 | Who are the Function Leads (name per function)? | Take from the roster supervisors, confirmed by the CBDO |
| D3 | Can Strategic Oversight edit other functions' entries, or only read + flag? | Read + flag |
| D4 | Can employees see their teammates' calendars? | Yes, read-only, within the same function |
| D5 | Who are the System Admins? | Two people in Strategic Planning |
| D6 | Hosting and data location: Supabase cloud (Singapore) acceptable to IT? | Confirm with IT before Phase 1 |
