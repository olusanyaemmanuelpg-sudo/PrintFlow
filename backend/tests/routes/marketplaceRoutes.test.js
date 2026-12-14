process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const userModel = require('../../src/models/userModel');
const staffModel = require('../../src/models/staffModel');
const riderModel = require('../../src/models/riderModel');
const shopModel = require('../../src/models/shopModel');
const uploadModel = require('../../src/models/uploadModel');
const orderService = require('../../src/services/orderService');
const riderService = require('../../src/services/riderService');
const shopService = require('../../src/services/shopService');
const uploadService = require('../../src/services/uploadService');
const app = require('../../src/app');

const riderId = '00000000-0000-4000-8000-000000000011';
const shopOwnerId = '00000000-0000-4000-8000-000000000012';
const studentId = '00000000-0000-4000-8000-000000000013';
const missingSessionUserId = '00000000-0000-4000-8000-000000000014';
const sessionId = '00000000-0000-4000-8000-000000000015';
const staffId = '00000000-0000-4000-8000-000000000016';

function tokenFor(userId, claims = {}) {
  return jwt.sign({ sid: sessionId, ...claims }, process.env.JWT_ACCESS_SECRET, {
    subject: userId,
    expiresIn: 60,
  });
}

test('exercises rider, shop, order, and upload endpoints and access checks', async (context) => {
  context.mock.method(userModel, 'findAuthenticatedUser', async (_sessionId, id) => {
    if (id === missingSessionUserId) return null;
    const roles = id === riderId
      ? ['rider']
      : id === shopOwnerId
        ? ['shop_owner']
        : id === staffId ? ['staff'] : ['student'];
    return {
      id,
      roles,
      full_name: 'Test User',
      email: 'test@example.edu',
      phone: null,
      phone_verified_at: null,
    };
  });
  context.mock.method(staffModel, 'findMembership', async (id) => (
    id === staffId ? { staff_role: 'administrator' } : null
  ));

  context.mock.method(riderModel, 'listOffers', async () => [{ id: 'offer-1' }]);
  context.mock.method(riderModel, 'getAvailability', async () => 'offline');
  context.mock.method(riderModel, 'getActiveJob', async (jobId) => ({
    id: jobId,
    status: 'claimed',
  }));
  context.mock.method(riderModel, 'isJobAssigned', async (jobId, userId) => (
    userId === riderId && jobId !== 'unassigned'
  ));
  context.mock.method(riderModel, 'markJobPickedUp', async (jobId) => (
    jobId === 'invalid-state'
      ? null
      : { id: jobId, status: 'picked_up', picked_up_at: 'now' }
  ));
  context.mock.method(riderModel, 'getEarnings', async () => ({
    balance_kobo: '5000',
    earned_kobo: '5000',
    paid_kobo: '0',
    completed_jobs: 1,
  }));
  context.mock.method(riderService, 'setAvailability', async (_id, online) => (
    online
      ? { kind: 'updated', availability: 'online' }
      : { kind: 'active_delivery' }
  ));
  context.mock.method(riderService, 'claimDeliveryJob', async ({ jobId }) => (
    jobId === 'unavailable'
      ? { kind: 'conflict' }
      : jobId === 'offline'
        ? { kind: 'offline' }
        : jobId === 'active'
          ? { kind: 'active_delivery' }
      : { kind: 'claimed', deliveryJob: { id: jobId, status: 'claimed' } }
  ));
  context.mock.method(riderService, 'recordLocation', async (jobId) => (
    jobId === 'throttled'
      ? { kind: 'rate_limited' }
      : jobId === 'inactive'
        ? { kind: 'inactive' }
        : { kind: 'recorded' }
  ));
  context.mock.method(riderService, 'updateLocationConsent', async (_jobId, _riderId, sharing) => (
    ({ kind: 'updated', sharing })
  ));
  context.mock.method(riderService, 'recordPayout', async ({ reference }) => (
    reference === 'duplicate'
      ? { kind: 'duplicate_reference' }
      : reference === 'insufficient'
        ? { kind: 'insufficient_balance' }
        : {
            kind: 'recorded',
            payout: { amount_kobo: '1000', payout_reference: reference },
            balanceKobo: '4000',
          }
  ));
  context.mock.method(riderService, 'completeDelivery', async (_jobId, _riderId, code) => {
    if (code === '111112') return { kind: 'inactive' };
    if (code === '111113') return { kind: 'locked' };
    if (code === '111114') return { kind: 'invalid_code' };
    return { kind: 'completed' };
  });

  context.mock.method(shopModel, 'listApprovedShops', async () => [{ id: 'shop-1' }]);
  context.mock.method(shopModel, 'findApprovedShop', async (shopId) => (
    shopId === 'missing' ? null : { id: shopId, name: 'Test shop' }
  ));
  context.mock.method(shopModel, 'findLatestPrices', async () => ({
    version: 1,
    black_white_per_page_kobo: 10,
  }));
  context.mock.method(shopModel, 'canManageShop', async (_shopId, userId) => (
    userId === shopOwnerId
  ));
  context.mock.method(shopModel, 'setAvailability', async () => {});
  context.mock.method(shopModel, 'listOrders', async () => [{ id: 'order-1' }]);
  context.mock.method(shopModel, 'getDashboard', async () => ({
    order_count: 1,
    active_orders: 1,
    completed_orders: 0,
    paid_revenue_kobo: '0',
  }));
  context.mock.method(shopService, 'updatePrices', async ({ prices }) => ({
    version: 2,
    prices,
  }));
  context.mock.method(shopService, 'transitionOrder', async ({ orderId, nextStatus }) => {
    if (orderId === 'missing') return { kind: 'forbidden' };
    if (orderId === 'invalid-state') {
      return { kind: 'invalid_transition', currentStatus: 'placed' };
    }
    if (nextStatus === 'printing') return { kind: 'payment_required' };
    return { kind: 'updated', order: { id: orderId, status: nextStatus } };
  });

  context.mock.method(orderService, 'getOrderForUser', async (orderId, userId) => (
    orderId === 'missing' ? null : { id: orderId, user_id: userId }
  ));
  context.mock.method(orderService, 'getTrackingForOrder', async (orderId, userId) => (
    orderId === 'tracking-order' && userId === studentId
      ? {
          order_id: orderId,
          tracking: {
            status: 'claimed',
            sharing: true,
            location: {
              latitude: 6.4,
              longitude: 3.4,
              accuracy: 10,
              observed_at: '2026-12-12T06:00:00.000Z',
            },
          },
        }
      : null
  ));
  context.mock.method(uploadService, 'createUpload', async () => ({
    upload: { id: 'upload-1' },
    uploadUrl: 'https://storage.example/upload',
  }));
  context.mock.method(uploadModel, 'markUploadComplete', async (uploadId) => (
    uploadId === 'missing' ? null : { id: uploadId, lifecycle_status: 'ready' }
  ));
  context.mock.method(uploadService, 'completeUpload', async (uploadId) => (
    uploadId === 'missing'
      ? null
      : { id: uploadId, scan_status: 'clean', lifecycle_status: 'ready' }
  ));
  context.mock.method(uploadService, 'getDownloadUrl', async (uploadId) => (
    uploadId === 'missing' ? null : 'https://storage.example/download'
  ));

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  async function request(path, {
    method = 'GET',
    userId,
    body,
    headers = {},
  } = {}) {
    const requestHeaders = { ...headers };
    if (userId) {
      const claims = userId === staffId ? { amr: ['pwd', 'totp'] } : {};
      requestHeaders.authorization = `Bearer ${tokenFor(userId, claims)}`;
    }
    if (body !== undefined) requestHeaders['content-type'] = 'application/json';
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  let response = await request('/rider/offers', { userId: riderId });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { offers: [{ id: 'offer-1' }] });
  response = await request('/rider/offers');
  assert.equal(response.status, 401);
  response = await request('/rider/offers', { userId: studentId });
  assert.equal(response.status, 403);
  response = await request('/rider/offers', { userId: missingSessionUserId });
  assert.equal(response.status, 401);

  response = await request('/riders/me/availability', { userId: riderId });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { availability: 'offline' });
  response = await request('/riders/me/availability', {
    method: 'PATCH',
    userId: riderId,
    body: { online: 'yes' },
  });
  assert.equal(response.status, 400);
  response = await request('/riders/me/availability', {
    method: 'PATCH',
    userId: riderId,
    body: { online: true },
  });
  assert.equal(response.status, 200);
  response = await request('/riders/me/availability', {
    method: 'PATCH',
    userId: riderId,
    body: { online: false },
  });
  assert.equal(response.status, 409);

  response = await request('/delivery-jobs/job-1/claim', {
    method: 'POST',
    userId: riderId,
  });
  assert.equal(response.status, 400);
  response = await request('/delivery-jobs/job-1/claim', {
    method: 'POST',
    userId: riderId,
    headers: { 'idempotency-key': 'claim-no-consent' },
  });
  assert.equal(response.status, 400);
  response = await request('/delivery-jobs/job-1/claim', {
    method: 'POST',
    userId: riderId,
    headers: { 'idempotency-key': 'claim-1' },
    body: { share_location: true },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    delivery_job: { id: 'job-1', status: 'claimed' },
  });
  response = await request('/delivery-jobs/unavailable/claim', {
    method: 'POST',
    userId: riderId,
    headers: { 'idempotency-key': 'claim-2' },
    body: { share_location: true },
  });
  assert.equal(response.status, 409);
  response = await request('/delivery-jobs/offline/claim', {
    method: 'POST',
    userId: riderId,
    headers: { 'idempotency-key': 'claim-3' },
    body: { share_location: true },
  });
  assert.equal(response.status, 409);
  response = await request('/delivery-jobs/active/claim', {
    method: 'POST',
    userId: riderId,
    headers: { 'idempotency-key': 'claim-4' },
    body: { share_location: true },
  });
  assert.equal(response.status, 409);

  response = await request('/delivery-jobs/job-1/pickup', {
    method: 'POST',
    userId: riderId,
  });
  assert.equal(response.status, 200);
  response = await request('/delivery-jobs/job-1', { userId: riderId });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).delivery_job.id, 'job-1');
  response = await request('/delivery-jobs/invalid-state/pickup', {
    method: 'POST',
    userId: riderId,
  });
  assert.equal(response.status, 409);
  response = await request('/delivery-jobs/unassigned/pickup', {
    method: 'POST',
    userId: riderId,
  });
  assert.equal(response.status, 403);

  response = await request('/delivery-jobs/job-1/location', {
    method: 'POST',
    userId: riderId,
    body: { latitude: 6.4, longitude: 3.4, accuracy: 10 },
  });
  assert.equal(response.status, 201);
  response = await request('/delivery-jobs/throttled/location', {
    method: 'POST',
    userId: riderId,
    body: { latitude: 6.4, longitude: 3.4 },
  });
  assert.equal(response.status, 429);
  response = await request('/delivery-jobs/job-1/location', {
    method: 'POST',
    userId: riderId,
    body: { latitude: 91, longitude: 3.4 },
  });
  assert.equal(response.status, 400);
  response = await request('/delivery-jobs/job-1/location', {
    method: 'POST',
    userId: riderId,
    body: { latitude: 6.4, longitude: 3.4, accuracy: -1 },
  });
  assert.equal(response.status, 400);
  response = await request('/delivery-jobs/inactive/location', {
    method: 'POST',
    userId: riderId,
    body: { latitude: 6.4, longitude: 3.4 },
  });
  assert.equal(response.status, 409);
  response = await request('/delivery-jobs/job-1/location-consent', {
    method: 'PATCH',
    userId: riderId,
    body: { share_location: false },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sharing: false });

  response = await request('/delivery-jobs/job-1/complete', {
    method: 'POST',
    userId: riderId,
    body: { code: 'bad' },
  });
  assert.equal(response.status, 400);
  for (const [code, status] of [
    ['111112', 409],
    ['111113', 423],
    ['111114', 400],
    ['111111', 200],
  ]) {
    response = await request('/delivery-jobs/job-1/complete', {
      method: 'POST',
      userId: riderId,
      body: { code },
    });
    assert.equal(response.status, status);
  }
  response = await request('/riders/me/earnings', { userId: riderId });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).earnings, {
    balance_kobo: '5000',
    earned_kobo: '5000',
    paid_kobo: '0',
    completed_jobs: 1,
  });
  response = await request(`/riders/${riderId}/payouts`, {
    method: 'POST',
    userId: staffId,
    body: { amount_kobo: 1000, reference: 'bank-transfer-1' },
  });
  assert.equal(response.status, 201);
  response = await request(`/riders/${riderId}/payouts`, {
    method: 'POST',
    userId: studentId,
    body: { amount_kobo: 1000, reference: 'bank-transfer-2' },
  });
  assert.equal(response.status, 403);
  response = await request(`/riders/${riderId}/payouts`, {
    method: 'POST',
    userId: staffId,
    body: { amount_kobo: 1000, reference: 'insufficient' },
  });
  assert.equal(response.status, 409);
  response = await request(`/riders/${riderId}/payouts`, {
    method: 'POST',
    userId: staffId,
    body: { amount_kobo: 1000, reference: 'duplicate' },
  });
  assert.equal(response.status, 409);

  response = await request('/shops');
  assert.equal(response.status, 200);
  response = await request('/shops/shop-1');
  assert.equal(response.status, 200);
  response = await request('/shops/missing');
  assert.equal(response.status, 404);
  response = await request('/shops/shop-1/prices');
  assert.equal(response.status, 200);
  response = await request('/shops/shop-1/prices', {
    method: 'PUT',
    userId: shopOwnerId,
    body: {
      black_white_per_page_kobo: 10,
      colour_per_page_kobo: 20,
      spiral_per_copy_kobo: 30,
      hardcover_per_copy_kobo: 40,
    },
  });
  assert.equal(response.status, 201);
  response = await request('/shops/shop-1/prices', {
    method: 'PUT',
    userId: shopOwnerId,
    body: {
      black_white_per_page_kobo: -1,
      colour_per_page_kobo: 20,
      spiral_per_copy_kobo: 30,
      hardcover_per_copy_kobo: 40,
    },
  });
  assert.equal(response.status, 400);
  response = await request('/shops/shop-1/prices', {
    method: 'PUT',
    userId: studentId,
    body: {
      black_white_per_page_kobo: 10,
      colour_per_page_kobo: 20,
      spiral_per_copy_kobo: 30,
      hardcover_per_copy_kobo: 40,
    },
  });
  assert.equal(response.status, 403);

  response = await request('/shops/shop-1/availability', {
    method: 'PATCH',
    userId: shopOwnerId,
    body: { availability_status: 'online' },
  });
  assert.equal(response.status, 200);
  response = await request('/shops/shop-1/availability', {
    method: 'PATCH',
    userId: shopOwnerId,
    body: { availability_status: 'busy' },
  });
  assert.equal(response.status, 400);
  response = await request('/shops/shop-1/orders', { userId: shopOwnerId });
  assert.equal(response.status, 200);
  response = await request('/shops/shop-1/dashboard', { userId: shopOwnerId });
  assert.equal(response.status, 200);

  response = await request('/orders/order-1/transitions', {
    method: 'POST',
    userId: shopOwnerId,
    body: { status: 'accepted' },
  });
  assert.equal(response.status, 200);
  response = await request('/orders/order-1/transitions', {
    method: 'POST',
    userId: shopOwnerId,
    body: { status: 'not-a-status' },
  });
  assert.equal(response.status, 400);
  response = await request('/orders/invalid-state/transitions', {
    method: 'POST',
    userId: shopOwnerId,
    body: { status: 'accepted' },
  });
  assert.equal(response.status, 409);
  response = await request('/orders/order-1/transitions', {
    method: 'POST',
    userId: shopOwnerId,
    body: { status: 'printing' },
  });
  assert.equal(response.status, 409);
  response = await request('/orders/missing/transitions', {
    method: 'POST',
    userId: shopOwnerId,
    body: { status: 'accepted' },
  });
  assert.equal(response.status, 403);

  response = await request('/orders/order-1', { userId: studentId });
  assert.equal(response.status, 200);
  response = await request('/orders/tracking-order/tracking', {
    userId: studentId,
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const tracking = await response.json();
  assert.equal(tracking.tracking.location.latitude, 6.4);
  response = await request('/orders/tracking-order/tracking', {
    userId: riderId,
  });
  assert.equal(response.status, 404);
  response = await request('/orders/missing', { userId: studentId });
  assert.equal(response.status, 404);
  response = await request('/orders/order-1');
  assert.equal(response.status, 401);
  response = await fetch(`${baseUrl}/me`, {
    headers: { authorization: `Bearer ${tokenFor(staffId)}` },
  });
  assert.equal(response.status, 401);
  response = await fetch(`${baseUrl}/me`, {
    headers: {
      authorization: `Bearer ${tokenFor(staffId, { amr: ['pwd', 'totp'] })}`,
    },
  });
  assert.equal(response.status, 200);

  response = await request('/uploads', {
    method: 'POST',
    userId: studentId,
    body: { content_type: 'application/pdf', byte_size: 100 },
  });
  assert.equal(response.status, 201);
  response = await request('/uploads', {
    method: 'POST',
    userId: studentId,
    body: { content_type: 'text/plain', byte_size: 100 },
  });
  assert.equal(response.status, 400);
  response = await request('/uploads', {
    method: 'POST',
    userId: studentId,
    body: { content_type: 'application/pdf', byte_size: 26 * 1024 * 1024 },
  });
  assert.equal(response.status, 400);
  response = await request('/uploads/upload-1/complete', {
    method: 'POST',
    userId: studentId,
  });
  assert.equal(response.status, 202);
  response = await request('/uploads/missing/complete', {
    method: 'POST',
    userId: studentId,
  });
  assert.equal(response.status, 404);
  response = await request('/uploads/upload-1/download', { userId: studentId });
  assert.equal(response.status, 200);
  response = await request('/uploads/missing/download', { userId: studentId });
  assert.equal(response.status, 404);
});
