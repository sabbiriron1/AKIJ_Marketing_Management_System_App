# Switching on sign-in (Supabase): setup guide

Sign-in is **built but switched off**. Until the steps below are done, the app works exactly as before, and each person's data stays in their own browser.

People can sign in three ways, all with the same rights:

- **Continue with Google**, using their company Google account (AKIJ company addresses run on Google Workspace).
- **Email and password** with their company email. The first time, they choose **First time? Create your password**.
- **A one-time code by email**, as a backup.

**Only AKIJ company addresses are allowed:** `@akijresource.com`, `@akijcement.com`, `@akijessential.com`, `@akijair.com`, `@akijagrofeed.com`, `@akijlifecare.com`, `@akijispat.com`, `@akijlogistics.com`, `@akijmediplex.com`, `@akijce.com` and `@akijlightengineering.com`. The rule is enforced in three places: the sign-in screen, the database (a Gmail or other outside address cannot be registered, and a session from one sees no data), and a Supabase sign-up hook that stops outside addresses from even creating an account (step 4b).

**AKIJ company addresses that are not on the team list get the read-only Leadership view.** They can see every function, calendar and register, and change nothing. To give someone more, add them in Users & Roles; their own record then takes over. A person who is on the list but switched off (*Active* unticked) gets no access at all, not the Leadership view. To allow another company domain later, add it to `app.allowed_domains()` in `schema.sql` and to `allowedDomains` in the app.

It takes about 45 minutes. Steps 1–9 are done once, by the System Admin (Md. Abir Ul Islam).

---

## 1. Create the Supabase project

1. Go to <https://supabase.com> and sign up. Use a company account that IT can also reach, not a personal one.
2. **New project**:
   - Name: `akij-mms`.
   - Region: **Southeast Asia (Singapore)**, the closest to Bangladesh.
   - Set a strong database password and keep it in the company password manager. The app never uses it.
3. Wait about 2 minutes for the project to start.

## 2. Create the tables and access rules

1. In the project, open **SQL Editor → New query**.
2. Paste all of [`schema.sql`](schema.sql) and press **Run**. It should say *Success*.
3. Open a new query, paste all of [`seed.sql`](seed.sql), and press **Run**. This loads the 59 marketing employees:
   - Strategic Planning members start as **Strategic Oversight**.
   - Everyone else starts as **Employee**.
   - **Md. Abir Ul Islam** (`abirul.islam@akijresource.com`) is the **System Admin**.

Both files are safe to run again later.

## 3. Tell Supabase where the app lives

Open **Authentication → URL Configuration**:

- **Site URL:** `https://arl-marketing-management-system.vercel.app`
- **Redirect URLs:** add `https://arl-marketing-management-system.vercel.app/**` and, for testing on your PC, `http://localhost:8765/**`

## 4. Passwords: keep "Confirm email" on

Open **Authentication → Sign In / Providers → Email** and check:

- **Enable Email provider**: on.
- **Confirm email**: **on**. This matters: it proves a person owns the address before they can set a password for it. If it were off, anyone could create a password for a colleague's email.
- **Minimum password length**: 8.

Under **Authentication → Emails**, the *Confirm signup* and *Reset password* emails work as they are. You can reword them if you like.

## 4b. Block outside addresses at sign-up

`schema.sql` creates a function that refuses any address that is not an allowed AKIJ company domain, before Supabase creates the account. Company addresses not on the team list are let through and get the read-only Leadership view.

1. **Authentication → Hooks → Add hook → Before User Created**.
2. Type: **Postgres function**. Schema `public`, function `hook_before_user_created`.
3. Save.

This applies to Google, password and one-time-code sign-ups alike. Without it, an outsider still sees nothing (the database refuses them), but Supabase would keep an empty account for them.

## 5. Switch on "Continue with Google"

You need a Google account that will own the sign-in setup. A company Google Workspace account is best, if you have one.

