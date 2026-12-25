# PrintFlow API

## Project layout

- `src/app.js` and `src/server.js` — Express app and process entry point.
- `src/routes/` — API endpoint definitions.
- `src/controllers/` — request handlers and response mapping.
- `src/models/` — PostgreSQL persistence queries for users, OTP challenges, and sessions.
- `src/middleware/` — authentication and request-origin checks.
- `src/auth/` — authentication input validation and token hashing.
- `src/services/` — Message Central VerifyNow integration and OTP orchestration.
- `src/database/` — PostgreSQL pool, migration runner, and SQL migrations.
- `tests/` — automated tests.
- `.env.example` — local environment template.

## Local setup

1. Copy `.env.example` to `.env`; set `DATABASE_URL`, a random 32-byte
   `JWT_ACCESS_SECRET`, a base64-encoded 32-byte `DELIVERY_CODE_ENCRYPTION_KEY`,
   a base64-encoded 32-byte `STAFF_MFA_ENCRYPTION_KEY`, and Message Central
   credentials. Malware scanning is paused by default (`MALWARE_SCAN_ENABLED=false`).
   To re-enable ClamAV scanning later, set `MALWARE_SCAN_ENABLED=true` along
   with a reachable ClamAV `clamd` service via `CLAMAV_HOST` and `CLAMAV_PORT`.
   Generate encryption keys with `openssl rand -base64 32`.
2. Create the PostgreSQL database named in `DATABASE_URL`.
3. Run `npm run db:migrate`.
4. Start the API with `npm run dev`; production uses `npm start`.

Migration `013_shop_discovery_seo_notifications.sql` adds owner-managed shop
location and search metadata, plus persistent order-status notifications.
Order status changes create notifications automatically. Authenticated clients
can list them with `GET /api/v1/notifications`, mark one read with
`PATCH /api/v1/notifications/:notificationId/read`, or mark all read with
`PATCH /api/v1/notifications/read-all`. Shop owners update profile metadata and
coordinates through `PATCH /api/v1/shops/:shopId/profile`; public shop responses
include those fields for discovery and profile pages.

Provision staff accounts through the operator-only
`npm run db:provision-staff` command with `STAFF_FULL_NAME`, `STAFF_EMAIL`, and
`STAFF_PASSWORD` set in the environment. The command creates a staff account
with an authenticator factor and prints its enrollment URI once. Deliver that
URI to the staff member over a secure channel; never commit it or share it in
public hackathon materials. Staff receive access and refresh tokens only after
successful password and authenticator-code verification.

In production the refresh cookie is `SameSite=None; Secure` so it can be sent
when the frontend and API use different origins. Configure `CLIENT_ORIGIN` to
the frontend's exact HTTPS origin and `VITE_API_BASE_URL` to the API's HTTPS
base URL, including `/api/v1`. Multiple allowed browser origins can be
comma-separated; put the production frontend origin first because it is also
used to create payment-return and staff-invitation links. Browsers may block
cross-site cookies; using frontend and API subdomains of the same custom domain
avoids third-party-cookie restrictions.

Set `MESSAGE_CENTRAL_AUTH_TOKEN` to the Auth Token from your Message Central
dashboard. Keep it on the backend only; do not put it in frontend environment
variables or paste it into source control. For compatibility, the backend also
accepts the older `MESSAGE_CENTRAL_KEY` variable as the Auth Token. Configure
`MESSAGE_CENTRAL_BASE_URL` only when Message Central instructs you to use a
different API host.

### Production ClamAV on Railway

Create a separate Railway service named `clamav` from this repository and set
its Dockerfile path to `deploy/clamav/Dockerfile`. Keep the service in the same
Railway project environment as the API, use private networking, and do not
assign it a public domain. The official ClamAV image runs `clamd` on TCP port
3310, updates its signature database with FreshClam, and is configured to
accept 30 MiB streams/files (the API upload limit is 25 MiB).

Set these variables on the backend service when enabling ClamAV scanning:

```env
MALWARE_SCAN_ENABLED=true
CLAMAV_HOST=clamav.railway.internal
CLAMAV_PORT=3310
```

When `MALWARE_SCAN_ENABLED=false` (the default while paused), uploads still
require R2 storage, byte-size verification, and file-signature validation, but
skip the ClamAV socket scan and `/ready` does not require ClamAV.

