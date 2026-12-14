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
