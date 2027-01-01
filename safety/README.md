# MMS safety kit

Open `GUIDE BOOK.html` first. Every working day: double-click `2 Daily Backup.bat`.

- `sql/` : CHECK files read only, FIX files change something. Run them in the Supabase SQL Editor.
- `sql/For the LOGS page only/` : text for Supabase > Logs > Explorer.
- `scripts/` : the programs behind the .bat files.

Backups are written to `%USERPROFILE%\MMS Backups`, never in this folder. This folder is not published on the website.
After changing `supabase/bell_speed.sql` or `supabase/revenue_speed.sql`, run `node tools/make_safety_sql.js`.
