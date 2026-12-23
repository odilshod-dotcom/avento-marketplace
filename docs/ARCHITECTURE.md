# AVENTO architecture

AVENTO is an **intermediary marketplace**. Partners provide the services; AVENTO matches, tracks requests and runs the Rewards programme. It never takes payments and never issues insurance.

## Decisions and why

| Decision | Why | Revisit when |
|---|---|---|
| **Modular monolith** (one Node process, one API) | Fastest path to a usable, maintainable MVP. Domain code lives in `src/services/`, HTTP in `src/routes/`, so modules can be split later. | Independent scaling or separate teams per area. |
| **One API, three separate web apps** (`web/site`, `web/partner`, `web/admin`; `web/glass` is an alternative liquid-glass customer site at `/glass/`) | Matches the AVENTO / PARTNER / ADMIN split. Each front-end is static and can be hosted separately. AVENTO BOT and AVENTO CONTROL are just more clients of the same `/api`. | – |
| **SQLite (`node:sqlite`) + SQL migrations** | Zero infrastructure, transactional, one-file backups, and no native build step. `src/db.js` is the only module touching the engine. | Multiple app servers or heavy write concurrency → move to PostgreSQL (port SQL dialect in migrations, replace `db.js`). |
| **Server-side sessions in httpOnly cookies** (opaque token, SHA-256 stored) | Revocable (disable user, change password, suspend partner), no token-in-JS exposure. | Native mobile clients → add bearer-token sessions on the same `sessions` table. |
| **Separate cookie per audience** (`avento_c`, `avento_p`, `avento_a`) | A person can be signed in to the customer site and admin console simultaneously; a customer cookie can never authorise an admin route. | – |
| **Money as integer cents; times as UTC ISO strings** | No float rounding; consistent comparisons. Appointment slots are naive "provider local time" strings (see Limitations). | Multi-region → store partner timezone. |
| **No front-end framework or build step** | Small, auditable surface; all DOM output is built from text nodes (no `innerHTML`), which together with a strict CSP removes whole XSS classes. | The UI outgrows the helper kit (`web/shared/ui.js`). |

## Layout

```
src/
  app.js            Express wiring: security headers, rate limits, routers, static apps
  server.js         Boot: migrate → base data → listen
  config.js         Environment variables
  db.js             Data access + transactions (the only file that knows the DB engine)
  migrate.js        Applies src/migrations/*.sql in order, recorded in _migrations
  seed.js           Base data (idempotent) and optional demo data
  migrations/       001_init.sql …
  middleware/       auth (sessions, RBAC), common (logging, CSRF origin check, errors)
  lib/              errors, validation (zod), security (scrypt, tokens, codes), logger
  services/         Business rules: accounts, applications, vouchers, site settings
  routes/           public, customer, partner, admin
  integrations/     Interfaces for external providers (see its README)
web/
  shared/           Design system (ui.css) + UI kit (ui.js)
  site/ partner/ admin/
```

## Roles and access control

* `customer`, `partner` and `staff` are the three user kinds; each signs in through its own endpoint and gets its own cookie.
* Staff permissions come from a **role** (`roles.permissions`, a JSON list). `*` = everything. Permissions are checked per route (`requireAuth('admin', 'vouchers.manage')`). System roles cannot be edited; staff cannot change their own role.
* Partners can only read or change rows with their own `partner_id`; other partners' IDs return 404.

## Applications (bookings)

`submitted → accepted → completed`, or `rejected` / `cancelled`. Allowed transitions per actor are in `src/services/applications.js`. Partners see only a first name and last initial until they accept; the phone number is released on acceptance; customer email is never shared with partners.

## AVENTO Rewards

* **Reward rules** (admin → *Reward rules*): "when a request in category X is completed, issue a Y% / fixed voucher valid for N days, usable in category Z". Issuance is idempotent (`UNIQUE(source_application_id, rule_id)`).
* **Vouchers**: unique random codes (`AVT-XXXX-XXXX`, no ambiguous characters), single use, expiry, optional owner, optional category, optional partner list. With no partner list a voucher works only at partners with *Rewards participation* enabled.
* **Validation is server-side only.** `POST /api/vouchers/check` is a preview. The authoritative check and the single-use claim (`UPDATE … WHERE status='active' AND expires_at > now`) happen inside the same transaction that creates the application, so concurrent redemptions cannot both succeed (covered by a test).
* A voucher is **returned** if its application is declined or cancelled; `voucher_redemptions` keeps the full history (with `released_at`).
* Partners can verify a code at the counter (`GET /api/partner/vouchers/:code`) without learning who owns it.

## Limitations (known, deliberate for the MVP)

* Slot times are interpreted as the provider's local wall-clock time; lead-time checks compare against UTC. Add a partner timezone before multi-region launch.
* Notifications use a log driver (see `src/integrations/README.md`).
* No payment or insurance-issuance integration (by design: AVENTO is the intermediary).
* Single-node SQLite; see DEPLOYMENT.md for scaling notes.
