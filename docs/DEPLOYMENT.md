# Deployment, security and backups

## Run
```
npm ci --omit=dev
cp .env.example .env     # set NODE_ENV=production, COOKIE_SECURE=true, TRUST_PROXY=true, ADMIN_PASSWORD
npm run migrate && npm run seed
npm start
```
Requires Node ≥ 22.5 (built-in SQLite). Put it behind a TLS-terminating reverse proxy (Caddy, nginx, a load balancer) and set `TRUST_PROXY=true` so client IPs (rate limiting, audit log) are correct. If `ADMIN_PASSWORD` is empty the first super-admin password is random and printed once on first start. **Change it after the first sign-in.** `npm run seed:demo` refuses to run in production.

## Environment variables
See `.env.example`. Nothing secret is committed; `.env` and `data/` are git-ignored. Passwords are scrypt hashes; session tokens are stored hashed.

## Database migrations
Add `src/migrations/NNN_name.sql`. They run once, in order, in a transaction, at startup (`npm run migrate` does it explicitly). Never edit an applied migration.

## Backups
* `npm run backup` writes a consistent snapshot to `BACKUP_DIR` using SQLite's online backup API (safe while the app runs) and keeps the newest `BACKUP_KEEP` files.
* Schedule it at least daily (cron / Windows Task Scheduler / a platform scheduler) and **copy snapshots off the machine** (object storage with versioning). Keep 14 daily + 8 weekly copies.
* **Restore:** stop the app, replace `DB_PATH` with a snapshot, start the app (pending migrations apply automatically). Test a restore at least once a quarter.
* Take a manual snapshot before every deploy that includes a migration.

## Security checklist (implemented)
* scrypt password hashing, 10+ character passwords with letters and numbers, account lockout (5 failures → 15 min), constant-time login path for unknown emails.
* httpOnly + SameSite=Lax + Secure (production) session cookies; sessions revoked on password change, disable and suspension.
* Same-origin check on all state-changing API calls; strict CSP (no inline script/style), HSTS in production, `frame-ancestors 'none'` everywhere except the customer page, which Telegram Web may embed.
* Rate limits: global API, sign-in/registration, and voucher checks.
* Input validated with zod on every endpoint; SQL always parameterised; LIKE wildcards escaped; request bodies capped at 50 KB.
* Role-based access control with per-permission checks; partner data is scoped by ownership; audit log for admin changes.
* Customer privacy: partners never receive customer email; name/phone are limited until a request is accepted.
* Structured JSON logs with request IDs; unhandled errors never leak stack traces to clients.

## Before going public (not done in code)
* Terms, privacy policy and cookie notice reviewed by counsel; insurance activity must go through licensed providers.
* Email/SMS provider behind `src/integrations/notifier.js`, plus password-reset and email-verification flows (not in the MVP).
* Monitoring/alerting on `/api/health` and error logs; off-site backup automation.
* Load/penetration testing, and a decision on PostgreSQL if you will run more than one app server.