1. Go to <https://console.cloud.google.com>. Create a project named `AKIJ MMS`.
2. **Google Auth Platform → Branding** (older consoles: *OAuth consent screen*). Fill in:
   - **App name:** `AKIJ Marketing Management System`
   - **User support email:** your email
   - **App home page:** `https://arl-marketing-management-system.vercel.app`
   - **Privacy policy link:** `https://arl-marketing-management-system.vercel.app/privacy.html`
   - **Terms of service:** leave empty (optional)
   - **Authorized domains:** add `arl-marketing-management-system.vercel.app` and your Supabase project's domain, `YOUR-PROJECT.supabase.co`
   - **Developer contact email:** your email

   Leave the logo empty. A logo makes Google ask for a review that takes days, and sign-in works without one.
3. **Audience:** if this Google Cloud project belongs to the `akijresource.com` Google Workspace (you created it signed in with your company account), choose **Internal**. Google then shows the sign-in only to accounts in that Workspace, and no publishing or Google review is needed. Sister-company addresses (`@akijcement.com` and others) work with Internal only if they are in the same Google Workspace; if they are a separate Workspace, choose **External** instead. Otherwise choose **External** and press **Publish app** → **Confirm**; the app still turns away every non-company account. While an External app says "Testing", only test users you list can sign in.
4. **Data Access:** keep the defaults (`email`, `profile`, `openid`). These basic permissions need no Google review, so the app is usable as soon as it is published.
5. **Clients → Create client** (older consoles: *Credentials → Create credentials → OAuth client ID*):
   - Type: **Web application**.
   - **Authorized JavaScript origins:** `https://arl-marketing-management-system.vercel.app`
   - **Authorized redirect URIs:** the callback address shown in Supabase under **Authentication → Sign In / Providers → Google**. It looks like `https://YOUR-PROJECT.supabase.co/auth/v1/callback`.
6. Copy the **Client ID** and **Client secret** into Supabase under **Authentication → Sign In / Providers → Google**, switch it **on**, and save.

The app already shows the Google button (`google: true` in `MMS_CLOUD_CONFIG`). Until step 5 is done, pressing it says "This sign-in option is not switched on yet". To hide the button instead, set `google: false`.

## 6. Put the 6-digit code in the sign-in email

Company mail filters (for example Microsoft Defender) often "click" links to scan them, and that can use up a one-time sign-in link before the person opens it. The app therefore also accepts the 6-digit code from the same email.

Supabase only lets you edit email templates once your own mail server is connected (step 7), so do this step after step 7. Also set **Email OTP length** to `6` under **Sign In / Providers → Email** (already done for the live project).

Then open **Authentication → Emails → Magic link or OTP** and replace the message body with:

```html
<h2>Sign in to the Marketing Management System</h2>
<p>Your sign-in code is: <strong style="font-size:20px">{{ .Token }}</strong></p>
<p>Or open this link on the same device: <a href="{{ .ConfirmationURL }}">Sign in</a></p>
<p>If you did not ask for this, ignore this email.</p>
```

## 7. Send emails through the company mail server (before rollout)

Supabase's built-in email sends only a few messages an hour. That is enough to test, but not for 59 people. Confirmation, password-reset and code emails all count towards that limit.

Before inviting everyone, ask IT for SMTP details (Microsoft 365, or a service such as SendGrid). Enter them under **Project Settings → Authentication → SMTP Settings**.

## 8. Connect the app

1. Open **Project Settings → API**. Copy:
   - the **Project URL**,
   - the **anon / public** key.

   **Never use the `service_role` key** in the app: it bypasses every access rule.
2. In `v2.0/index.html`, find `MMS_CLOUD_CONFIG` and fill in the two values:

   ```js
   const MMS_CLOUD_CONFIG = {
     url: 'https://YOUR-PROJECT.supabase.co',
     anonKey: 'eyJ...',
     google: true,
     microsoft: false
   };
   ```

   The anon key is meant to be public. The database's access rules are what protect the data.
