# Sprint tracker (web version)

Static site + Supabase (Postgres). People sign in with their work email (magic link) or Google/Microsoft. No one needs a Claude account.

## Setup (about 15 minutes)
1. Create a project at supabase.com (Free plan is enough: 500 MB database, years of tasks).
2. Supabase > SQL Editor: paste `supabase.sql`, run. Then run the last statement with your own email to make yourself admin.
3. Supabase > Project Settings > API: copy the Project URL and the anon public key into `config.js`.
4. Supabase > Authentication > URL Configuration: set Site URL to the address where you host the site, and add the same address to Redirect URLs.
5. Host this folder as a static site (Cloudflare Pages, Netlify, Vercel, or an internal web server). Drag-and-drop the folder; no build step. `_headers` (security headers) works on Cloudflare Pages and Netlify.
6. Add teammates: `insert into public.allowed_emails values ('name@company.com','editor');` (roles: viewer, editor, admin). Anyone not on the list can sign in but sees nothing.

## Notes
- The anon key is public by design. Data is protected by the row level security policies in `supabase.sql`, which were tested: anonymous users and non-listed emails get nothing, viewers cannot write.
- Email sign-in links on the free Supabase mail service are rate limited. For a team, set up custom SMTP in Supabase or use Google/Microsoft sign-in (add `providers: ['google']` in `config.js`).
- Back up: Export CSV from the app every sprint; Supabase also keeps daily backups on paid plans.
- Company data: check with IT security before putting work data on a third-party service.
