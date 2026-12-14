# PrintFlow OAU: Ordered Product-to-Production Roadmap

## Goal

This roadmap turns the current React prototype into a secure, reliable
marketplace for OAU students, print shops, campus riders, and PrintFlow staff.
It is ordered by dependency: decisions and infrastructure first, then identity
and data ownership, then marketplace transactions, and finally operational
readiness.

The current site combines working API-backed flows with remaining launch
gates. Authentication, live shop prices, scanned uploads, applications and
staff decisions, server quotes/orders, vendor and rider operations,
ticket tracking, signed delivery handoff validation, support reports, scoped
staff access, audited support triage, and live admin order/analytics views now
use the backend. Novac sandbox checkout and verified paid-order delivery-job
creation are implemented. Production infrastructure, operational controls,
and real-device validation are still outstanding. Do not process real payments
until the relevant launch gates below are complete.

For detailed API shapes, database entities, PostgreSQL concurrency rules, and
security principles, see [Backend and Data Requirements](./backend-technical-requirements.md).

## Current repository status

The repository currently contains React 19 and Vite 8 frontend code. It does
not yet contain a production-ready live payment service or a general-purpose
background worker. The Express backend includes PostgreSQL migrations, private
object storage, a synchronous ClamAV scanner, application review, shop
operations, quotes, order creation, Novac sandbox payments, rider APIs, and
owner-authorized ticket tracking. The repository includes a Railway-ready
private ClamAV image and setup instructions; the production service still needs
to be created and connected in Railway.

| Area | Existing implementation | Required next step |
| --- | --- | --- |
| Navigation and account state | Sessions and `/api/v1/me` restore account roles; route guards are client-side presentation. | Continue enforcing all access through API authorization. |
| Authentication | Email/password, phone OTP, password reset, profile, refresh sessions, staff TOTP, scoped staff roles, invitations, and MFA recovery are API-backed. | Verify production SMS delivery and operational recovery procedures. |
| Shop/order flow | Private uploads are scanned; quotes, orders, and Novac sandbox checkout are server-backed. | Configure test keys/webhook and complete the sandbox scenarios. |
| Shop dashboard | Shop-scoped orders, versioned prices, availability, metrics, and transitions use APIs. | Add richer order detail and delivery handoff integration. |
| Rider flow | Backend APIs and UI support approval, online eligibility, atomic claims, consented location, ledger-backed earnings, QR-plus-code handoff validation, and delivery jobs created for verified paid orders. | Verify consent/recovery on devices, schedule cleanup, and run PostgreSQL race tests. |
| Admin | Application review, scoped staff roles, invitations/MFA recovery, live order search/history, PostgreSQL analytics, support triage, and the staff user directory are API-backed. | Complete broader audit coverage and production access review. |
| Ticket/support | Owner-authorized order status/events, tracking, support reports, and signed delivery handoff QR are API-backed. | Complete support-action audit review and configure a real map provider if map display is needed. |

Novac is selected for sandbox testing only. The integration accepts only Novac
test keys, verifies payment server-to-server, and does not enable live charges,
refunds, payouts, or settlement. Fixed frontend OTP, delivery-code,
order-number, and QR values must remain disabled from production use.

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

| Page/area | Current behavior | Remaining work |
| --- | --- | --- |
| Home | Public approved-shop data and saved prices/availability load from the API; payment and rider dispatch limitations are stated. | Validate public data and rates against production configuration. |
| Order | Private upload and server quote/order flow; payment is deliberately unavailable. | Provider checkout and verified payment before fulfillment. |
| Ticket | Owner-authorized order details/events, location polling, persistent support reports, and a signed delivery QR for eligible paid deliveries. | Support-action audit review; pickup QR is not implemented. |
| Shop dashboard | Shop-scoped data, persisted prices/status, and authorized transitions. | Delivery handoff integration and payment-backed fulfillment. |
| Rider app | Offers, earnings, claims, pickup, completion, consented geolocation, and ticket-plus-code handoff validation use backend APIs. | Connect paid-order job creation using the selected full-delivery-fee payout, validate consent/geolocation on devices, and schedule `npm run db:cleanup-rider-locations` hourly. |
| Sign in / account creation | Student and staff auth are API-backed; registration uses Message Central OTP. | Confirm live Message Central setup and operational recovery. |
| Forgot/reset password | Forms call backend SMS OTP endpoints. | Test production SMS delivery and reset/session-revocation behavior. |
| Account / applications | Applications, evidence, status, and approval role grants are persistent. | Add withdrawal/review aging policy if required. |
| Staff login / admin review | Staff MFA, scoped permissions, invitations/recovery, application decisions, evidence access, user directory, live orders/analytics, and support triage are API-backed. | Review production access and complete broader audit coverage. |

