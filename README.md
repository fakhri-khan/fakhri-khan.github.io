# Dr. Fakhri Alam Khan, Academic Portfolio

Static academic portfolio website for Dr. Fakhri Alam Khan.

The site is organized as full pages for About, Research, Projects, Publications, Experience, and Contact. The Publications page lists records from `publications.js` with search, year/impact-factor/quartile sorting, and transparent JCR 2026 metric notes. The CV is intentionally not published or downloadable.

## Local preview

Open `index.html` directly in a browser, or run a local server:

```bash
python3 -m http.server 8000
```

## GitHub Pages

The site is designed to publish from the repository root on the default branch. Enable GitHub Pages in the repository settings and choose the root folder as the deployment source.

## Lab attendance

Student attendance runs separately at `/attendance/`. The public lab page and primary navigation do not link to the portal. It supports multiple visits per day, separate check-in and check-out timestamps, private student histories, supervisor reports, CSV exports, and corrections with an audit record.

The interface is connected to the Supabase project BASMIR Lab Attendance (wnuutklhclrqazmlctga). The deployed database schema, account enrollment function, and tests live under supabase/ in this repository. See attendance/SETUP.html for the supervisor and student workflow.

Students activate with a private, single-use code issued by the supervisor, then sign in with email and password. This flow does not require an SMTP provider. The supervisor account is preapproved for fakhri.khan@kfupm.edu.sa and must activate using its private bootstrap code. No account passwords or plaintext activation codes belong in this repository.

Only the public project URL and publishable key appear in attendance/config.js. Server credentials remain in the Supabase Edge Function environment. Database policies restrict students to their own records. The enrollment function validates supervisor JWTs for code issuance and requires a matching, unused, unexpired activation code before creating an account.

## BASMIR Lab sections

The BASMIR Lab page displays the overview, research tracks, lab members, PI-led projects, selected publications, and research opportunities in one continuous scroll. The lab map links directly to each card. Opening or closing a map group leaves all content visible.
