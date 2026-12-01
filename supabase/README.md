# BASMIR Lab Attendance backend

Production project: wnuutklhclrqazmlctga, BASMIR Lab Attendance. API: https://wnuutklhclrqazmlctga.supabase.co.

The website uses static files under attendance/. The database lives in Supabase. schema.sql is the idempotent source for the hosted initialize_lab_attendance migration. It creates attendance tables, RLS policies, guarded RPCs, correction auditing, and private activation records.

Account enrollment runs in functions/lab-enrollment/. The gateway JWT check is disabled because activation is public before sign-in. The function performs its own authorization. Issuing codes requires a valid user JWT and a database supervisor check. Activation requires a random 192-bit code matching the registered email. Only SHA-256 code hashes are stored. Codes expire after seven days and can be used once. Passwords pass directly to Supabase Auth and are never logged or stored by this function.

The function uses the standard SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY environment variables supplied by Supabase. Keep server credentials there. The browser uses only the public publishable key in attendance/config.js. Allowed browser origins are https://fakhri.online and https://www.fakhri.online.

The preapproved supervisor email is fakhri.khan@kfupm.edu.sa. Its private bootstrap code is issued separately and never stored in source. The owner chooses a password on the live site. Student codes are generated from the supervisor's Students screen. Default email signup is not used by this interface. The project owner can manage account recovery in Supabase Authentication. No custom SMTP provider is configured.

Install the pinned development dependency with npm install in this directory, then run npm test. Tests use an isolated in-memory PostgreSQL engine, plus a mocked enrollment transport. They cover RLS, role restrictions, timestamps, one open visit, corrections, activation reuse, account verification, origin checks, and JWT validation.

Live verification also exercised actual Supabase Auth, student enrollment, concurrent check-in requests, two completed visits on one date, private REST reads, and blocked unauthorized writes. All temporary test accounts and attendance rows were removed afterward.


The record_attendance_request_ips migration adds nullable check_in_ip and check_out_ip columns of PostgreSQL type inet. The database captures the request address at each action, preferring the hosted gateway's cf-connecting-ip header and falling back to the first x-forwarded-for address, as documented for PostgREST requests. Missing or malformed addresses stay NULL. IPv4 and IPv6 are supported. No IP is accepted in a request body. Supervisor timestamp corrections preserve captured IPs. Existing RLS continues to restrict each student to their own rows; the supervisor log and visit export show the IP columns. Earlier records keep NULL values rather than invented addresses.


The sign-in form offers an optional Remember me checkbox. Without it, authentication tokens stay in sessionStorage. With it, the public-site client stores the auth session and a remembered email in localStorage, restores that session on a later visit, and refreshes it through Supabase Auth as needed. Signing out clears both active token stores. Signing in without Remember me also removes the saved email preference and any persistent token. Saved preference data contains only a boolean and email. The client whitelists session token fields and never persists the password in web storage.

Username/current-password autocomplete supports browser password managers. After a successful, authorized sign-in with Remember me selected, supporting browsers receive a PasswordCredential through their native credential manager. The embedded interface uses the same-origin top-level lab page for this optional API. Browser support, user choice, or password-manager settings can decline storage without interrupting sign-in.

Student check-in requires a work description. The require_check_in_work_description migration rejects missing, null, empty, and whitespace-only descriptions in the guarded database function. The form also marks this field required and validates trimmed input before any check-in request. The existing 1,000-character limit remains. Past records are unchanged.
