# PrintFlow OAU: Ordered Product-to-Production Roadmap

## Goal

This roadmap turns the current React prototype into a secure, reliable
marketplace for OAU students, print shops, campus riders, and PrintFlow staff.
It is ordered by dependency: decisions and infrastructure first, then identity
and data ownership, then marketplace transactions, and finally operational
readiness.

The current site is a UI prototype. Most state is in React memory; reloading
the app loses it. Student login, OTP enrollment, admin verification, checkout,
payment, orders, prices, rider UI/location display, and application decisions
are demos. The backend now has staff TOTP and rider tracking APIs.
Do not process real personal documents or payments until the relevant phases
and launch gates below are complete.

For detailed API shapes, database entities, PostgreSQL concurrency rules, and
security principles, see [Backend and Data Requirements](./backend-technical-requirements.md).

## Current repository status

The repository currently contains React 19 and Vite 8 frontend code. It does
not yet contain a production-ready marketplace service, object-storage
integration, background worker, or payment integration. A separate Express
backend now includes PostgreSQL migrations, authentication, and initial shop,
rider, upload, and order lookup APIs.

| Area | Existing implementation | Required next step |
| --- | --- | --- |
| Navigation and account state | Hash routes and React state; protected-route and role checks run in the browser. | Connect frontend state to backend sessions and `/api/v1/me`; enforce permissions server-side. |
| Authentication | Backend supports email/password, phone OTP verification, SMS password reset, profile updates, access tokens, refresh sessions, and staff TOTP. Staff frontend login is connected; student sign-in and OTP remain demos. | Integrate student auth, configure production SMS, add MFA recovery and scoped staff permissions. |
| Shop/order flow | Hard-coded shops/prices and browser-calculated totals. | Private upload, server quote, persisted order, payment evidence, and status history. |
| Shop dashboard | Local sample queue, prices, online state, and status buttons. | Shop-scoped API, persisted prices/availability, and conditional transitions. |
| Rider flow | Backend now enforces rider-role approval, online eligibility, one active atomic claim, per-job location consent, rate-limited latest-point tracking, expiry, and a rider earnings/payout ledger. Frontend offers, earnings, code, and map remain demos. | Wire rider UI to APIs, render owner-only tracking on a real map, schedule location cleanup, and test PostgreSQL claim/payout races. |
| Admin | Sample users/orders and browser-only application decisions. | Staff permissions, application state, audit events, paginated records, and server analytics. |
| Ticket/support | Fixed order data and decorative QR; support choice is local. | Authorized real order payload, QR verification, live status, and support ticket records. |

The `Novac` checkout copy is an interface mock, not a confirmed or integrated
payment implementation. Selection of an NGN provider, including Novac, is a
Phase 0 decision. Fixed frontend OTP, delivery-code, order-number, and QR
values must remain disabled from production use.

## Product requirement: PostgreSQL

The requirement previously stated was:

> “For our parent, we need to use Postgress db to prevent race condition.”

Use **PostgreSQL as the authoritative database** for the parent
application/backend. Correctness comes from using PostgreSQL features properly:
transactions, unique/check constraints, atomic conditional updates, row-level
locks where needed, and idempotency keys. PostgreSQL by itself does not prevent
every race condition. Keep financial and workflow state out of client-only
React state.

## Page-by-page current-state summary