3. Copy `v2.0/index.html` to the root `index.html`, commit, and push. Vercel deploys within a minute or two, and the live site then opens on the sign-in screen.

## 9. First sign-in and adding people

1. On the live site, choose **First time? Create your password** and use `abirul.islam@akijresource.com`. Open the confirmation email, then sign in. You can also use **Email me a one-time code instead**.
2. Go to **System → Users & Roles**:
   - Type each person's **company email** (`name@akijresource.com`). Use the *No email yet* filter to find the gaps.
   - An address can belong to only one person. Gmail and other outside addresses are refused.
   - Set **Function Leads** (role: Function Lead) for each function.
   - Set the CBDO and other heads to **Leadership (view)**.
   - Changes save straight away and take effect the next time that person opens the app.
3. New joiners: use **+ Person**.
4. Tell people how to sign in:
   - **Google:** press *Continue with Google* and pick their AKIJ company account (not a personal Gmail).
   - **Password:** press *First time? Create your password*, confirm from the email, then sign in.
   - **Forgot it?** Press *Forgot password?*, open the email on the same device, and set a new one.

   An AKIJ company address that is not on the list signs in with the read-only Leadership view. A person switched off in Users & Roles sees no data.

## 10. Moving each person's existing data

Calendars saved in a browser before sign-in are **not** uploaded automatically. Each person can upload their own:

1. Sign in on the same PC and browser they used before.
2. Go to **Settings → Your account → Upload my calendar from this browser**.

Shared registers (objectives, governance, MarTech, holidays) are published from the app's built-in content the first time an owner signs in:

- Strategic Planning publishes the shared registers.
- The first Brand member publishes the Brand registers.
- The first PR member publishes the PR registers.

---

## Who can do what

The database enforces these rules. The screen only follows them.

| Role | Sees | Can change |
|---|---|---|
| Employee | Own function + shared pages; calendars of their own function | Own calendar; their function's registers; items they logged |
| Function Lead | Same as Employee | Plus team members' calendars and items; the MarTech Stack |
| Strategic Oversight | Everything | Shared registers (strategy, governance, reference, MarTech) and own calendar |
| Leadership (view) | Everything | Nothing |
| System Admin | Everything + Users & Roles + audit log | Shared registers, users and roles. Not other people's calendars. |

Every change is written to an **audit log** that nobody, including admins, can edit. See **Users & Roles → Audit log**.

## Switching sign-in off again

Blank out `url` and `anonKey` in `MMS_CLOUD_CONFIG` and push. The app goes back to browser-only mode, and the cloud data stays in Supabase.

## Known limits (phase 1)

- When two people change **the same register** at the same moment, the second person sees the other's version and is asked to redo their change. Nothing is overwritten silently.
- Passwords are stored by Supabase, never in the app or this database's tables. Each person can reset their own password, but the admin cannot see it.
- The sign-in page can tell a visitor whether an email is registered. This allows a clear "ask the admin" message, but it also lets someone test whether an address is on the list.
- Microsoft (Azure AD) sign-in is built in, but needs IT to register the app in Azure first. Then turn it on in **Authentication → Providers → Azure** and set `microsoft: true`.

## Marketing Led Revenue (ROMI in the MMS)

The Brand Custodians (offline and digital marketing together) and PR report each month's marketing-led revenue per SBU: it opens on the 27th and is due by the 28th; their supervisor (or a System Admin) approves, asks for a revision, or rejects it in Sign-off. Every employee's Marketing-Led Revenue KPI is worked out from the approved figures (Brand, Digital and the supporting functions: Brand + PR of their SBUs; PR: PR revenue only). This is the one approved exception to the "no currency" rule; the figures are seen only by the reporting team, approvers, Strategic Planning and management.

