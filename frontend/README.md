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

The backend currently has no API for creating quotes/orders, Novac payments,
role applications, owner-specific shop dashboard discovery, or admin
user/order/application listings. The frontend does not report those prototype
flows as successful.