| Page/area | What the prototype shows | What must become real |
| --- | --- | --- |
| Home | Sample shops/prices and links to ordering, applications, and staff login. | Public shop data, real prices/availability, accurate links and policies. |
| Order | File picker, print options, shop comparison, summary, mock checkout. | Secure upload, server quote, persisted order, provider checkout, verified payment. |
| Ticket | QR-like graphic, sample order number, progress, delivery code/map, report form. Backend exposes fresh tracking points only to the order owner. | Real ticket/order ID and session integration; render the tracking API on a real map, scannable ticket, and support record. |
| Shop dashboard | Sample orders, local status buttons, local prices and online toggle. | Shop-scoped data, persisted prices/status, authorized order transitions and reporting. |
| Rider app | Sample offers/job, local availability, demo delivery code and static map. Backend now supports availability, atomic claims, consented location, completion, and ledger APIs. | Connect the UI and browser geolocation to the backend; add map rendering and schedule `npm run db:cleanup-rider-locations` hourly. |
| Sign in / account creation | Frontend accepts client-side identity; registration OTP is fixed/demo. Backend auth routes are available. | Connect UI to email/password endpoints and verify phone OTP by Termii SMS; remove demo sign-in and fixed codes. |
| Forgot/reset password | Frontend is UI-only; backend has generic reset request and SMS OTP reset endpoints. | Connect forms, configure Termii, and test that reset codes are single-use and sessions are revoked. |
| Account / applications | Local roles and application state. | Persistent role grants, application uploads, status history, server-side role checks. |
| Staff login / admin review | Backend staff MFA login; sample applicants and local decisions. | Staff permission scopes, audited decisions and protected document access. |

## Implementation order

### Phase 0 — Agree on rules and ownership

Write down decisions before implementing APIs because these determine the data
model and payment flow:

- Confirm what “parent” means: the parent organization, parent app, or shared
  backend. Identify the owner of production data and credentials.
- Choose backend framework/runtime and worker technology. Keep the React client
  separate from server and database credentials.
- Use the implemented first-party email/password account flow and Nigerian
  phone verification/recovery by SMS through Termii; confirm any additional
  OAU eligibility or identity checks before launch.
- Choose an NGN-capable payment provider, settlement model, refund/dispute
  owner, platform fees, and rider/shop payout handling.
- Define shop pricing units, paper-size multipliers, delivery fees, quote
  expiry, and how price changes affect existing quotes.
- Define order cancellation rules, shop acceptance timeouts, fulfillment
  statuses, delivery ownership, and support escalation.
- Decide upload formats/limits, malware scanning, retention/deletion window,
  and which roles may download a document.
- Define staff roles (reviewer, support, finance, administrator), approval
  evidence, and review/rejection reasons.
- Define launch region, applicable privacy obligations, availability target,
  recovery point objective (RPO), and recovery time objective (RTO).

**Exit criteria:** decisions are recorded, stakeholders approve them, and
there is no unresolved choice that changes money, permissions, or data
retention.

### Phase 1 — Complete the backend foundation

- An Express backend and initial versioned `/api/v1` authentication/account
  API exist in `backend/`; complete the remaining production foundation:
  environments, managed PostgreSQL, private object storage, worker/queue,
  observability, and CI.
- Set up local, test, staging, and production environments.
- Provision managed PostgreSQL and a migration tool; establish backups and
  point-in-time recovery.
- Add private object storage for print files and application documents.
- Add a background worker/queue for SMS notifications, file scanning/deletion,
  and reconciliation.
- Establish API validation, stable error responses, pagination, request IDs,
  structured logging, and health/readiness endpoints.
- Store secrets in a managed secret store; configure least-privilege
  credentials and separate provider sandbox/live keys.
- Add CI for build, lint, unit tests, integration tests, and migrations.

**Exit criteria:** a clean environment can apply migrations, run the API and
worker, connect to PostgreSQL, store a private test object, and pass automated
CI without accessing production data.

### Phase 2 — Schema, identity, and authorization

- Implement migrations for users, sessions, roles, scoped shop membership,
  staff permissions, audit events, idempotency records, and outbox events.
- Backend foundation: registration/login, Nigerian phone OTP verification,
  logout, session refresh/rotation, password reset, profile update, and
  PostgreSQL persistence are implemented in `backend/`; validate migrations
  against the target PostgreSQL version before staging.
- Confirm the password-hashing algorithm against the requirements before
  production; the current implementation uses bcrypt. Never log or store
  plaintext passwords.
- Require authenticator-app TOTP for staff sign-in. Provision judge/staff
  accounts with the operator-only `npm run db:provision-staff` command and
  deliver the enrollment URI privately; never use shared all-access tokens or
  a demo MFA bypass.
