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
explicitly unpaid and shops must not begin fulfillment. Set
`VITE_GOOGLE_MAPS_API_KEY` to render ticket tracking on
Google Maps; the map provider receives the coordinates displayed on the ticket
and may charge for usage. Without the key, the ticket displays the latest
authorized coordinates without loading a third-party map.
