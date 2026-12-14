# PrintFlow OAU: Backend and Data Requirements

## 1. Purpose and product scope

This document records the backend requirements and current implementation for
PrintFlow OAU. Student ordering, shop price comparison, tickets, shop
operations, rider workflows, role applications, and staff review are partly or
fully API-backed. Novac sandbox checkout and verified payment-backed delivery
job creation are implemented; production payments and deployment still require
operational verification.

The backend must provide persistent records, trusted server-side pricing and
state transitions, secure access to uploaded documents, and reliable payment
and delivery workflows. Payments are sandbox-only and use Novac hosted
checkout.

### 1.1 Current implementation baseline

The repository contains a React 19 + Vite 8 frontend and a separate Express
backend with PostgreSQL migrations and API-backed authentication, shop
operations, rider operations, uploads, applications, quotes, orders, tracking,
signed delivery handoff validation, support reports, and scoped staff
operations. Novac sandbox payment confirmation creates delivery jobs
transactionally for paid delivery orders.

The current state is:

| Route | Current behavior | Remaining work |
| --- | --- | --- |
| `home` | Approved shops and saved prices/availability load from the API. | Verify production shop records and saved prices. |
| `order` | Private uploads are ClamAV-scanned; quotes, orders, and Novac hosted sandbox checkout are server-backed. | Configure test keys/webhook and run success, failure, replay, and mismatch scenarios. |
| `ticket` | Owner-authorized order details/events, location polling, persistent support reports, and signed delivery QR for eligible paid jobs. | Review support-action audit coverage; pickup QR is not implemented. |
| `vendor` | Shop membership, versioned prices/availability, shop-scoped orders, and authorized transitions use the API. | Verify paid-order fulfillment in the sandbox. |
| `rider` | Offers, earnings, delivery claims, pickup/completion, consented location, QR-plus-code handoff, and paid-order delivery jobs use APIs. | Device-test consent/geolocation and ensure cleanup runs hourly. |
| `login` | Student and staff sign-in use backend password flows; staff require TOTP and registration uses Message Central OTP. | Confirm production SMS setup and MFA recovery. |
| `forgot-password` / `reset-password` | Forms call backend SMS OTP routes and session revocation. | Test production SMS delivery and operational recovery. |
| `apply-rider` / `apply-shop` | Private scanned evidence, policy acceptance, applications, scoped staff decisions, and role grants are persistent. | Add withdrawal/aging policy and broader audit review. |
| `staff` / `admin` | Staff MFA, scoped roles/invitations/recovery, application review, user directory, live orders/analytics, and support triage are API-backed. | Complete access review and broader audit coverage. |
| `account` | Profile, role data, application status, and sign-out use authenticated backend APIs. | Test session and recovery behavior in the production environment. |

Novac is selected for the sandbox integration only. The backend accepts only
Novac test keys; no production payment credentials or live charges are enabled.
It verifies transaction reference, amount, currency, test domain, and status
with Novac before changing order state. Webhook payloads are treated only as
signals to verify a stored transaction with Novac; browser redirects are not
proof of payment. Demo QR patterns and fixed delivery codes have been removed.
The delivery QR is a short-lived signed token used only for rider handoff and
is not a pickup ticket.
The selected rider payout policy is 100% of the customer-facing delivery fee
for a completed rider delivery; a paid delivery order receives one delivery job
with that payout value.

Current implementation notes: authenticated users can create quotes/orders and
start Novac sandbox checkout using the server-stored order total. The frontend
never sets payment status. Apply migration 010 before enabling checkout. Upload
completion requires a configured ClamAV scanner and fails closed if unavailable.
Application evidence is retained while pending and for seven days after a
decision; unattached uploads expire after seven days.

## 2. PostgreSQL requirement

> “For our parent, we need to use Postgress db to prevent race condition.”

