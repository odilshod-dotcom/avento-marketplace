# AVENTO

> **Experimental version.** The news carousel is the first thing on the home page. Not deployed to the live site; the current version is on the `main` branch.

A service marketplace connecting customers with independent providers (insurance, vehicle check-ups, repair, car wash, tires, road assistance, detailing). AVENTO is the intermediary: partners deliver and price the services.

Three web apps share one API:

| App | URL | Purpose |
|---|---|---|
| Marketplace | `/` | Discover services, send requests, track status, favourites, vouchers |
| Partner | `/partner/` | Services & pricing, opening hours, incoming requests, voucher verification, analytics |
| Admin | `/admin/` | Customers, partners, services, categories, applications, reward rules, vouchers, content, settings, employee roles, audit log |

## Quick start (local)
```
npm install
cp .env.example .env          # optional; set ADMIN_PASSWORD for a known admin password
npm run seed:demo             # categories, roles, admin user, reward rule + demo providers
npm run dev                   # http://localhost:3000
npm test
```
Demo logins (only after `seed:demo`, password `Demo-pass-123`): `customer@demo.avento.local`, `partner1@demo.avento.local` … `partner6@…`. Admin: `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env` (or the random password printed on first seed).

Docs: [architecture & decisions](docs/ARCHITECTURE.md) · [API](docs/API.md) · [deployment, security, backups](docs/DEPLOYMENT.md) · [integrations](src/integrations/README.md)

## Customer site, cart and promotions
The site at `/` shows the company, main products (most requested services) and promotions, then the catalog. Browsing is public; adding to the cart and sending a request need an account. The cart is a saved list per customer (`/api/me/cart`); each service is still requested separately. Promotions and the "About" text are managed in the admin panel (Promotions, Website content). Public endpoints: `GET /api/promotions`, `GET /api/featured`.

News (carousel at the top of the home page, `#/news`) is managed in the admin panel under News, including the cover picture. The section is hidden while there is no published news. Public endpoints: `GET /api/news`, `GET /api/news/:id`.

## Telegram bot
The bot opens the customer site as a Telegram Mini App. Setup: [docs/TELEGRAM.md](docs/TELEGRAM.md).

## Ubuntu Server
See [docs/UBUNTU.md](docs/UBUNTU.md) and the `deploy/` folder (install script, systemd units, nginx config, daily backup timer).