Budget at least 4 GiB of RAM for ClamAV and allow several minutes for its
signature database to load after a cold start. `clamd` TCP has no
authentication, so never expose port 3310 publicly. Railway must keep both
services in the same environment; deploy the ClamAV service before setting
`MALWARE_SCAN_ENABLED=true`. When enabled, the API fails closed if ClamAV is
unreachable.

Configure the R2 bucket's CORS rules in Cloudflare Dashboard → R2 → bucket →
Settings → CORS. Start from [`deploy/r2-cors.example.json`](../deploy/r2-cors.example.json),
replace `https://YOUR-FRONTEND-DOMAIN` with the exact production hostname, and
add each exact staging or preview origin that needs uploads. Do not use
wildcard origins. The browser uploads with `PUT` and the signed `Content-Type`;
allow `PUT` and `Content-Type`. A browser CORS failure happens before the API
can scan the file. Verify a real browser upload in each environment and then
confirm the API marks it clean.

`GET /health` is a liveness check. Configure the platform to use `GET /ready`
for readiness: it checks PostgreSQL and, when `MALWARE_SCAN_ENABLED=true` in
production, ClamAV's `PONG` response.
Responses include a request ID; structured logs carry the same ID without
logging request bodies, tokens, or search terms.

### Staff scopes and operations

Migration `009_staff_admin_support.sql` creates staff scopes and support
workflow fields. Apply migrations with `npm run db:migrate` before deploying
the new API version. Existing staff are retained as administrators. New staff
must be invited by an administrator and accept the single-use link while
signed in to the invited existing account; links expire after 72 hours and
should be delivered privately. Invite acceptance creates an MFA factor and
revokes old sessions. An administrator can reset a staff member's MFA; this
revokes that member's sessions and returns a new enrollment URI once, which
must be delivered privately.

Staff scopes:

- `administrator`: user directory, all analytics, read-only order history,
  application review, support handling, staff invitations and MFA recovery.
- `reviewer`: application review and decisions.
- `support`: read-only order history and support report triage/resolution.

Order support screens do not change payment or fulfillment state. Support
report state changes and staff invitation/MFA actions are audited.

Shop staff can download the source document from a paid order in the shop
dashboard. Downloads use a short-lived signed R2 URL and require an active
shop-owner or shop-member relationship; unpaid orders do not grant the shop
document access. Customer uploads expire after seven days, so shops should
download documents promptly after payment.

Schedule the following commands in the same production environment as the API:

- `npm run db:cleanup-rider-locations` at least hourly.
- `npm run db:cleanup-uploads` at least daily.

For Railway Cron services, use `0 * * * *` for rider locations and
`30 2 * * *` for uploads (UTC). Each scheduled service needs the backend
environment variables and database access, but must not expose an HTTP domain.
Confirm each run succeeds in the platform logs.

Backups, restore drills, provider balance/delivery checks, and real-device
geolocation validation still require actions in the corresponding cloud
accounts and physical devices; repository changes cannot perform those checks.

Use the Message Central Test Pad to confirm the account can deliver to your
Nigerian number, then ensure the account has sufficient balance for real
verification messages. A successful test does not guarantee delivery on every
carrier or recipient number.

When `MALWARE_SCAN_ENABLED=true`, uploads are scanned synchronously over
ClamAV's `clamd` INSTREAM protocol before they become quoteable or
downloadable. Configure the daemon's stream limit to at least 25 MiB. If the
scanner is enabled and unavailable, the upload remains pending and the API fails
closed; do not mark it clean manually. When `MALWARE_SCAN_ENABLED=false`
(paused), uploads still validate byte size and file headers before becoming
ready. Infected, malformed, or size-mismatched objects are rejected. Schedule
`npm run db:cleanup-uploads` at least daily to delete expired objects. New
uploads expire after seven days; application evidence is extended to seven days
after a staff decision.

## Authentication routes