## Implementation order

### Phase 0 — Agree on rules and ownership

Write down decisions before implementing APIs because these determine the data
model and payment flow:

- Confirm what “parent” means: the parent organization, parent app, or shared
  backend. Identify the owner of production data and credentials.
- Choose backend framework/runtime and worker technology. Keep the React client
  separate from server and database credentials.
- Use the implemented first-party email/password account flow and Nigerian
  phone verification/recovery by SMS through Message Central; confirm any additional
  OAU eligibility or identity checks before launch.
- Choose an NGN-capable payment provider, settlement model, refund/dispute
  owner, platform fees, and shop payout handling. The selected rider policy is
  100% of the customer-facing delivery fee for each completed rider-delivery.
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
- Deploy ClamAV as a private service reachable only by the API; budget at least
  4 GiB RAM for its signature database and test cold-start/readiness behavior.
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
- Implemented: registration and password recovery use backend-issued
  Message Central verification challenges. Configure and verify the production
  Message Central account and delivery settings before launch.
- Connect `POST /api/v1/auth/password/forgot` and
  `POST /api/v1/auth/password/reset`; reset codes are sent to the verified
  phone, expire after 10 minutes, have a five-attempt limit, and revoke active
  sessions after a successful reset.
- Connect profile updates to `PATCH /api/v1/me`; changing the phone requires
  successful OTP verification before the new number becomes active.
- Implemented: password recovery calls the API and only reports success after
  the backend confirms the reset.
- Ensure password inputs have appropriate autocomplete attributes and errors
  do not disclose account status.

**Acceptance checks:** unknown email and known email get indistinguishable
reset-request responses; expired/reused codes fail; codes stop working after
five failed attempts; valid codes work once; password is not stored in clear
text; old sessions are revoked as specified.

### Phase 4 — Applications, review, and role grants

- Implemented: shop/rider application APIs and PostgreSQL state.
- Implemented: private evidence uploads scanned through ClamAV before they can
  be attached; pending evidence is retained until decision and deleted seven
  days after a decision.
- Implemented: staff-MFA-protected application listing/decisions and audit
  records for decisions and evidence access.
- Implemented: approval grants the `shop_owner` or `rider` role and approves a
  shop in the same transaction. Rejection does not grant access.
- Implemented: Apply and Admin application views use the API and require
  acceptance of [the application policy](../frontend/public/application-policy.html).
- Still required before launch: application withdrawal/aging rules and broader
  audit review.
- Ensure approving one person's application never changes another user's role.

**Acceptance checks:** only the assigned reviewer can decide applications;
every decision is attributable/audited; role becomes effective from server
data; rejected users cannot enter shop/rider APIs.

### Phase 5 — Shops, prices, and quote calculation

- Implemented: approved-shop directory, shop-owner price/availability APIs,
  versioned prices, dashboard, and authorized order transitions.
- Implemented: server-calculated, 15-minute quotes with itemized kobo values
  and price-version checks. Order displays server quotes as authoritative.
- Implemented: Vendor dashboard and Home use live shop API data and saved
  prices.
- Product assumption to confirm: quotes currently use the existing supported
  size multipliers, delivery-fee table, and user-entered page count.

**Acceptance checks:** a changed/tampered browser total is ignored; expired
quotes cannot be checked out; an order retains the exact price version used
when it was placed.

### Phase 6 — Secure upload and order lifecycle

- Implemented: upload initiation/completion, private storage, size/type
  limits, synchronous ClamAV scanning, and fail-closed behavior.
- Still required: configure R2 bucket CORS for each deployed frontend origin
  and verify browser-signed uploads reach the scanner.
- Implemented: seven-day upload expiry and cleanup command; application
  evidence is retained until decision and for seven days afterward.
- Implemented: quote-backed order creation with idempotency, student
  order listing, owner-only events/tracking, and support reports.
- Implemented: content-based MIME validation for supported PDF, JPEG, PNG, and
  DOCX uploads.
- Implemented: verified payment-backed transitions and one delivery job for
  each paid delivery order, with the selected 100% delivery-fee payout.
- Still required: cancellation/refund policy and sandbox-to-production
  operational review. Signed QR validation is implemented for assigned paid
  jobs.
- Configure and verify a production ClamAV service, including private
  networking, scanner resources, signature updates, and fail-closed behavior.