1. SQL Editor: run `supabase/mlr.sql`, then `supabase/mlr_seed.sql`, then `supabase/mlr_digital_to_brand.sql` (all safe to re-run). The last one gives each Digital member their SBUs and the same target as in My KPIs (for each SBU, the target of whoever enters its revenue), so it needs `kpi_revenue.sql` first; run it again if those targets change. The seed loads the 11 SBUs, who covers which SBU (from the KPI sheet's "SBU Mapping" tab) and the F01 targets for Dec 2026–Mar 2027.
2. Deploy the site with `mlr.js` and `mlr_reg.js` next to `index.html` (the page loads both).
3. System Admin → Marketing Led Revenue → "Key for the Google ROMI sheet": copy the key into the ROMI Apps Script (Script Properties → `MMS_KEY`), add `MMS.gs` to that project and run `installMmsSync()` once. The ROMI Analysis sheet then gets the tab "Marketing Led Revenue" with the calculation, refreshed hourly.
4. Coverage changes: System Admin → Marketing Led Revenue → "Edit coverage".
5. How the Brand revenue is calculated: Brand Custodians do not type a revenue figure. They enter the SBU's total sales, gross profit %, one method (customer source × credit %, the share % from Strategic Planning, total sales − expected sales without marketing, or traced only) and their offline and digital campaigns (spend, staff effort, months it keeps working, traced revenue + evidence). Brand revenue = the larger of the estimate and the traced revenue; each campaign's cost is spread over its months; ROMI = (revenue × GP% − this month's cost) ÷ cost. The credit % (60) and the "Profitable" bar (20%) are under System Admin → "Calculation settings". The detailed ROMI sheet link can be attached at submission or later from the report.
7. Brand registers and zone comparison (Dec 2026): `mlr.sql` adds three tables (`mlr_demarc`, `mlr_campaigns`, `mlr_offers`) with automatic IDs (ACCL-DM-0001, ACCL-MC-26-0001, ACCL-OF-26-0001), the zone-comparison columns on `mlr_reports`, and the new checks in `mlr_submit` (zones, register items, a written reason when an item is over budget, whole-number new customers). A brand's registers can be read and changed only by its Brand Custodians (Edit coverage), the approver of those custodians, and the System Admin. A demarcation with budget on it, and a campaign or offer with reported expenses, cannot be deleted. Load a brand's demarcation from Brand → Demarcation Register (CSV: region, area, territory).
6. `mlr.sql` can be run again safely on a database that already has the first version: it adds the new columns, the `mlr_settings` table and the functions `mlr_offline_calc` and `mlr_set_link`.
8. "Could not load the register … statement timeout" (Dec 2026): run `supabase/mlr_read_speed.sql` once. It works out a person's brands once per request instead of once per row; who can see what does not change. A new install gets the same rules from `mlr.sql`.

## Brand Custodian Gateway

Run `supabase/people_profiles.sql` after `schema.sql` and `mlr.sql` (safe to re-run; it replaces the older `gateway_own_brand.sql`, which must not be run again). The enroll is each employee's unique ID:

- `employees.supervisor_enroll` links a person to their supervisor; the supervisor's name is kept in step.
- A Gateway record holds `custodianIds`. Tagged people, and their supervisor, can only give the four file links and ask for activation. The System Admin does the rest and can activate without a request.
- Tagging or removing a Brand person also adds or removes that brand in Marketing Led Revenue coverage.
- When a name changes in `employees`, saved calendars, function logs, documents and the organogram follow.
- `profile_details.sql` adds `employee_details`: an optional Role Profile and Job Description per person. Only the System Admin can change them.
- `brands_by_sbu.sql`: brands (`bizUnits` in the brand document) and their gateway records (`sbus`: one for a brand without SKUs, otherwise one per SKU). Only the System Admin changes the list.
- `brands_skus.sql` (after `brands_by_sbu.sql`): the counts in the review of every brand or SKU change, and the list of names that match no brand.
- `brand_sku_revenue.sql` (after `brands_skus.sql`, `mlr.sql`, `kpi_from_mlr.sql`, `targets_from_sbus.sql`, `mlr_read_speed.sql` and `report_deadlines.sql`; run it again after any of them): Marketing Led Revenue by SKU, registers shared by the SKUs of a brand, and renames carried into saved work. Nothing changes for a brand without SKUs.
- `cbdo_kpi.sql` (after `report_deadlines.sql`): the CBDO's KPI tab. Read and submitted only by the CBDO, the System Admin and Strategic Planning. The KPIs themselves come from a private script that is not in the repository.
- `kpi_customer_acquisition.sql` (after `kpi_revenue.sql` and `kpi_from_mlr.sql`): CRM's Customer Acquisition KPI is the sum of the Brand team's figures against the sum of their targets; CRM keeps its own weight and no longer types it.
- `showcause_chat.sql` (after `people_profiles.sql`): Showcause (send, defend, decide, negative marks) and Chat (one-to-one and groups). Everyone is told who received a showcause and why; the details and the defence are limited to the people involved and those above them. Only the members of a chat can read it.
- `showcause_marks.sql` (after `showcause_chat.sql`): the sender marks each defence from 1 to 5. Without it, decisions are saved without the mark.
- `chat_safety.sql` (after `showcause_chat.sql`, and again if that file is run again): @mentions in groups, 1,000 characters a message, 100 messages a day and 10 a minute for each person, a 150 MB stop for the chat, and the filter that refuses code, commands, risky links and secret keys.
- `chat_reactions.sql` (after `showcause_chat.sql`): emoji reactions on chat messages, one for each person on a message, 200 changes a day.
- `notices.sql` (after `people_profiles.sql` and `kpi_approvals.sql`): the custom notices of the Email Center, to everyone, functions or chosen people, with who opened them. Safe to run twice. Deploy `notices.js` with the site.
- `mms_score.sql` (after `showcause_marks.sql`, `report_deadlines.sql`, `kpi_from_mlr.sql` and `maya_learning.sql`): the one MMS score. KPI achievement in effectiveness, grace points, showcause points for Strategic Planning, the monthly and yearly leaderboard, and the "score" alerts of MAYA. Safe to run twice. Without it the score shows, but without KPI achievement, grace points and the leaderboard. Deploy `score.js` with the site.
- `bell_speed.sql` (after `kpi_approval_rules.sql`, `kpi_revision_rules.sql` and `showcause_chat.sql`; run it again after running any of them): makes the KPI approval list, the KPI revision watch and the showcause list fast. Same answers and the same access rules.
- `revenue_speed.sql` (after `brand_sku_revenue.sql`; run it again after that file): the two Marketing Led Revenue lists, fast. Same figures and the same access rules.
- `mlr_month_total.sql` (after `revenue_speed.sql` and `targets_from_sbus.sql`): the month's Marketing Led Revenue against its target on System Architecture. Gives every employee the total only. Safe to run twice; it changes no data.
- `health_check.sql` (after `bell_speed.sql` and `revenue_speed.sql`): the Health tab in the Admin Panel, for System Admins only. Backups, fix files and the guide book are in the `safety` folder.
- `architecture_figures.sql`: every active employee can read the System Architecture figures (`docs` key `architecture`). Changing them is unchanged.
- `employee_photos` holds one small profile picture per person. Only that person and the System Admin can change it.

## Meetings

Anyone signed in can call a meeting (Planning → Meetings, the bell's Meetings tab, or by asking MAYA "call a meeting") with whole functions and/or individual people. An online meeting needs a Google Meet or Zoom link; an offline one needs its meeting room and place. Each invited person is notified and the meeting goes straight into their calendar with its time and a Join link; they accept or decline (declining takes it off their calendar), and the organiser can cancel it for everyone.

1. SQL Editor: run `supabase/meetings.sql` (safe to re-run; run it again to add offline meetings to an older database). It adds the `meeting_invites` table, its rules, the `meeting_respond` and `meeting_cancel` functions and live notifications.
2. Deploy the site with `meetings.js` next to `index.html` (the page loads it).

## Email Center: report request (Marketing Led Revenue and KPIs)

The System Admin (Admin Panel → Email Center → Report request) and Strategic Planning (Email Center in the menu) send a request for a month to all of Marketing or chosen teams. Each person sees it in the bell and on the dashboard with a built-in "How to submit" guide for their role: Brand Custodians and PR first their Marketing Led Revenue, then KPIs; everyone else KPIs only. Senders track who is done, remind those who are not, and close the request. "Send by email" gives the guide PDF to download and attach, a formatted message to copy, and Gmail / mail-app links with everyone in Bcc; nothing is sent from MMS.

1. SQL Editor: run `supabase/submit_requests.sql` after `kpi_approvals.sql` and `mlr.sql` (safe to re-run).
2. Deploy the site with `requests.js` and the `guides/` folder next to `index.html` (`.vercelignore` publishes both).
3. The guide PDF is made from `docs/guides/submit-guide.html` (the command is at the top of that file). Keep its steps in the same words as `GUIDE` in `requests.js`.

## A System Admin decides every approval

Run `supabase/admin_approvals.sql` once (safe to re-run). A System Admin can then approve, send back or reject any activity sign-off and Marketing Led Revenue report along with the supervisor, never their own. KPI reports, leave and movement already allow it; the last result of the file must say `yes` in all four rows.

## Evidence requests (MAYA team performance)

Strategic Planning, the CBDO and the System Admin can ask MAYA about the team: "team performance", "who needs attention", "brand team progress today", "how is Rasel doing", "activities without evidence this week". Scores are the People Scorecard's live scores (never the confidential audit scores). Next to each done activity without evidence there is "↩ Ask for evidence" (or "Ask all"): the person gets a request in the bell's Evidence tab, opens the activity from there, adds a link or note as evidence and saves. The request then closes by itself and the person who asked is told. Employees can ask about their own score and requests only.

1. SQL Editor: run `supabase/evidence.sql` (safe to re-run). It adds the `evidence_requests` table, its rules, the `evidence_request_done` and `evidence_request_cancel` functions and live notifications.
2. Deploy the site with `evidence.js` next to `index.html` (the page loads it, and `.vercelignore` publishes it).

## MAYA in Bangla, web lookup and report questions

No database changes: nothing to run in Supabase. Deploy the site with the new `maya.js`.

- **বাংলা / English**: the **বাং** button at the top of MAYA switches her replies (and her voice) to Bangla; she remembers the choice on that browser. A question typed in Bangla gets a Bangla reply even in English mode.
- **General questions** ("what is inflation?", "photosynthesis ki", "মুদ্রাস্ফীতি কাকে বলে") that nothing in the MMS answers are looked up on Wikipedia (free, no key), with the source link. Questions that name a person, SBU, brand, page or your own work never leave the page. If the office network blocks `wikipedia.org`, MAYA simply says she is not sure.
- **Monthly Leadership Reports**: "highest ROMI SBU in November", "which SBUs have not submitted", "pending reports", "late reports in November", "total marketing led revenue this quarter", "ROMI of <SBU>". Figures come from `mlr_status` and `mlr_offline_calc`, so each person sees only what the Monthly Reports page shows them. With no month named she uses last month; totals count approved reports and show pending ones separately.
- **Evidence breakdown**: "evidence breakdown this month", "my evidence breakdown", "how many activities have evidence" — done work split into Google Drive/Docs links, Facebook, YouTube, other links and written notes. Employees see only their own.

## MAYA reads files and Google Sheets

No database changes: nothing to run in Supabase. Deploy the site with the new `maya.js`, `maya/files.js` and the `maya/vendor/` folder (about 15 MB of reading tools; `.vercelignore` already publishes everything under `maya/`).

- **How**: tap 📎 in MAYA or drop a file on her window — Excel (.xlsx, .xls), CSV, Word (.docx), PDF, or a picture (PNG, JPG, WEBP). Or paste a Google Sheet link; Sheet links on MMS pages also get a 📊 button.
- **Private by design**: the file is read inside the browser and never uploaded. The only thing fetched is a pasted Google Sheet, straight from Google. The reading tools load from our own site the first time someone opens a file, so the rest of the MMS stays as fast as before.
- **What she answers**: a summary with findings first (totals, averages, top 5, month-on-month change, negatives, unusual values, blanks, duplicates; for documents the outline, key points, money, percentages and dates), then questions such as "total revenue", "average ROMI by SBU", "top 10", "compare October and November", "which SBU grew most", "rows where ROMI below 0", "what does it say about budget". English and Bangla.
- **Limits**: 20 MB per file; 50,000 rows per sheet; 2 lakh characters per document; scanned pages are read for the first 10 pages only. Old .doc and PowerPoint files are not read — save them as .docx or PDF.
- **Google Sheets** must be shared as "Anyone with the link can view". Sheets shared only inside the company, private Sheets and files stored on Google Drive (an uploaded .xlsx or PDF) can't be opened from a link — MAYA asks the person to download the file and drop it in.
- **Scans and photos** are read with free text recognition for English and Bangla. It can misread figures, so MAYA says so under the summary. On a slow PC a 10-page scan can take a minute or two; the ⏹ Stop chip ends it.

## MAYA alerts (the bell's MAYA tab)

Run `supabase/maya_alerts.sql` once in the SQL Editor (safe to run again). It makes two tables:
`maya_alerts` (one row per person per alert) and `maya_alert_mutes` (the alert types a person
asked MAYA to stop). Each person can read and write only their own rows. Deploy `maya/alerts.js`
with the site (already covered by `!maya/` in `.vercelignore`).

How it works: there is no scheduled job. When someone opens the MMS, MAYA works out *their own*
alerts in their browser, from data they can already see, and saves them. Each alert is made once
per period, so a second tab or device shows the same alert rather than a copy.

| Alert | Who | When |
|---|---|---|
| Morning brief: open tasks today, overdue items, meetings, done work without evidence | everyone signed in (not guests) | every working day |
| Monthly Leadership Report deadline | Brand (their SBUs) and PR (all SBUs) with a report not yet sent | the 27th and the 28th, and once after that when it is late |
| KPI deadline | people with KPIs who haven't sent the month's report | 3 days before the window closes, and its last day |
| Weekly team note: done, late and without evidence, per person | anyone named as Supervisor in Users & Roles | from Sunday, about the week before |
| Figure alerts: SBU revenue or ROMI moved more than 25%, SBUs not submitted | Strategic Planning, the CBDO, the System Admin | from the 6th, about the month just reported |

People stop or restart a type by telling MAYA, for example "stop the morning brief", "mute
figure alerts", "turn the weekly note back on", or "my alerts". Before the SQL is run, alerts
still work but stay in that browser, and the MAYA tab says so.

## Extended deadlines

Run `supabase/report_deadlines.sql` once in the SQL Editor (safe to run again; run it again after
re-running `mlr.sql`, `kpi_report_window.sql` or `kpi_first_month.sql`). The System Admin then moves the last
day of one month's KPIs or Marketing Led Revenue in **Email Center → Report request → Deadlines**. Until that day
the month stays open and nothing is marked late. Without the file the normal deadlines apply.

## Marketing Led Revenue targets

Only Brand and PR have their own target. Run `supabase/targets_from_sbus.sql` once (safe to run again; run it
again after `targets_admin.sql` or `kpi_from_mlr.sql`): everybody else's target becomes the Brand targets of the
SBUs in **Edit coverage** added up, and follows every later change by itself.
