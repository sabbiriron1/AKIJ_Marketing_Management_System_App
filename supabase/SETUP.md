# Switching on sign-in (Supabase): setup guide

Sign-in is **built but switched off**. Until the steps below are done, the app works exactly as before, and each person's data stays in their own browser.

It takes about 30 minutes. Steps 1–6 are done once, by the System Admin (Md. Abir Ul Islam).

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

## 4. Put the 6-digit code in the sign-in email

Company mail filters (for example Microsoft Defender) often "click" links to scan them, and that can use up a one-time sign-in link before the person opens it. The app therefore also accepts the 6-digit code from the same email.

Open **Authentication → Emails → Magic Link** and replace the message body with:

```html
<h2>Sign in to the Marketing Management System</h2>
<p>Your sign-in code is: <strong style="font-size:20px">{{ .Token }}</strong></p>
<p>Or open this link on the same device: <a href="{{ .ConfirmationURL }}">Sign in</a></p>
<p>If you did not ask for this, ignore this email.</p>
```

## 5. Send emails through the company mail server (before rollout)

Supabase's built-in email sends only a few messages an hour. That is enough to test, but not for 59 people.

Before inviting everyone, ask IT for SMTP details (Microsoft 365, or a service such as SendGrid). Enter them under **Project Settings → Authentication → SMTP Settings**.

## 6. Connect the app

1. Open **Project Settings → API**. Copy:
   - the **Project URL**,
   - the **anon / public** key.

   **Never use the `service_role` key** in the app: it bypasses every access rule.
2. In `v2.0/index.html`, find `MMS_CLOUD_CONFIG` and fill in the two values:

   ```js
   const MMS_CLOUD_CONFIG = {
     url: 'https://YOUR-PROJECT.supabase.co',
     anonKey: 'eyJ...',
     microsoft: false
   };
   ```

   The anon key is meant to be public. The database's access rules are what protect the data.
3. Copy `v2.0/index.html` to the root `index.html`, commit, and push. Vercel deploys within a minute or two, and the live site then opens on the sign-in screen.

## 7. First sign-in and adding people

1. On the live site, sign in with `abirul.islam@akijresource.com`. Open the link in the email, or type the 6-digit code.
2. Go to **System → Users & Roles**:
   - Type each person's **sign-in email**. Use the *No email yet* filter to find the gaps.
   - Set **Function Leads** (role: Function Lead) for each function.
   - Set the CBDO and other heads to **Leadership (view)**.
   - Changes save straight away and take effect the next time that person opens the app.
3. New joiners: use **+ Person**.
4. Everyone can now sign in. Anyone whose email is not on the list is told to ask the System Admin.

## 8. Moving each person's existing data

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
- The sign-in page can tell a visitor whether an email is registered. This allows a clear "ask the admin" message, but it also lets someone test whether an address is on the list.
- Microsoft (Azure AD) sign-in is built in, but needs IT to register the app in Azure first. Then turn it on in **Authentication → Providers → Azure** and set `microsoft: true`.
