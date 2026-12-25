process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);
process.env.R2_ACCOUNT_ID ||= 'test-account';
process.env.R2_ACCESS_KEY_ID ||= 'test-access-key';
process.env.R2_SECRET_ACCESS_KEY ||= 'test-secret-key';
process.env.R2_BUCKET ||= 'test-bucket';

const crypto = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const usersModule = require('../../src/modules/users');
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
  const validCodeHash = crypto.createHash('sha256').update('111111').digest('hex');
  const futureExpiry = new Date(Date.now() + 3600_000);
  let completeAttempt = 0;
  let payoutAttempt = 0;
  let transitionOrder1Attempt = 0;

  context.mock.method(usersModule, 'findAuthenticatedUser', async (_sessionId, id) => {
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
  context.mock.method(usersModule, 'hasRole', async (userId, role) => (
    userId === riderId && role === 'rider'
  ));

  context.mock.method(pool, 'query', async (sql, params = []) => {
    if (sql.includes('FROM staff_memberships')) {
      return {
        rows: params[0] === staffId
          ? [{ staff_role: 'administrator', granted_at: new Date() }]
          : [],
      };
    }
    if (sql.includes("WHERE j.status = 'offered'")) {
      return { rows: [{ id: 'offer-1' }] };
    }
    if (sql.includes('SELECT availability_status')) {
      return { rows: [{ availability_status: 'offline' }] };
    }
    if (sql.includes('SELECT j.id, j.order_id') && sql.includes('WHERE j.id = $1')) {
      return { rows: [{ id: params[0], status: 'claimed' }] };
    }
    if (sql.includes('SELECT id FROM delivery_jobs')) {
      return {
        rows: params[1] === riderId && params[0] !== 'unassigned'
          ? [{ id: params[0] }]
          : [],
      };
    }
    if (sql.includes('completed_jobs')) {
      return {
        rows: [{
          balance_kobo: '5000',
          earned_kobo: '5000',
          paid_kobo: '0',
          completed_jobs: 1,
        }],
      };
    }
    if (sql.includes("WHERE approval_status = 'approved'")) {
      return { rows: [{ id: 'shop-1' }] };
    }
    if (sql.includes("WHERE id = $1 AND approval_status = 'approved'")) {
      return {
        rows: params[0] === 'missing'
          ? []
          : [{ id: params[0], name: 'Test shop' }],
      };
    }
    if (sql.includes('FROM shop_prices')) {
      return { rows: [{ version: 1, black_white_per_page_kobo: 10 }] };
    }
    if (sql.includes('SELECT 1') && sql.includes('FROM shops s')) {
      return {
        rows: params[1] === shopOwnerId ? [{ '?column?': 1 }] : [],
      };
    }
    if (sql.includes('UPDATE shops SET availability_status')) {
      return { rows: [] };
    }
    if (sql.includes('UPDATE shops') && sql.includes('seo_title')) {
      return {
        rows: [{
          id: params[0],
          seo_title: params[2],
          seo_description: params[4],
          latitude: params[6],
          longitude: params[7],
        }],
      };
    }
    if (
      sql.includes('COUNT(*)::integer AS count') &&
      sql.includes('FROM user_notifications')
    ) {
      return { rows: [{ count: 1 }] };
    }
    if (sql.includes('FROM user_notifications') && sql.includes('ORDER BY created_at DESC')) {
      return {
        rows: [{
          id: '00000000-0000-4000-8000-000000000022',
          order_id: 'order-1',
          title: 'Order PF-1 updated',
          body: 'Your order is now Printing.',
          created_at: new Date(),
          read_at: null,
        }],
      };
    }
    if (sql.includes('UPDATE user_notifications') && sql.includes('RETURNING')) {
      return {
        rows: [{
          id: params[0],
          order_id: 'order-1',
          title: 'Order PF-1 updated',
          body: 'Your order is now Printing.',
          created_at: new Date(),
          read_at: new Date(),
        }],
      };
    }
    if (sql.includes('UPDATE user_notifications')) {
      return { rows: [] };
    }
    if (sql.includes('FROM orders') && sql.includes('WHERE shop_id = $1')) {
      return { rows: [{ id: 'order-1' }] };
    }
    if (sql.includes('AS paid_revenue_kobo')) {
      return {
        rows: [{
          order_count: 1,
          active_orders: 1,
          completed_orders: 0,
          paid_revenue_kobo: '0',
          pending_balance_kobo: '0',
          available_balance_kobo: '0',
          withdrawn_kobo: '0',
        }],
      };
    }
    if (sql.includes('FROM orders o') && sql.includes('LEFT JOIN delivery_jobs j')) {
      if (params[0] === 'tracking-order' && params[1] === studentId) {
        return {
          rows: [{
            order_id: 'tracking-order',
            delivery_job_id: 'job-1',
            status: 'claimed',
            sharing: true,
            latitude: 6.4,
            longitude: 3.4,
            accuracy: 10,
            observed_at: '2026-12-12T06:00:00.000Z',
          }],
        };
      }
      return { rows: [] };
    }
    if (sql.includes('INSERT INTO uploads')) {
      return { rows: [{ id: 'upload-1', expires_at: new Date(Date.now() + 86400_000) }] };
    }
    if (sql.includes('SELECT id, object_key, media_type, byte_size')) {
      return {
        rows: params[0] === 'missing'
          ? []
          : [{
              id: params[0],
              object_key: 'uploads/student/upload-1/doc.pdf',
              media_type: 'application/pdf',
              byte_size: 100,
              scan_status: 'clean',
              lifecycle_status: 'ready',
            }],
      };
    }
    if (sql.includes('SELECT u.object_key, u.original_filename')) {
      return {
        rows: params[0] === 'missing'
          ? []
          : [{
              object_key: 'uploads/student/upload-1/doc.pdf',
              original_filename: 'doc.pdf',
              application_id: null,
            }],
      };
    }
    return { rows: [] };
  });

  context.mock.method(pool, 'connect', async () => {
    let claimKey = null;
    return {
      async query(sql, params = []) {
        if (sql.includes('WHERE claim_idempotency_key = $1')) {
          claimKey = params[0];
          return { rows: [] };
        }
        if (sql.includes('SELECT availability_status') && sql.includes('FROM rider_profiles')) {
          return {
            rows: [{
              availability_status: claimKey === 'claim-3' ? 'offline' : 'online',
            }],
          };
        }
        if (sql.includes('SELECT 1 FROM delivery_jobs')) {
          const active = !claimKey || claimKey === 'claim-4';
          return { rows: active ? [{ '?column?': 1 }] : [] };
        }
        if (sql.includes('UPDATE rider_profiles')) {
          return { rows: [{ availability_status: params[1] }] };
        }
        if (sql.includes("SET status = 'claimed'")) {
          return {
            rows: params[0] === 'unavailable'
              ? []
              : [{ id: params[0], status: 'claimed' }],
          };
        }
        if (sql.includes("SET status = 'picked_up'")) {
          return {
            rows: params[0] === 'invalid-state'
              ? []
              : [{
                  id: params[0],
                  order_id: 'order-1',
                  rider_user_id: riderId,
                  status: 'picked_up',
                  picked_up_at: 'now',
                }],
          };
        }
        if (sql.includes('SELECT id, status') && sql.includes('FROM orders')) {
          return { rows: [{ id: params[0], status: 'paid' }] };
        }
        if (sql.includes('SELECT j.status, j.location_sharing_consent_at')) {
          if (params[0] === 'inactive') return { rows: [] };
          return {
            rows: [{
              status: 'claimed',
              location_sharing_consent_at: new Date(),
              rate_limited: params[0] === 'throttled',
            }],
          };
        }
        if (sql.includes('SET location_sharing_consent_at')) {
          return { rowCount: 1, rows: [{ id: params[0] }] };
        }
        if (sql.includes('SELECT j.delivery_code_hash')) {
          completeAttempt += 1;
          if (completeAttempt === 1) {
            return { rows: [{ status: 'completed' }] };
          }
          if (completeAttempt === 2) {
            return {
              rows: [{
                status: 'claimed',
                payment_status: 'paid',
                ticket_validated_at: new Date(),
                delivery_code_hash: validCodeHash,
                delivery_code_expires_at: futureExpiry,
                failed_attempt_count: 5,
                rider_payout_kobo: '0',
                shop_id: null,
              }],
            };
          }
          return {
            rows: [{
              status: 'claimed',
              payment_status: 'paid',
              ticket_validated_at: new Date(),
              delivery_code_hash: validCodeHash,
              delivery_code_expires_at: futureExpiry,
              failed_attempt_count: 0,
              rider_payout_kobo: '0',
              shop_id: null,
              order_id: 'order-1',
              order_status: 'handed_to_rider',
            }],
          };
        }
        if (sql.includes('FROM rider_ledger_accounts')) {
          payoutAttempt += 1;
          return {
            rows: [{ balance_kobo: payoutAttempt === 2 ? '500' : '5000' }],
          };
        }
        if (sql.includes('INSERT INTO rider_ledger_entries')) {
          if (params[2] === 'duplicate') {
            const err = new Error('duplicate payout reference');
            err.code = '23505';
            err.constraint = 'rider_ledger_payout_reference_unique';
            throw err;
          }
          return {
            rows: [{
              id: 'entry-1',
              entry_type: 'payout',
              amount_kobo: params[1],
              payout_reference: params[2],
              created_at: new Date(),
            }],
          };
        }
        if (sql.includes('SELECT id FROM shops WHERE id = $1 FOR UPDATE')) {
          return { rows: [{ id: params[0] }] };
        }
        if (sql.includes('MAX(version)')) {
          return { rows: [{ version: 2 }] };
        }
        if (sql.includes('INSERT INTO shop_prices')) {
          return {
            rows: [{
              version: params[1],
              black_white_per_page_kobo: params[2],
              colour_per_page_kobo: params[3],
              spiral_per_copy_kobo: params[4],
              hardcover_per_copy_kobo: params[5],
            }],
          };
        }
        if (sql.includes('FROM orders o') && sql.includes('FOR UPDATE OF o')) {
          if (params[0] === 'missing') return { rows: [] };
          if (params[0] === 'invalid-state') {
            return {
              rows: [{
                id: 'invalid-state',
                shop_id: 'shop-1',
                status: 'ready',
                payment_status: 'paid',
                fulfillment_mode: 'pickup',
                subtotal_kobo: '1000',
              }],
            };
          }
          transitionOrder1Attempt += 1;
          if (transitionOrder1Attempt === 1) {
            return {
              rows: [{
                id: 'order-1',
                shop_id: 'shop-1',
                status: 'placed',
                payment_status: 'paid',
                fulfillment_mode: 'delivery',
                subtotal_kobo: '1000',
              }],
            };
          }
          return {
            rows: [{
              id: 'order-1',
              shop_id: 'shop-1',
              status: 'accepted',
              payment_status: 'unpaid',
              fulfillment_mode: 'delivery',
              subtotal_kobo: '1000',
            }],
          };
        }
        if (sql.includes('FROM orders o') && sql.includes('WHERE o.id = $1 AND o.user_id = $2')) {
          return {
            rows: params[0] === 'missing'
              ? []
              : [{
                  id: params[0],
                  user_id: params[1],
                  status: 'placed',
                  payment_status: 'unpaid',
                  fulfillment_mode: 'pickup',
                }],
          };
        }
        return { rows: [] };
      },
      release() {},
    };
  });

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

  let response = await request('/shops/shop-1/profile', {
    method: 'PATCH',
    userId: shopOwnerId,
    body: {
      seo_title: 'Campus print shop',
      seo_description: 'Fast printing near campus.',
      latitude: 7.52,
      longitude: 4.51,
    },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).shop.seo_title, 'Campus print shop');
  response = await request('/shops/shop-1/profile', {
    method: 'PATCH',
    userId: shopOwnerId,
    body: { latitude: 91, longitude: 4.51 },
  });
  assert.equal(response.status, 400);
  response = await request('/shops/shop-1/profile', {
    method: 'PATCH',
    userId: studentId,
    body: { seo_title: 'Unauthorized' },
  });
  assert.equal(response.status, 403);

  response = await request('/notifications', { userId: studentId });
  assert.equal(response.status, 200);
  const notificationResult = await response.json();
  assert.equal(notificationResult.notifications.length, 1);
  assert.equal(notificationResult.unread_count, 1);
  response = await request(
    '/notifications/00000000-0000-4000-8000-000000000022/read',
    { method: 'PATCH', userId: studentId },
  );
  assert.equal(response.status, 200);
  assert.ok((await response.json()).notification.read_at);
  response = await request('/notifications/read-all', {
    method: 'PATCH',
    userId: studentId,
  });
  assert.equal(response.status, 204);
  response = await request('/notifications/not-a-uuid/read', {
    method: 'PATCH',
    userId: studentId,
  });
  assert.equal(response.status, 400);

  response = await request('/rider/offers', { userId: riderId });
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