- Use secure, HttpOnly, SameSite cookies (with CSRF protection for cookie
  mutations) or another reviewed session design.
- Add audited staff invitations, scoped permissions, and a secure MFA recovery
  process; keep public self-promotion to staff disabled.
- Implement server-side authorization middleware and resource ownership checks.
- Add login, OTP, reset, and sensitive-action rate limits.
- Replace React's local-only `user`, `roles`, and `staff` assumptions with
  `/auth` and `/me` API state.

**Acceptance checks:** an unauthenticated user cannot read private data; one
student cannot access another student's records; users cannot grant themselves
roles; shop membership is scoped to the correct shop; staff endpoints reject
non-staff sessions.

### Phase 3 — Make sign-in, registration, and password recovery real

- Connect the sign-in and create-account forms to the backend.
- Replace the fixed registration OTP with the backend's expiring, single-use
  SMS code flow. Configure Termii's approved sender ID and transactional DND
  route; the DND feature must be enabled for the Termii account.
- Connect `POST /api/v1/auth/password/forgot` and
  `POST /api/v1/auth/password/reset`; reset codes are sent to the verified
  phone, expire after 10 minutes, have a five-attempt limit, and revoke active
  sessions after a successful reset.
- Connect profile updates to `PATCH /api/v1/me`; changing the phone requires
  successful OTP verification before the new number becomes active.
- Update [PasswordRecovery.jsx](../src/PasswordRecovery.jsx) to call the API.
  Remove the demo reset bypass and only show success after the backend confirms
  the reset.
- Ensure password inputs have appropriate autocomplete attributes and errors
  do not disclose account status.

**Acceptance checks:** unknown email and known email get indistinguishable
reset-request responses; expired/reused codes fail; codes stop working after
five failed attempts; valid codes work once; password is not stored in clear
text; old sessions are revoked as specified.

### Phase 4 — Applications, review, and role grants

- Implement shop/rider application endpoints and PostgreSQL state history.
- Upload ID/selfie/shop evidence to private storage using restricted
  short-lived upload URLs; scan and validate files.
- Persist application status, submitted fields, reviewer, timestamps, decision
  reason, and evidence retention policy.
- Implement admin list/detail/decision APIs with scoped permissions and audit
  events.
- Enforce required verification checks server-side before approval.
- On approval, grant the appropriate `shop_owner` or `rider` role in the same
  transaction as the decision. Reject/withdrawal must not grant access.
- Replace sample applicants and global client role changes in
  [Admin.jsx](../src/Admin.jsx), [Apply.jsx](../src/Apply.jsx),
  [Account.jsx](../src/Account.jsx), and [App.jsx](../src/App.jsx) with API
  data.
- Ensure approving one person's application never changes another user's role.

**Acceptance checks:** only the assigned reviewer can decide applications;
every decision is attributable/audited; role becomes effective from server
data; rejected users cannot enter shop/rider APIs.

### Phase 5 — Shops, prices, and quote calculation

- Implement public approved-shop directory, shop detail, price list, and
  availability endpoints.
- Implement shop-owner price updates with validation, version history, and
  authorization.
- Store monetary amounts as integer minor units (kobo) and currency as NGN.
- Implement server-side quote calculation for print type, paper size, copies,
  binding, fulfillment, delivery destination, and shop pricing version.
- Store an expiring quote with itemized prices. The frontend must display the
  server quote; it must not calculate the payable amount as authority.
- Replace local sample comparisons in [Home.jsx](../src/Home.jsx),
  [components.jsx](../src/components.jsx), [Order.jsx](../src/Order.jsx), and
  [Vendor.jsx](../src/Vendor.jsx).

**Acceptance checks:** a changed/tampered browser total is ignored; expired
quotes cannot be checked out; an order retains the exact price version used
when it was placed.

### Phase 6 — Secure upload and order lifecycle

- Implement upload-initiation/completion APIs with file size/type limits,
  content sniffing, malware scanning, and private storage.
- Persist document metadata, scan result, owner, expiry, and deletion state.
- Implement order creation from a verified upload and valid quote; require an
  idempotency key.