Treat this as a requirement to use **PostgreSQL as the authoritative database**
for the parent application/backend and its transactional business data.
PostgreSQL is a good choice, but using PostgreSQL alone does not prevent race
conditions. Prevent them with database constraints, transactions, atomic
conditional updates, appropriate row locks, and idempotent request handling.
Use the narrowest concurrency mechanism that correctly protects each operation;
do not make every request `SERIALIZABLE` by default.

Recommended baseline:

- PostgreSQL 16 or newer, managed with automated backups and point-in-time
  recovery.
- Use a supported migration tool and apply migrations during deployment.
- Use `READ COMMITTED` for ordinary requests.
- Use transactions and row-level locks for payment/order transitions and
  other competing updates.
- Use unique constraints as the final guard against duplicate users,
  applications, payment references, and webhook events.
- Retry transactions that fail with serialization/deadlock errors only when
  the operation is safe to retry and has an idempotency strategy.
- Do not use in-memory React state as the source of truth for balances,
  approvals, order status, or payment status.

## 3. Suggested architecture

1. **React web client**: user interface only; never decides whether a payment
   succeeded or whether a user may access a role.
2. **HTTPS API**: validates input, authenticates the caller, enforces
   authorization, and owns business rules.
3. **PostgreSQL**: source of truth for accounts, roles, shops, applications,
   quotes, orders, payments, delivery jobs, audit records, and idempotency.
4. **Private object storage**: uploaded print files and application documents.
   Store object keys and metadata in PostgreSQL, not file contents.
5. **Payment provider**: hosted checkout or provider tokenization; provider
   webhooks notify the backend of payment events.
6. **Background worker and queue**: file scanning/deletion, notifications,
   payment reconciliation, and other retryable asynchronous work.

The browser must call the API; it must not connect directly to PostgreSQL or
contain database credentials, payment secrets, or staff secrets.

## 4. API conventions

- Prefix endpoints with `/api/v1`.
- Use JSON for API payloads and standard HTTP status codes.
- Validate all request bodies, path IDs, pagination values, and uploaded files
  on the server.
- Use UUIDs for public resource identifiers; keep sequential internal IDs
  private if desired.
- Return stable machine-readable errors, for example:

  ```json
  {
    "error": {
      "code": "ORDER_STATE_CONFLICT",
      "message": "This order can no longer be changed."
    }
  }
  ```

- Paginate list endpoints with `limit` and an opaque `cursor`; cap page size.
- Use `Idempotency-Key` for operations that create orders, checkout sessions,
  payment intents, or delivery claims. Store the key, caller, endpoint, request
  hash, and result. Reusing the key with a different request body must return a
  conflict.
- Use optimistic concurrency (`version` or `If-Match`) where users edit the
  same mutable resource, or use row locks when the operation must be atomic.
- Never accept client-provided totals, payment status, role status, or order
  status as authoritative.

## 5. API inventory

