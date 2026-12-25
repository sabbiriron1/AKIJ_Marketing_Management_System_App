# Switching on sign-in (Supabase): setup guide

Sign-in is **built but switched off**. Until the steps below are done, the app works exactly as before, and each person's data stays in their own browser.

People can sign in three ways, all with the same rights:

- **Continue with Google**, using their company Google account (AKIJ company addresses run on Google Workspace).
- **Email and password** with their company email. The first time, they choose **First time? Create your password**.
- **A one-time code by email**, as a backup.

**Only AKIJ company addresses are allowed:** `@akijresource.com`, `@akijcement.com`, `@akijessential.com`, `@akijair.com`, `@akijagrofeed.com`, `@akijlifecare.com`, `@akijispat.com`, `@akijlogistics.com`, `@akijmediplex.com` and `@akijce.com`. The rule is enforced in three places: the sign-in screen, the database (a Gmail or other outside address cannot be registered, and a session from one sees no data), and a Supabase sign-up hook that stops outside addresses from even creating an account (step 4b).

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

The Brand Custodians (offline and digital marketing together) and PR report each month's marketing-led revenue per SBU on the 1st–5th; their supervisor approves, asks for a revision, or rejects it in Sign-off. Every employee's Marketing-Led Revenue KPI is worked out from the approved figures (Brand, Digital and the supporting functions: Brand + PR of their SBUs; PR: PR revenue only). This is the one approved exception to the "no currency" rule; the figures are seen only by the reporting team, approvers, Strategic Planning and management.

1. SQL Editor: run `supabase/mlr.sql`, then `supabase/mlr_seed.sql`, then `supabase/mlr_digital_to_brand.sql` (all safe to re-run). The last one gives each Digital member their SBUs and the same target as in My KPIs (for each SBU, the target of whoever enters its revenue), so it needs `kpi_revenue.sql` first; run it again if those targets change. The seed loads the 11 SBUs, who covers which SBU (from the KPI sheet's "SBU Mapping" tab) and the F01 targets for Dec 2026–Mar 2027.
2. Deploy the site with `mlr.js` and `mlr_reg.js` next to `index.html` (the page loads both).
3. System Admin → Marketing Led Revenue → "Key for the Google ROMI sheet": copy the key into the ROMI Apps Script (Script Properties → `MMS_KEY`), add `MMS.gs` to that project and run `installMmsSync()` once. The ROMI Analysis sheet then gets the tab "Marketing Led Revenue" with the calculation, refreshed hourly.
4. Coverage changes: System Admin → Marketing Led Revenue → "Edit coverage".
5. How the Brand revenue is calculated: Brand Custodians do not type a revenue figure. They enter the SBU's total sales, gross profit %, one method (customer source × credit %, the share % from Strategic Planning, total sales − expected sales without marketing, or traced only) and their offline and digital campaigns (spend, staff effort, months it keeps working, traced revenue + evidence). Brand revenue = the larger of the estimate and the traced revenue; each campaign's cost is spread over its months; ROMI = (revenue × GP% − this month's cost) ÷ cost. The credit % (60) and the "Profitable" bar (20%) are under System Admin → "Calculation settings". The detailed ROMI sheet link can be attached at submission or later from the report.
7. Brand registers and zone comparison (Dec 2026): `mlr.sql` adds three tables (`mlr_demarc`, `mlr_campaigns`, `mlr_offers`) with automatic IDs (ACCL-DM-0001, ACCL-MC-26-0001, ACCL-OF-26-0001), the zone-comparison columns on `mlr_reports`, and the new checks in `mlr_submit` (zones, register items, a written reason when an item is over budget, whole-number new customers). A brand's registers can be read and changed only by its Brand Custodians (Edit coverage), the approver of those custodians, and the System Admin. A demarcation with budget on it, and a campaign or offer with reported expenses, cannot be deleted. Load a brand's demarcation from Brand → Demarcation Register (CSV: region, area, territory).
6. `mlr.sql` can be run again safely on a database that already has the first version: it adds the new columns, the `mlr_settings` table and the functions `mlr_offline_calc` and `mlr_set_link`.

## Meetings

Anyone signed in can call a meeting (Planning → Meetings, the bell's Meetings tab, or by asking MAYA "call a meeting") with whole functions and/or individual people. An online meeting needs a Google Meet or Zoom link; an offline one needs its meeting room and place. Each invited person is notified and the meeting goes straight into their calendar with its time and a Join link; they accept or decline (declining takes it off their calendar), and the organiser can cancel it for everyone.

1. SQL Editor: run `supabase/meetings.sql` (safe to re-run; run it again to add offline meetings to an older database). It adds the `meeting_invites` table, its rules, the `meeting_respond` and `meeting_cancel` functions and live notifications.
2. Deploy the site with `meetings.js` next to `index.html` (the page loads it).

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
