# PrintFlow frontend

Set `VITE_API_BASE_URL` in `.env` to the backend API base URL (see
`.env.example`, default `http://localhost:5000/api/v1`). Start the backend and
apply its migrations before using the frontend. The frontend keeps the short
lived access token in memory and sends the refresh cookie with API requests.

Student registration and login, phone verification, password recovery, account
profile loading, shop discovery/prices, document upload, rider delivery
actions, and owner-authorized order lookup (for example
`#ticket?orderId=<order-uuid>`) use the backend API. Staff sign-in requires an
operator-provisioned email and password plus the current six-digit
authenticator code.

Applications, staff application review, server-calculated quotes, unpaid order
creation, the shop dashboard, order history/tracking, and support reports use
the backend API. Uploads are validated for size and file type on completion;
ClamAV malware scanning is paused by default (`MALWARE_SCAN_ENABLED=false`)
and can be re-enabled in the backend environment. Schedule the backend's
`npm run db:cleanup-uploads` at least daily.

Signed-in users can review and mark order-status notifications as read from
their account page. The account page refreshes its feed every 30 seconds while
open; browser or email push delivery is not configured.

Students can opt in to nearby-shop sorting from the order form. Their GPS
coordinates are used only in the browser and are not sent to or stored by the
API. Shop owners can set a shop pin from their current device or enter
coordinates manually; those shop coordinates are public so distance sorting
works. Rider location sharing remains separately consent-based and is limited
to active deliveries.

Approved shop owners can edit a public shop page's search title and description.
Billing/paid entitlements are not connected. Shop profile metadata updates in
the client-rendered app; search and social crawlers may need server-side
rendering or prerendered routes for reliable indexing and link previews.

Payment/checkout, QR tickets, admin order/analytics views, and staff support
handling are not implemented. The admin user directory is live. Orders are
explicitly unpaid and shops must not begin fulfillment. Ticket tracking uses
Leaflet with OpenStreetMap tiles and requests campus-hall routes and estimated
travel times from OSRM. `VITE_OSRM_BASE_URL` can point to another OSRM
deployment; by default it uses the public OSRM demo server, which is for
testing and has no production availability guarantee. OpenStreetMap's public
tile server is also subject to its usage policy and is not an unlimited
production tile service. Off-campus orders show the rider's live position but
not a route or ETA until an exact destination pin is collected.
