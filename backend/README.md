# PrintFlow API

## Project layout

- `src/app.js` and `src/server.js` — Express app and process entry point.
- `src/routes/` — API endpoint definitions.
- `src/controllers/` — request handlers and response mapping.
- `src/models/` — PostgreSQL persistence queries for users, OTP challenges, and sessions.
- `src/middleware/` — authentication and request-origin checks.
- `src/auth/` — authentication input validation and token hashing.
- `src/services/` — Termii SMS delivery.
- `src/database/` — PostgreSQL pool, migration runner, and SQL migrations.
- `tests/` — automated tests.
- `.env.example` — local environment template.

## Local setup

1. Copy `.env.example` to `.env`, set `DATABASE_URL`, and generate separate
   32-byte values for `JWT_ACCESS_SECRET` and `OTP_HASH_SECRET`.
2. Create the PostgreSQL database named in `DATABASE_URL`.
3. Run `npm run db:migrate`.
4. Start the API with `npm run dev`; production uses `npm start`.

SMS requires Termii credentials and a sender ID active for your account.
`TERMII_SENDER_ID` supplies the sender name (`from`); `talert` is shown in
Termii's API examples but is not guaranteed to be enabled for every account.
Check the sender ID status in your Termii dashboard before using it.

`TERMII_CHANNEL` is a separate setting from the sender ID. OTPs are
transactional, so keep it set to `dnd` and ask Termii to activate DND messaging
for the account. Do not switch OTPs to the `generic` channel, which Termii
documents as promotional and unsuitable for verification codes. Registration
and password-reset requests return an explicit generic response; the API does
not expose OTPs in development or production.

## Authentication routes

- `POST /api/v1/auth/register` — create an unverified student account and send a phone OTP.
- `POST /api/v1/auth/verify-phone` — verify a single-use phone OTP.
- `POST /api/v1/auth/login` — return a short-lived access token and set an HttpOnly refresh cookie.
- `POST /api/v1/auth/refresh` — rotate the refresh cookie and issue a new access token.
- `POST /api/v1/auth/logout` — revoke the current session.
- `POST /api/v1/auth/password/forgot` — send a reset OTP to the verified phone, if an account matches.
- `POST /api/v1/auth/password/reset` — verify the OTP, change the password, and revoke active sessions.
- `GET /api/v1/me` — return the authenticated profile and roles.
- `PATCH /api/v1/me` — update full name or request a phone-number change.
- `POST /api/v1/me/phone/verify` — verify a pending phone-number change.

Use the access token as `Authorization: Bearer <token>`. The refresh cookie is
restricted to `/api/v1/auth` and requires requests from the configured
`CLIENT_ORIGIN`. OTP codes are valid for 10 minutes, limited to five attempts,
and subject to a 60-second resend cooldown and five-send hourly limit.