- Order, Ticket, Vendor, and Rider use the APIs; validate the rider consent and
  geolocation experience on real devices.

**Acceptance checks:** no unscanned/unauthorized document can be downloaded;
repeated order-create request with same key does not create duplicates; invalid
state transitions return a conflict and do not mutate history.

### Phase 7 — Payment, reconciliation, and financial records

- Implemented: Novac hosted sandbox checkout, using the server-stored order
  total and test public key.
- Implemented: payment-attempt and provider-event records, unique transaction
  references, test-domain/reference/amount/currency verification, and
  idempotent fulfillment.
- Implemented: webhook source-IP allowlisting and server-to-server transaction
  verification; the browser return also requests backend verification.
- Implemented: mark an order paid only after verified provider evidence, then
  create one delivery job with the 100% delivery-fee payout.
- Still required: configure test keys and a public test webhook URL; test
  success, failure, late success, duplicate notifications, mismatches, and
  provider outages.
- Still required before live payments: approve refund/dispute/cancellation,
  shop-settlement, and reconciliation policies; implement refunds and ledger
  records; review alerts and operational recovery.
- [Order.jsx](../frontend/src/pages/Order.jsx) launches hosted sandbox
  checkout; the ticket reads payment status from the backend.

**Acceptance checks:** replayed webhook cannot create a duplicate delivery job;
amount/currency mismatch cannot mark an order paid; browser cannot forge
success; failed verification leaves the order unpaid.

### Phase 8 — Shop dashboard and fulfillment

- Implemented: shop-scoped order lists, dashboard metrics, availability,
  versioned prices, and authorized status transitions.
- Implemented: shop transitions require verified paid status; rider delivery
  jobs are created only after payment verification.
- Add notifications through a transactional outbox so status updates are
  durable and retryable.

**Acceptance checks:** shop A cannot read or change shop B's orders; duplicate
transition requests do not create duplicate events; paid status is required
before printing.

### Phase 9 — Rider dispatch and delivery

- Implemented the rider-role approval gate, online availability, eligible
  offers, single-active-delivery enforcement, and atomic claims with a
  PostgreSQL concurrency test.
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
- Implemented API-backed rider offers, earnings, claims, pickup, completion,
  consented location sharing, and owner-authorized ticket tracking.
- Implemented signed QR validation for an assigned, paid delivery; completing
  the handoff still requires the existing six-digit code.
- Still required: validate browser geolocation and consent UX on real devices,
  schedule the hourly cleanup command in each production environment, and
  connect paid orders to delivery-job creation using the selected payout rule.

**Acceptance checks:** simultaneous claim tests yield one winner; wrong codes
are rate-limited; another rider cannot complete a job; completed jobs cannot be
claimed or paid twice; location stops after job completion; map clients must
consume the owner-only tracking endpoint and use a real map provider.

### Phase 10 — Ticket, tracking, reporting, and notifications

- Generate unique, non-guessable public order references; authorize ticket
  access against the customer session or a deliberately designed limited
  ticket-sharing mechanism.
- Implemented: signed short-lived delivery QR payloads contain no customer
  details and are validated server-side against the assigned paid job.
- Implemented: owner-authorized order event history, bounded tracking polling,
  and persistent owner support reports.
- Implemented: staff support queue/triage and resolution.
- Support status changes are audited; broader staff-access audit coverage
  remains. Pickup QR is not implemented.
- Send email/SMS/in-app notifications for verification, order/payment
  progress, delivery, application decisions, password reset, and support.
- Use outbox + retryable workers so a notification failure does not roll back
  a successful payment/order transition.

**Acceptance checks:** ticket does not expose another customer's data; a QR
cannot be used to change an order; support reports persist and can be tracked;
notification retries do not duplicate financial actions.

### Phase 11 — Admin dashboard, analytics, and audit

- Implemented: staff-only paginated user directory with search and role
  filtering, authorized order history/search, and PostgreSQL-backed analytics.
- Implemented: order/support/staff tabs are scoped to staff permissions, and
  analytics display server-side aggregates.
- Still required: audit access to user details, order records, exports, and
  staff actions; minimize and periodically review returned personal data.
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

- **Home:** no hard-coded availability or sample pricing presented as live;
  payment and delivery-dispatch limitations are explicit.
- **Order:** real secure document upload, authoritative quote, durable order,
  backend checkout, explicit errors and retry behavior.
- **Ticket:** real order details/status, authorized delivery QR, persistent
  support report, no exposed reusable secret; pickup QR remains unavailable.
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