- Design and enforce valid order state transitions on the backend, including
  cancellation and failure cases.
- Store append-only order status events with actor, timestamp, and reason.
- Grant document access only to the student and authorized shop handling that
  order; use short-lived signed downloads.
- Replace sample order data and file-name-only behavior in Order, Ticket,
  Vendor, and Rider screens.

**Acceptance checks:** no unscanned/unauthorized document can be downloaded;
repeated order-create request with same key does not create duplicates; invalid
state transitions return a conflict and do not mutate history.

### Phase 7 — Payment, reconciliation, and financial records

- Integrate payment-provider sandbox first; use hosted checkout/tokenization.
- Create provider sessions only from the backend using the stored order total.
- Add payment records, unique provider references, webhook inbox, refunds, and
  immutable ledger entries.
- Verify webhook signatures against the raw body; validate provider account,
  order, amount, and currency. Handle duplicate/out-of-order webhook events
  idempotently.
- Mark an order paid only after verified provider evidence, never from a browser
  redirect or client-side button.
- Implement reconciliation against provider reports, refund/dispute handling,
  and operational alerts.
- Change [Order.jsx](../src/Order.jsx) to launch real checkout and poll/subscribe
  to server payment status.

**Acceptance checks:** replayed webhook cannot double-credit; amount/currency
mismatch cannot mark an order paid; browser cannot forge success; provider
timeouts reconcile to a known state; ledger entries balance.

### Phase 8 — Shop dashboard and fulfillment

- Implement shop-scoped order lists, dashboard metrics, availability, and
  price APIs.
- Implement explicit transitions: accept, printing, ready, handed to rider, or
  collected, according to fulfillment and cancellation rules.
- Update [Vendor.jsx](../src/Vendor.jsx) to load server records and submit
  transitions; show loading, empty, stale, and error states.
- Ensure shop status updates create order status history and trigger
  notifications via the transactional outbox.

**Acceptance checks:** shop A cannot read or change shop B's orders; duplicate
transition requests do not create duplicate events; paid status is required
before printing.

### Phase 9 — Rider dispatch and delivery

- Implemented the rider-role approval gate, online availability, eligible offers,
  single-active-delivery enforcement, and atomic claims with a PostgreSQL
  concurrency test.
- Implemented pickup, assigned-rider location updates, and completion. Location
  sharing requires claim-time consent, can be revoked, is rate-limited to one
  update per five seconds, exposes only fresh points to the order owner, and
  deletes current points at completion or consent revocation.
- Implemented delivery-code hashing, attempt limits, expiry, and invalidation
  after successful completion.
- Implemented ledger earnings and staff-recorded payouts after external
  disbursement; this API does not move funds.
- Schedule `npm run db:cleanup-rider-locations` at least hourly to remove
  expired points from abandoned deliveries.
- Replace local offer/earnings/map/demo-code behavior in [Rider.jsx](../src/Rider.jsx)
  and [Ticket.jsx](../src/Ticket.jsx).

**Acceptance checks:** simultaneous claim tests yield one winner; wrong codes
are rate-limited; another rider cannot complete a job; completed jobs cannot be
claimed or paid twice; location stops after job completion; map clients must
consume the owner-only tracking endpoint and use a real map provider.

### Phase 10 — Ticket, tracking, reporting, and notifications

- Generate unique, non-guessable public order references; authorize ticket
  access against the customer session or a deliberately designed limited
  ticket-sharing mechanism.
- Replace the decorative QR pattern with a real, signed/opaque ticket payload
  that contains no sensitive information. Validate scans server-side.
- Implement order event history and live updates via SSE/WebSocket or bounded
  polling.
- Implement support/report endpoint with category, order, actor, status, and
  timestamps; add staff handling and audit history.
- Send email/SMS/in-app notifications for verification, order/payment
  progress, delivery, application decisions, password reset, and support.
- Use outbox + retryable workers so a notification failure does not roll back
  a successful payment/order transition.

