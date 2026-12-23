# AVENTO API

Base path `/api`. JSON in, JSON out. Errors look like `{ "error": { "code", "message", "details?" } }` (`422 validation_failed` carries per-field `details`).
Authentication is a session cookie per audience. State-changing requests must be same-origin. Prices are integer cents. Lists accept `page` and `pageSize` (≤ 50) and return `{ items, total, page, pageSize }`.

## Public
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | Liveness + DB check |
| GET | `/bootstrap` | Public settings, website content, active categories |
| GET | `/services` | Query: `q, category, city, minPrice, maxPrice, rewards=1, sort=relevance\|price_asc\|price_desc\|newest, page, pageSize`. Only approved partners' active services |
| GET | `/services/:id` | Service, partner profile, opening hours |
| GET | `/partners/:slug` | Public partner profile + services |
| GET | `/cities` | Cities that have services |

## Customer (cookie `avento_c`)
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/logout` | Register `{name,email,password,phone?}` |
| GET | `/auth/me` | `{ user \| null }` |
| PATCH | `/me` | `{name, phone}` |
| POST | `/me/password` | `{current, next}`; signs out other sessions |
| GET / PUT / DELETE | `/me/favorites[/:serviceId]` | |
| POST | `/applications` | `{serviceId, preferredAt?, note?, phone?, voucherCode?}`; validates slot and voucher server-side |
| GET | `/me/applications`, `/me/applications/:id` | Detail includes status history |
| POST | `/me/applications/:id/cancel` | Returns any applied voucher |
| POST | `/vouchers/check` | `{code, serviceId}` preview of the discount (rate limited) |
| GET | `/me/vouchers` | |

## Partner (cookie `avento_p`) — prefix `/partner`
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/password` | Register creates a *pending* business |
| GET | `/auth/me` | `{ user, partner }` |
| GET / PATCH | `/profile` | Includes `rewards_participating` |
| GET / POST / PATCH / DELETE | `/services[/:id]` | Price entered in major units (`price`); delete archives if requests exist |
| GET / PUT | `/availability` | `{windows:[{weekday 0-6, opens, closes}]}` |
| GET | `/applications?status=`, `/applications/:id` | Limited customer data until accepted |
| POST | `/applications/:id/status` | `{status: accepted\|rejected\|completed, note?}` |
| GET | `/vouchers/:code` | Verify a voucher at the counter (rate limited) |
| GET | `/analytics` | Counts, revenue, 30-day series, top services |

## Admin (cookie `avento_a`) — prefix `/admin`
Permission required in brackets.
| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login, /auth/logout, /auth/password`, `GET /auth/me, /permissions, /partner-options, /dashboard` |
| Customers `[customers.manage]` | `GET /customers`, `PATCH /customers/:id {status}` |
| Partners `[partners.manage]` | `GET /partners`, `PATCH /partners/:id {status?, rewards_participating?}` |
| Services `[services.manage]` | `GET/POST /services`, `PATCH/DELETE /services/:id` |
| Categories `[categories.manage]` | `GET /categories` (any staff), `POST`, `PATCH/DELETE /categories/:id` |
| Applications `[applications.manage]` | `GET /applications`, `POST /applications/:id/status` |
| Reward rules `[discounts.manage]` | `GET/POST /reward-rules`, `PATCH/DELETE /reward-rules/:id` |
| Vouchers `[vouchers.manage]` | `GET/POST /vouchers`, `POST /vouchers/:id/revoke`, `GET /redemptions` |
| Content `[content.manage]` | `GET/PUT /content` |
| Settings `[settings.manage]` | `GET/PUT /settings` |
| Staff `[staff.manage]` | `GET/POST /staff`, `PATCH /staff/:id`, `GET/POST /roles`, `PATCH/DELETE /roles/:id`, `GET /audit-log` |

Status codes: `400` malformed, `401` not signed in, `403` forbidden / bad origin, `404`, `409` conflict (e.g. invalid status transition), `422` validation or business rule (voucher codes: `voucher_invalid|used|expired|revoked|partner|category`), `429` rate limited or account locked.