- `POST /api/v1/auth/register` — create a pending student account and send an OTP. The JSON body requires `fullName`, `email`, `phone`, `matricNumber`, and `password`. `phone` must be exactly 11 ASCII digits in Nigerian national format; `matricNumber` must match `^[A-Z]{3}/[0-9]{4}/[0-9]{3}$`.
- `POST /api/v1/auth/verify-phone` — verify a Nigerian phone using `phone` and `code`.
- `POST /api/v1/auth/verify-phone/resend` — resend the phone verification OTP using `phone`; subject to the existing cooldown and hourly limit.
- `POST /api/v1/auth/login` — return a short-lived access token and set an HttpOnly refresh cookie.
- `POST /api/v1/auth/password/forgot` — request a reset code by the account's verified phone.
- `POST /api/v1/auth/password/reset` — verify `email`, `code`, and `newPassword`; revoke active sessions.
- `POST /api/v1/auth/refresh` — rotate the refresh cookie and issue a new access token.
- `POST /api/v1/auth/logout` — revoke the current session.
- `GET /api/v1/me` — return the authenticated profile and roles.
- `PATCH /api/v1/me` — update the name or request a phone-number change.
- `POST /api/v1/me/phone/verify` — verify and activate a pending phone change using `code`.
- `GET /api/v1/orders/:orderId` — return an order to its owner, including the active delivery code when applicable.

Email and password remain the login credentials; the phone is used for
verification and password recovery. Phone numbers are normalized to Nigerian
E.164 format after validating the exact 11-digit input. The matric number is
stored uniquely and validated in both the API and database. Message Central
generates and validates each OTP; the backend
stores its verification ID, purpose, destination, attempts, and expiry, not the
OTP itself. The application enforces a 60-second resend cooldown, up to five
requests per phone per hour, and a five-attempt limit. OTP expiry uses the
timeout returned by Message Central.

The refresh cookie is restricted to `/api/v1/auth` and requires requests from
the configured `CLIENT_ORIGIN`. Provider credentials and provider error details
are not returned to clients. The existing OTP migration is extended by a new
forward-only migration; do not edit migrations already applied to a database.

## Rider operations

The `rider` role is the approval gate. Riders start offline and must set
`PATCH /api/v1/riders/me/availability` to `{ "online": true }` before offers
or claims are available. Accept a job with an `Idempotency-Key` header and
`{ "share_location": true }`; this records explicit tracking consent. Only one
active delivery can be assigned per rider.

Post location points to
`POST /api/v1/delivery-jobs/:jobId/location` no more often than every five
seconds. The owner polls `GET /api/v1/orders/:orderId/tracking`; it returns only
a fresh point and only to the authenticated order owner. Riders can revoke
sharing with `PATCH /api/v1/delivery-jobs/:jobId/location-consent` and
`{ "share_location": false }`. The service keeps one current point per job,
expires it after 24 hours, and deletes it immediately on consent revocation or
delivery completion. Schedule `npm run db:cleanup-rider-locations` at least
hourly for expired data on abandoned jobs.

Delivery completion credits the rider's immutable earnings ledger. Staff can
record an external payout using `POST /api/v1/riders/:riderId/payouts` with
`amount_kobo` and a unique payout `reference`; the endpoint records and
reconciles an already-sent payout but does not transfer funds. Rider withdrawals
are therefore handled outside the app today. The shop dashboard shows paid
order revenue, but shop payouts/withdrawals are not implemented. Read the
resulting balance and history summary from `GET /api/v1/riders/me/earnings`.
The selected payout rule is 100% of the customer-facing delivery fee for a
completed rider delivery. Automatic job creation from paid orders is not
connected yet, so this policy is not active until payment confirmation is
implemented.

Applications are submitted at `POST /api/v1/applications/riders` and
`POST /api/v1/applications/shops`; staff review is protected by staff MFA and
available under `/api/v1/admin/applications`. Approval grants the role and, for
shop applications, approves the associated shop in the same transaction.
Staff can browse the live user directory with `GET /api/v1/admin/users`,
including search, role filters, and offset pagination.
Server-side quotes use `POST /api/v1/quotes`; authenticated students create
unpaid orders with `POST /api/v1/orders` and an `Idempotency-Key`. Payment is
not implemented, and these orders must not be fulfilled until a verified
payment integration exists.

Run the rider PostgreSQL race/privacy test after migrations with
`RUN_POSTGRES_INTEGRATION=1 node --test tests/integration/riderPostgres.test.js`
from this directory. The regular `npm test` run skips this database-dependent
test.