**Acceptance checks:** ticket does not expose another customer's data; a QR
cannot be used to change an order; support reports persist and can be tracked;
notification retries do not duplicate financial actions.

### Phase 11 — Admin dashboard, analytics, and audit

- Replace the admin sample records with paginated user, user-detail, and
  order-history APIs; support searching/filtering and show each user's
  completed orders.
- Add authorized order search across users, including status, shop, rider, and
  date filters.
- Build operational analytics from server-side aggregates: order volume,
  completion/cancellation rate, completed order value, active users, and
  shop/rider performance over explicit date ranges.
- Scope access by staff permission, minimize personal data returned, and audit
  access to user details, order records, exports, and staff actions.
- Include loading, empty, error, and pagination states; do not present local
  sample data or client-calculated values as live company analytics.

**Acceptance checks:** staff can locate a user and see only authorized profile
fields and order history; completed orders and analytics match database
records for the selected period; unauthorized staff cannot read/export those
records; access and exports are auditable.

### Phase 12 — Security, privacy, and operations

- Add HTTPS-only deployment, secure headers, strict CORS allowlist, CSRF
  protection where needed, parameterized SQL, input validation, and secret
  scanning.
- Apply least privilege to API, worker, database, storage, and staff access.
- Add audit coverage for staff access/decisions, role changes, document access,
  refunds, and payout operations.
- Define data retention/deletion for print files, application documents,
  identity data, sessions, and location records.
- Configure encrypted backups and complete a restore drill.
- Add monitoring for API failures, database pool/locks, payment/webhook
  failures, file scanning, worker lag, delivery claims, and notification
  failures.
- Create incident runbooks for payment mismatch, data exposure, provider
  outage, and database recovery.

### Phase 13 — Testing and staged launch

- Unit tests: quote totals, validation, state machines, permission policy.
- PostgreSQL integration tests: constraints, migrations, transaction behavior,
  row locks, and unique-index conflict handling.
- Concurrency tests: simultaneous rider claims, duplicate order requests,
  webhook replay, double refund, and concurrent status transitions.
- Security tests: IDOR/ownership checks, privilege escalation, reset token
  replay, rate limits, file access, and staff MFA enforcement.
- End-to-end tests: student signup → quote → upload → order → payment →
  fulfillment → ticket/delivery; shop/rider application → staff decision →
  role access.
- Provider sandbox tests for success, failure, timeout, refund, duplicate and
  delayed webhook cases.
- Run staging with synthetic data, verify backups/restore, and complete
  operations/finance sign-off before production.
- Roll out gradually; monitor errors and payment reconciliation before broad
  launch.

## Cross-page completion checklist

- **Home:** no hard-coded availability or sample pricing presented as live.
- **Order:** real secure document upload, authoritative quote, durable order,
  backend checkout, explicit errors and retry behavior.
- **Ticket:** real order details/status, authorized QR, persistent support
  report, no exposed reusable secret.
- **Shop:** real shop membership, prices, online state, order queue, safe status
  transitions, revenue derived from financial records.
- **Rider:** verified role, exclusive job claims, protected delivery code,
  location privacy, persistent earnings.
- **Login/account:** real identity/session, profile, roles from server, sign
  out/session revocation, working verification and password reset.
- **Applications:** real uploads, durable review/decision history, approval
  permissions and role grants.
- **Staff/admin:** provisioned staff only, MFA, scoped permissions, audit
  history, no public self-promotion to admin.
- **All pages:** API loading/error/empty states, keyboard accessibility,
  responsive layouts, and no secret-bearing values in browser storage/logs.

## Definition of production-ready

Do not call the site production-ready until:

1. All business state is persisted and authorized server-side.
2. Payment, order, refund, and rider payout flows pass reconciliation and
   replay/concurrency tests.
3. Uploaded files and sensitive records have access controls and retention
   enforcement.
4. Staff/admin actions require real MFA and are audited.
5. Backup restoration, incident response, and operational ownership are
   demonstrated.
6. Product, finance, privacy, and security owners sign off on the agreed
   policies.
