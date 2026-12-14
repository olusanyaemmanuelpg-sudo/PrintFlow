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
   a base64-encoded 32-byte `STAFF_MFA_ENCRYPTION_KEY`, Message Central
   credentials, and a reachable ClamAV `clamd` service configured by
   `CLAMAV_HOST` and `CLAMAV_PORT`. Generate encryption keys with
   `openssl rand -base64 32`.
2. Create the PostgreSQL database named in `DATABASE_URL`.
3. Run `npm run db:migrate`.
4. Start the API with `npm run dev`; production uses `npm start`.

Provision staff accounts through the operator-only
`npm run db:provision-staff` command with `STAFF_FULL_NAME`, `STAFF_EMAIL`, and
`STAFF_PASSWORD` set in the environment. The command creates a staff account
with an authenticator factor and prints its enrollment URI once. Deliver that
URI to the staff member over a secure channel; never commit it or share it in
public hackathon materials. Staff receive access and refresh tokens only after
successful password and authenticator-code verification.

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

Set these variables on the backend service:

```env
CLAMAV_HOST=clamav.railway.internal
CLAMAV_PORT=3310
```

Budget at least 4 GiB of RAM for ClamAV and allow several minutes for its
signature database to load after a cold start. `clamd` TCP has no
authentication, so never expose port 3310 publicly. Railway must keep both
services in the same environment; deploy the ClamAV service before enabling
uploads on the API. The API deliberately fails closed if ClamAV is unreachable.

Use the Message Central Test Pad to confirm the account can deliver to your
Nigerian number, then ensure the account has sufficient balance for real
verification messages. A successful test does not guarantee delivery on every
carrier or recipient number.

Uploads are scanned synchronously over ClamAV's `clamd` INSTREAM protocol before
they become quoteable or downloadable. Configure the daemon's stream limit to
at least 25 MiB. If the scanner is unavailable, the upload remains pending and
the API fails closed; do not mark it clean manually. Infected or size-mismatched
objects are rejected. Schedule `npm run db:cleanup-uploads` at least daily to
delete expired objects. New uploads expire after seven days; application
evidence is extended to seven days after a staff decision.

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
reconciles an already-sent payout but does not transfer funds. Read the
resulting balance and history summary from `GET /api/v1/riders/me/earnings`.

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