### Authentication and account

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/auth/register` | Create a student account and send a phone verification code by SMS. |
| `POST /api/v1/auth/verify-phone` | Verify a single-use SMS code for the submitted Nigerian phone number. |
| `POST /api/v1/auth/login` | Authenticate with email and password; require verified phone. |
| `POST /api/v1/auth/logout` | Revoke the current refresh/session token. |
| `POST /api/v1/auth/refresh` | Rotate a refresh token and issue a new short-lived access token/session. |
| `POST /api/v1/auth/password/forgot` | Return a generic response and send a reset code by SMS to the verified phone, if the account exists. |
| `POST /api/v1/auth/password/reset` | Validate a single-use SMS code, set a new password, and revoke active sessions. |
| `GET /api/v1/me` | Return the authenticated user's profile and effective roles. |
| `PATCH /api/v1/me` | Update the user's name or request a phone-number change; a new phone remains pending until verified. |
| `POST /api/v1/me/phone/verify` | Verify and activate a pending phone-number change. |

Email and password remain the login credentials; the phone is used for
verification and password recovery. Store Nigerian phone numbers in E.164
format. Message Central generates and validates six-digit verification codes; the
backend stores provider verification IDs, not the OTPs. Configure the
Message Central account for Nigerian delivery and verify its live delivery
settings before launch. Never expose OTPs in API responses or logs.

Hash passwords with Argon2id (or the organization-approved password-hashing
algorithm); never store plaintext or reversible passwords. Do not treat the
prototype's demo OTP values as real authentication.

The initial auth migration contains legacy email-verification columns and a
token table. The current phone-verification flow does not use them; retain them
until any existing database has been reviewed before removing them in a future
migration.

### Shops, prices, and comparison

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/shops` | List active, approved, online shops with public location/rating data. |
| `GET /api/v1/shops/me` | List shops managed by the authenticated shop owner. |
| `GET /api/v1/shops/{shopId}` | Show a public shop profile. |
| `GET /api/v1/shops/{shopId}/prices` | Return the shop's current supported prices and delivery options. |
| `PUT /api/v1/shops/{shopId}/prices` | Shop owner updates prices; require ownership and validate non-negative values. |
| `PATCH /api/v1/shops/{shopId}/availability` | Shop owner sets online/offline availability. |
| `POST /api/v1/quotes` | Calculate a server-side price quote from document metadata, specs, shop, and delivery destination. |

Quotes should have an expiry, immutable line-item breakdown, currency, and
price-version reference. The server must calculate prices; checkout must reject
an expired quote or a changed price and ask the client to obtain a new quote.

### Document uploads and print orders

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/uploads` | Request a short-lived, restricted upload URL and create a pending upload record. |
| `POST /api/v1/uploads/{uploadId}/complete` | Confirm upload completion and synchronously scan with configured ClamAV; scanner failure blocks use. |
| `GET /api/v1/orders` | List the authenticated user's orders with cursor pagination. |
| `POST /api/v1/orders` | Create an order from a scan-clean upload and current quote. Require an idempotency key. |
| `GET /api/v1/orders/{orderId}` | Return authorized order details and current status. |
| `GET /api/v1/orders/{orderId}/events` | Read order status history; optional SSE/WebSocket can provide live updates. |
| `GET /api/v1/orders/{orderId}/tracking` | Return the fresh rider location to the order owner only. |
| `POST /api/v1/orders/{orderId}/reports` | Create a persistent owner support report. |
| `GET /api/v1/orders/{orderId}/reports` | List the order owner's support reports. |

`POST /api/v1/quotes` calculates a 15-minute quote from the current shop price
version, the uploaded document, page count, print options, and destination.
The client supplies print specifications, never monetary totals. The page
count is currently customer-entered and therefore must be verified operationally
before fulfillment.

Files should be private, encrypted at rest, size-limited, type-checked by
content (not only extension), malware-scanned, and served through short-lived
signed URLs after authorization. Current scanning uses ClamAV synchronously
with content-based checks for supported PDF, JPEG, PNG, and DOCX uploads.
Unattached uploads expire after seven days. Application evidence is retained
while pending and for seven days after a decision. Production ClamAV and
storage configuration still require deployment verification.

### Payments

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/orders/{orderId}/payments` | Create/reuse a hosted Novac sandbox checkout using the stored order amount. |
| `POST /api/v1/orders/{orderId}/payments/verify` | Verify a pending payment server-to-server for the order owner. |
| `POST /api/v1/payments/novac/webhook` | Validate the event shape and verify its stored transaction reference directly with Novac before applying it. |
| `POST /api/v1/orders/{orderId}/refunds` | Planned; refunds are not implemented. |
| `POST /api/v1/internal/payments/reconcile` | Planned; scheduled reconciliation is not implemented. |

Never expose a client endpoint that sets `paid=true`. A browser redirect after
checkout is not proof of payment. Confirm payment only from the verified
Novac transaction response. Webhook processing and browser-return verification
are idempotent; paid delivery orders create one job with the full delivery-fee
payout.

