# Dr. Fakhri Alam Khan, Academic Portfolio

Static academic portfolio website for Dr. Fakhri Alam Khan.

The site is organized as full pages for About, Research, Projects, Publications, Experience, and Contact. The Publications page contains 57 records from the CV with search, year/impact-factor/quartile sorting, and transparent JCR 2026 metric notes. The CV is intentionally not published or downloadable.

## Local preview

Open `index.html` directly in a browser, or run a local server:

```bash
python3 -m http.server 8000
```

## GitHub Pages

The site is designed to publish from the repository root on the default branch. Enable GitHub Pages in the repository settings and choose the root folder as the deployment source.

## Lab attendance

Student attendance opens within the BASMIR Lab page at `/basmir/#lab-attendance`. There is no separate Attendance item in the primary navigation. The internal interface loads only when its section is expanded. Old `/attendance/` bookmarks redirect to this section. It supports multiple visits per day, separate check-in and check-out timestamps, private student histories, supervisor reports, CSV exports, and corrections with an audit record.

The site serves the static interface. Live accounts and shared records require the Supabase database setup described in `attendance/SETUP.html`. The database scripts are included in the separately supplied `Lab_Attendance_Website.zip` package.

Set the project's Site URL and allowed redirect URL to `https://fakhri.online/basmir/`. The attendance configuration uses this same URL for email confirmation and password recovery; the lab page relays those callbacks to the embedded interface through URL fragments. Add only the project's public publishable key and URL to `attendance/config.js`. Never commit a secret or service_role key. Keep email confirmation enabled and configure SMTP for student confirmation and password-reset emails.

Without a configured database, the portal clearly identifies itself as a preview and records only fictional demo visits in the visitor's browser. Demo records are separate from live attendance.