#### Sandbox setup

- Add the Novac **test** public and secret keys to the backend secret store as
  `NOVAC_TEST_PUBLIC_KEY` and `NOVAC_TEST_SECRET_KEY`. Never put either key in
  frontend environment variables or share them in chat.
- Apply migration `010_novac_sandbox_payments.sql` to the intended database
  before using checkout. `npm run db:migrate` applies every unapplied migration.
- Configure the Novac **test webhook** in the dashboard to
  `https://<public-api-host>/api/v1/payments/novac/webhook`.
- Webhook payloads are not trusted as proof of payment. The backend only applies
  transaction details returned by Novac's server-to-server verification API.
- Test cards and OTP values are listed in
  [Novac's testing guide](https://developer.novacpayment.com/docs/api-basics/testing).
  They are entered only on Novac's hosted checkout.
- Refunds, live keys, live charges, payouts, and settlement are not enabled.

### Shop operations

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/shops/{shopId}/orders` | List orders for an authorized shop. |
| `POST /api/v1/orders/{orderId}/transitions` | Request a permitted shop status transition, such as accepted, printing, ready, or handed to rider. |
| `GET /api/v1/shops/{shopId}/dashboard` | Return counts and revenue summaries derived from authorized records. |

The server validates the current state and actor for every transition. Store
the transition in the status history in the same transaction as the state
update.

### Rider operations

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/rider/offers` | List eligible delivery offers for an approved, online rider. |
| `GET /api/v1/riders/me/availability` | Return the authenticated rider's online/offline state. |
| `PATCH /api/v1/riders/me/availability` | Set `{ "online": true|false }`; going offline is blocked while a delivery is active. |
| `POST /api/v1/delivery-jobs/{jobId}/claim` | Atomically claim a job; require an idempotency key and `{ "share_location": true }` consent. |
| `GET /api/v1/delivery-jobs/{jobId}` | Return route details only to the rider assigned to that active job. |
| `POST /api/v1/delivery-jobs/{jobId}/pickup` | Confirm pickup by the assigned rider. |
| `PATCH /api/v1/delivery-jobs/{jobId}/location-consent` | Grant or revoke tracking consent during an active delivery; revocation deletes the current point. |
| `POST /api/v1/delivery-jobs/{jobId}/location` | Submit one current point at most every five seconds; points expire after 24 hours and are deleted on completion. |
| `POST /api/v1/delivery-jobs/{jobId}/complete` | Verify a single-use delivery code and complete delivery. |
| `GET /api/v1/orders/{orderId}/tracking` | Return a fresh point only to the order owner while the delivery is active and sharing is enabled. |
| `GET /api/v1/riders/me/earnings` | Return ledger-backed earned, paid, available balance, and completed job counts. |
| `POST /api/v1/riders/{riderId}/payouts` | Staff-only ledger record for a payout already sent externally; this endpoint does not transfer funds. |

`rider` role assignment is the approval gate. Riders start offline and must
explicitly go online before offers or claims are available. At most one active
delivery can be assigned to a rider. The tracking endpoint exposes no rider
identity and considers points older than 90 seconds stale. Schedule
`npm run db:cleanup-rider-locations` at least hourly to physically delete
expired points left by abandoned deliveries.

Never return a delivery code in a rider offer or public endpoint. Store only a
secure hash of the code, compare in constant time, limit attempts, expire it,
and invalidate it after successful use.

### Role applications and staff administration

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/applications/shops` | Submit a shop application and private document references. |
| `POST /api/v1/applications/riders` | Submit a rider application and private document references. |
| `GET /api/v1/applications/me` | Return the caller's application status. |
| `GET /api/v1/admin/applications` | List/filter applications; require staff authorization and audit the access. |
| `GET /api/v1/admin/applications/{applicationId}` | View application details and authorized document links. |
| `POST /api/v1/admin/applications/{applicationId}/decision` | Approve or reject with reason; require reviewer permissions and audit trail. |
| `GET /api/v1/admin/users` | Search/filter users with cursor pagination; require user-read permission. |
| `GET /api/v1/admin/users/{userId}` | View an authorized user profile and role/status summary. |
| `GET /api/v1/admin/users/{userId}/orders` | View that user's order history, including completed orders; support status/date filters and pagination. |
| `GET /api/v1/admin/orders` | Search/filter orders across users by status, shop, rider, and date range. |
| `GET /api/v1/admin/analytics/overview` | Return aggregated order, completion, value, user, shop, and rider metrics for an authorized date range. |
| `POST /api/v1/admin/staff` | Create/invite staff; restricted to a staff administrator. |
| `PATCH /api/v1/admin/staff/{staffId}/roles` | Grant/revoke staff permissions with audit trail. |
| `GET /api/v1/admin/audit-events` | Search security-sensitive administrative events. |

Admin access must be checked by the API on every request. Hiding an admin link
in the React navigation is not authorization. Require staff MFA, least-privilege
permissions, short sessions, and audit records for review, decisions, exports,
and role changes. User/order detail responses must expose only fields required
for an operational task; never return password/session secrets or unrestricted
identity-document and print-file URLs. Analytics must be aggregated server-side
from authorized records, use explicit date/time-zone boundaries, and must not
be calculated from client-provided totals.

## 6. PostgreSQL tables

Use `uuid` primary keys, `timestamptz` timestamps, foreign keys, explicit
constraints, and migrations. Use `numeric` only where fractional precision is
necessary; for NGN monetary values store integer minor units (kobo) in
`bigint`, with the currency recorded explicitly.

### Identity and access

- **users**: `id`, normalized unique `email`, unique Nigerian `phone` in E.164
  format, `pending_phone` for an unverified profile change, `full_name`,
  `password_hash`, `phone_verified_at`, `account_status`, `created_at`,
  `updated_at`.
- **otp_challenges**: `id`, `user_id`, purpose (`phone_verification`,
  `phone_change`, or `password_reset`), destination phone, HMAC code hash,
  expiry, attempt count, consumed timestamp, and creation timestamp. Do not
  store the raw code.
- **sessions** (or `refresh_tokens`): `id`, `user_id`, hashed token identifier,
  expiry, revocation timestamp, device metadata, created timestamp.
- **roles**: `id`, unique `name` (`student`, `shop_owner`, `rider`, `staff`).
- **user_roles**: `user_id`, `role_id`, optional `resource_type` and
  `resource_id` for shop-scoped membership, `granted_by`, `granted_at`,
  `revoked_at`; enforce a unique active grant for the same scope.
- **staff_mfa_factors**: staff `user_id`, factor type, encrypted secret or
  provider reference, created/verified/revoked timestamps. Avoid storing
  recoverable MFA secrets unless they are encrypted with managed keys.

### Shops and pricing

- **shops**: `id`, `owner_user_id`, `name`, `address`, campus coordinates if
  needed, phone, `approval_status`, `availability_status`, rating aggregates,
  `created_at`, `updated_at`.
- **shop_members**: `shop_id`, `user_id`, membership role, active timestamps;
  supports shop staff without sharing owner credentials.
- **shop_prices**: `id`, `shop_id`, `version`, `black_white_per_page_kobo`,
  `colour_per_page_kobo`, `spiral_per_copy_kobo`,
  `hardcover_per_copy_kobo`, supported sizes/options, effective timestamps,
  `updated_by`; price values must be non-negative.
- **shop_delivery_options**: `id`, `shop_id`, delivery type, fee in kobo,
  service areas, enabled flag.

Retain price versions. An order references the exact price version used rather
than changing its historical total when a shop edits prices.

### Applications and verification

- **role_applications**: `id`, `user_id`, `application_type` (`shop` or
  `rider`), `status` (`pending`, `approved`, `rejected`, `withdrawn`),
  submitted fields as validated columns or a carefully versioned JSONB
  document, reviewer ID, decision reason, submitted/decided timestamps.
- **application_documents**: `id`, `application_id`, private object key,
  document type, content type, size, scan status, uploaded timestamp,
  retention/deletion timestamp.
- Add a partial unique index so each user can have at most one active
  application of a type, if that matches product policy.

### Uploads, quotes, and orders

- **uploads**: `id`, `user_id`, private object key, original filename,
  detected media type, byte size, scan status, lifecycle status,
  `created_at`, `expires_at`, `deleted_at`.
- **quotes**: `id`, `user_id`, `shop_id`, `shop_price_version`, specs snapshot,
  itemized amount in kobo, currency, expiry, creation timestamp.
- **orders**: `id`, public order number (unique), `user_id`, `shop_id`,
  `upload_id`, `quote_id`, immutable specs and price snapshots, subtotal,
  delivery fee, total (all kobo), currency, fulfillment mode, destination,
  current status, `version`, timestamps.
- **order_status_events**: `id`, `order_id`, previous status, new status,
  actor user/system ID, reason/metadata, timestamp. Append-only.

Use `CHECK` constraints for valid non-negative monetary values and valid
enumerated states (or PostgreSQL enum types if migration policy supports them).
Use foreign keys with intentional deletion behavior; do not cascade-delete
financial records.

### Payment and financial records

- **payments** (migration 010): one record per Novac checkout attempt, with a
  unique transaction reference, user-scoped idempotency key, amount in kobo,
  NGN currency, sandbox domain, status, and hosted checkout URL. A partial
  unique index allows only one active attempt per order.
- **payment_provider_events** (migration 010): unique payment/status pairs
  prevent duplicate provider events from applying fulfillment effects twice.
  Raw webhook payloads, card details, and secrets are not stored.
- **refunds**: `id`, payment ID, provider refund reference, amount in kobo,
  status, reason, requested/processed timestamps, actor ID.
- **ledger_entries**: immutable double-entry or balanced journal entries for
  captured payments, refunds, shop payable, platform fees, and rider earnings.
  Include account, transaction/reference, direction, amount, currency, and
  creation timestamp. Define reconciliation rules with finance before launch.
- **idempotency_keys**: caller/user, key, endpoint, request hash, response
  status/body reference, created/expiry timestamps; unique on caller + key +
  endpoint scope.

Do not use a mutable `balance` column as the only financial record. Derive
balances from ledger entries or maintain a cached balance updated in the same
transaction and periodically reconcile it.

### Delivery and audit

- **delivery_jobs**: `id`, `order_id` (unique when one delivery per order),
  `status`, assigned `rider_user_id` nullable, delivery fee and rider payout
  snapshot in kobo, pickup/destination, claim/pickup/completion timestamps,
  delivery-code hash, expiry and failed-attempt count, `version`.
- **delivery_locations**: `id`, delivery job, rider, latitude, longitude,
  accuracy, observed timestamp; strict retention and access controls.
- **rider_earnings**: preferably represented by ledger entries; if a summary
  table is used, it is a rebuildable projection, not the accounting source.
- **audit_events**: actor, action, resource type/ID, timestamp, request ID,
  safe before/after fields, source IP/user agent where legally appropriate.
  Restrict update/delete permissions.
- **outbox_events**: committed event ID, event type, aggregate ID, payload,
  created/processed timestamps, retry count. Insert in the same transaction as
  business changes; a worker publishes notifications reliably.

## 7. Race-condition and idempotency controls

### Claiming a rider job

Two riders may request the same job at once. Claim it with one atomic database
operation, not a read-then-write sequence:

```sql
UPDATE delivery_jobs
SET rider_user_id = $1,
    status = 'claimed',
    claimed_at = now(),
    version = version + 1
WHERE id = $2
  AND rider_user_id IS NULL
  AND status = 'available'
RETURNING id, rider_user_id, status;
```

Only the request that receives a returned row succeeded. Return `409 Conflict`
to other claimants. Validate the rider's approved role and online status in
the same transaction.

### Confirming a payment

In a transaction, lock the order/payment row or use a conditional update.
Verify that the provider event is authentic, references the expected order,
amount, and currency, and has not already been handled. Insert the unique
webhook event and update payment/order state atomically. A duplicate webhook
must return success without applying the effect twice.

### Other important protections

- Unique provider payment/event references prevent duplicate processing.
- `Idempotency-Key` protects retries after a timeout where the client cannot
  tell whether the first request succeeded.
- State transitions use conditional updates, for example update only when
  `status = 'paid'` and expected `version` matches.
- Store financial ledger entries and corresponding business state in the same
  transaction.
- Use `SELECT ... FOR UPDATE` only when a read/decision/write sequence must be
  serialized for a specific row.
- Set sensible transaction timeouts and retry only recognized transient
  database errors.

## 8. Payment principles

1. Use a reputable payment provider's hosted checkout or tokenized components.
   Never handle or store raw card numbers, CVVs, PINs, or online-banking
   credentials.
2. Create checkout sessions only on the backend, using the order total already
   calculated and stored by the backend.
3. Authenticate webhooks using the provider's documented method where
   available. This Novac integration treats webhooks as notifications only and
   verifies the stored transaction with Novac before applying any state change;
   never treat the webhook payload as payment proof.
4. Treat return/redirect URLs as user experience only. A successful redirect
   does not mark an order paid.
5. Confirm amount, currency, provider account, order reference, and final
   provider status server-to-server before marking paid.
6. Handle duplicate, delayed, out-of-order, and missing webhooks idempotently.
   Add reconciliation jobs against provider transaction reports.
7. Make order/payment state transitions explicit and auditable. Never change a
   failed payment to succeeded based on a client request.
8. Define refund, partial-refund, chargeback, payout, settlement, fees, and
   reconciliation policies before enabling real money.
9. Keep provider secrets in a managed secret store, separate test/live
   credentials, rotate them, and redact them from logs.
10. Use TLS everywhere and least-privilege service credentials.

## 9. Authentication, authorization, and privacy principles

- Enforce authentication and authorization on the server for every protected
  operation. The frontend role state is only presentation.
- Use role-based access control plus resource ownership checks:
  - A student can access only their own profile, uploads, orders, and payment
    status.
  - A shop member can access only that shop's data and authorized order files.
  - An approved rider can see only eligible offers and their assigned active
    jobs.
  - Staff permissions should be scoped (reviewer, support, finance,
    administrator) rather than one all-powerful role.
- Require MFA for staff; consider MFA or step-up authentication for sensitive
  student/shop account changes.
- Store session tokens securely; prefer `HttpOnly`, `Secure`, `SameSite`
  cookies for browser sessions, with CSRF protection for cookie-authenticated
  mutations. Avoid long-lived access tokens in local storage.
- Rate-limit login, OTP, password reset, checkout, delivery-code attempts, and
  upload URL creation. Use generic login/reset responses to reduce account
  enumeration.
- Hash OTPs and one-time tokens; set short expiries, attempt limits, resend
  cooldowns, per-phone and per-IP rate limits, and single-use semantics.
- Collect only necessary personal data. Protect phone numbers, bank payout
  details, identity documents, and rider location as sensitive data.
- Define retention/deletion windows and audit access to sensitive documents.
- Keep secrets and personal data out of analytics, URLs, exception traces, and
  routine logs.

## 10. State machines

Define allowed state transitions centrally in the API and test them. Suggested
order states:

`awaiting_payment -> paid -> accepted -> printing -> ready -> collected`

Delivery orders may continue:

`ready -> rider_assigned -> picked_up -> delivered`

Terminal/exception states can include `cancelled`, `payment_failed`,
`refund_pending`, `refunded`, and `disputed`. Exact transitions depend on
payment/refund policy. The shop must not begin printing until payment is
confirmed. Delivery completion requires the assigned rider and valid
single-use code.

Suggested application states:

`draft -> submitted -> under_review -> approved | rejected | withdrawn`

Only a staff decision endpoint may approve/reject; it must record reviewer,
reason, timestamp, and audit event.

## 11. Operational and quality requirements

- **Migrations**: versioned, reviewed, forward-applied; document rollback or
  corrective migration procedures.
- **Backups**: automated encrypted backups, point-in-time recovery, restore
  drills, and stated RPO/RTO.
- **Observability**: structured logs with request/correlation IDs, metrics for
  payment/webhook failure, upload scans, queue lag, and database health; alert
  on actionable incidents.
- **Workers**: retry transient failures with bounded exponential backoff and
  jitter; send poison messages to a dead-letter queue and alert operators.
- **Availability**: API health/readiness endpoints; graceful handling of
  provider/storage outages; do not report a payment success without verified
  evidence.
- **Security**: dependency updates, secure headers, CORS allowlist, input
  validation, SQL parameterization, secret scanning, and periodic access
  review.
- **Testing**: unit tests for price calculations and state machines;
  integration tests using real PostgreSQL for constraints/transactions;
  concurrency tests for duplicate checkout, webhook replay, and simultaneous
  rider claims; provider sandbox tests; authorization tests for every role.
- **Environments**: separate local/test/staging/production databases and
  provider accounts; never use production customer data in development.

## 12. Delivery plan

1. Agree on product decisions: identity provider, payment provider, supported
   file formats/limits, pricing rules, cancellation/refund policy, delivery
   model, and retention.
2. Implement PostgreSQL schema, migrations, API validation, error format, and
   test fixtures.
3. Implement auth, roles, shop applications, staff MFA, and audit trail.
4. Implement shop profiles, versioned prices, quote calculation, private
   uploads, and order creation.
5. Complete Novac sandbox checkout, server-side verification, idempotency, and
   webhook acceptance tests. Before live payments, implement ledger,
   reconciliation, refund, and settlement workflows.
6. Implement shop order transitions, atomic rider claiming, delivery codes,
   location privacy/retention, and notifications.
7. Replace prototype-local state with API-backed loading, mutations, loading
   states, and explicit error/retry states.
8. Run concurrency, security, provider sandbox, backup restore, and end-to-end
   acceptance tests before production launch.

## 13. Decisions to confirm before production

- What is meant by “our parent”: the parent organization, parent web
  application, or a shared parent backend?
- Does the implementation adopt the existing React/Vite frontend unchanged,
  and what backend framework/runtime will own the API and worker?
- Which identity provider and OAU email/phone verification rules are required?
- Which live NGN payment provider and operational policies support collection,
  refunds, and payouts? Novac is selected for sandbox testing only; live
  collection, refunds, payouts, and settlement remain unapproved.
- Are shops paid directly by the provider or through a platform settlement
  ledger?
- What are the exact cancellation, refund, dispute, and commission rules?
  Rider payout is selected as 100% of the customer-facing delivery fee.
- Which file types, maximum size/page count, and deletion window are allowed?
- Can a user own multiple shops or hold both shop and rider roles?
- What approval evidence and review rules are required for the selected staff
  roles (administrator, reviewer, support)?
- What hosting region, data-protection obligations, availability target, RPO,
  and RTO apply?

## 14. Current launch limitations

The repository includes backend-authoritative authentication, OTP, staff MFA,
application review, shop prices, Novac sandbox checkout, verified order payment,
paid-order delivery jobs, rider claims, delivery codes, and signed QR validation.
Live payment operations remain disabled.
The deployment still needs production ClamAV/R2 configuration, scheduled
cleanup, live SMS verification, database migration/integration checks, backups,
monitoring, and real-device validation before launch.
