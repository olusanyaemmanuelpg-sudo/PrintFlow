process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const quotesModule = require('../../src/modules/quotes');
const shopsModule = require('../../src/modules/shops');
const uploadsModule = require('../../src/modules/uploads');
const usersModule = require('../../src/modules/users');
const app = require('../../src/app');

const studentId = '00000000-0000-4000-8000-000000000031';
const staffId = '00000000-0000-4000-8000-000000000032';
const sessionId = '00000000-0000-4000-8000-000000000033';
const uploadId = '00000000-0000-4000-8000-000000000034';
const quoteId = '00000000-0000-4000-8000-000000000035';
const applicationId = '00000000-0000-4000-8000-000000000036';
const reviewerId = '00000000-0000-4000-8000-000000000041';
const supportId = '00000000-0000-4000-8000-000000000042';

function tokenFor(userId) {
  const claims = userId === staffId ? { amr: ['pwd', 'totp'] } : {};
  const staffClaims =
    userId === reviewerId || userId === supportId
      ? { amr: ['pwd', 'totp'] }
      : claims;
  return jwt.sign(
    { sid: sessionId, ...staffClaims },
    process.env.JWT_ACCESS_SECRET,
    {
      subject: userId,
      expiresIn: 60,
    },
  );
}

test('exposes authenticated application, quote, order, and support workflows', async (context) => {
  context.mock.method(usersModule, 'findAuthenticatedUser', async (_sid, id) => ({
    id,
    roles:
      [staffId, reviewerId, supportId].includes(id)
        ? ['staff']
        : ['student'],
    full_name: 'Test Student',
    email: 'student@example.edu',
    phone: '+2348012345678',
    phone_verified_at: new Date(),
  }));
  context.mock.method(usersModule, 'listUsersForStaff', async (filters) => ({
    users: [
      {
        id: studentId,
        full_name: 'Test Student',
        email: 'student@example.edu',
        phone: '+2348012345678',
        roles: ['student'],
      },
    ],
    total: filters.role === 'student' ? 1 : 2,
  }));
  context.mock.method(usersModule, 'hasRole', async () => false);
  context.mock.method(usersModule, 'grantRole', async () => {});
  context.mock.method(
    uploadsModule,
    'findOwnedCleanUploadsForApplication',
    async (_client, _userId, uploadIds) => uploadIds.map((id) => ({ id })),
  );
  context.mock.method(uploadsModule, 'retainUploadsUntilDecision', async () => {});
  context.mock.method(
    uploadsModule,
    'extendUploadRetentionAfterDecision',
    async () => {},
  );
  context.mock.method(
    uploadsModule,
    'findCleanUploadForQuote',
    async () => ({ id: uploadId }),
  );
  context.mock.method(
    uploadsModule,
    'findCleanUploadForOrder',
    async () => ({ id: uploadId }),
  );
  context.mock.method(
    shopsModule,
    'findApprovedOnlineShopWithPrices',
    async (shopId) => ({
      shop_id: shopId,
      shop_name: 'Campus Print',
      version: 1,
      black_white_per_page_kobo: '200',
      colour_per_page_kobo: '400',
      spiral_per_copy_kobo: '50000',
      hardcover_per_copy_kobo: '150000',
    }),
  );
  context.mock.method(shopsModule, 'verifyShopOpenForOrder', async () => ({
    approval_status: 'approved',
    availability_status: 'online',
    version: 1,
  }));
  context.mock.method(quotesModule, 'findQuoteForOrder', async () => ({
    id: quoteId,
    user_id: studentId,
    shop_id: '00000000-0000-4000-8000-000000000040',
    shop_price_version: 1,
    specs: {
      upload_id: uploadId,
      print_type: 'colour',
      paper_size: 'A4',
      page_count: 24,
      copies: 1,
      binding: 'none',
      fulfillment_mode: 'pickup',
      destination: null,
    },
    subtotal_kobo: '9600',
    delivery_fee_kobo: '0',
    total_kobo: '9600',
    currency: 'NGN',
    is_valid: true,
  }));
  context.mock.method(pool, 'query', async (sql, params = []) => {
    if (sql.includes('FROM staff_memberships')) {
      const roles = {
        [staffId]: 'administrator',
        [reviewerId]: 'reviewer',
        [supportId]: 'support',
      };
      return {
        rows: roles[params[0]]
          ? [{ staff_role: roles[params[0]], granted_at: new Date() }]
          : [],
      };
    }
    if (sql.includes('count(*)::int AS total')) {
      return { rows: [{ total: 0 }] };
    }
    if (sql.includes('AS active_orders')) {
      return {
        rows: [
          {
            order_count: 0,
            unpaid_orders: 0,
            active_orders: 0,
            completed_orders: 0,
            paid_orders: 0,
            verified_paid_order_value_kobo: '0',
          },
        ],
      };
    }
    if (sql.includes('INSERT INTO quotes')) {
      return {
        rows: [
          {
            id: quoteId,
            user_id: params[0],
            shop_id: params[1],
            shop_price_version: params[2],
            specs: params[3],
            subtotal_kobo: params[4],
            delivery_fee_kobo: params[5],
            total_kobo: params[6],
            currency: 'NGN',
            expires_at: params[7],
            created_at: new Date(),
          },
        ],
      };
    }
    if (sql.includes('INSERT INTO support_reports')) {
      return {
        rows: [
          {
            id: '00000000-0000-4000-8000-000000000038',
            order_id: params[0],
            category: params[2],
            status: 'open',
            created_at: new Date(),
          },
        ],
      };
    }
    return { rows: [] };
  });
  context.mock.method(pool, 'connect', async () => ({
    async query(sql, params = []) {
      if (sql.includes('INSERT INTO order_idempotency_keys')) {
        return { rowCount: 1, rows: [{ user_id: params[0] }] };
      }
      if (sql.includes('FROM application_documents')) {
        return {
          rows: [
            {
              upload_id: uploadId,
              document_type: 'student_id',
              scan_status: 'clean',
              expires_at: null,
            },
            {
              upload_id: '00000000-0000-4000-8000-000000000039',
              document_type: 'selfie',
              scan_status: 'clean',
              expires_at: null,
            },
          ],
        };
      }
      if (sql.includes('FROM role_applications a')) {
        return {
          rows: [
            {
              id: applicationId,
              user_id: studentId,
              application_type: 'rider',
              status: 'pending',
              submitted_data: {},
              policy_version: '1.0',
              policy_accepted_at: new Date(),
              shop_id: null,
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO role_applications')) {
        return {
          rows: [
            {
              id: applicationId,
              user_id: params[0],
              application_type: params[1],
              status: 'pending',
              submitted_data: params[2],
              policy_version: params[3],
              policy_accepted_at: new Date(),
              submitted_at: new Date(),
            },
          ],
        };
      }
      if (sql.includes('UPDATE role_applications')) {
        return {
          rows: [
            {
              id: applicationId,
              user_id: studentId,
              application_type: 'rider',
              status: 'approved',
              submitted_data: {},
              policy_version: '1.0',
              policy_accepted_at: new Date(),
              decision_reason: null,
              submitted_at: new Date(),
              decided_at: new Date(),
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO orders')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000037',
              order_number: params[0],
              status: 'placed',
              payment_status: 'unpaid',
              total_kobo: params[8],
              currency: params[9],
              fulfillment_mode: params[10],
              created_at: new Date(),
            },
          ],
        };
      }
      return { rows: [] };
    },
    release() {},
  }));

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  async function request(path, { method = 'GET', userId = studentId, body, headers = {} } = {}) {
    const requestHeaders = {
      authorization: `Bearer ${tokenFor(userId)}`,
      ...headers,
    };
    if (body !== undefined) requestHeaders['content-type'] = 'application/json';
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  let response = await request('/applications/riders', {
    method: 'POST',
    body: {
      accepted_policy: true,
      policy_version: '1.0',
      data: { area: 'Angola Hall', delivery_method: 'on_foot' },
      documents: [
        { document_type: 'student_id', upload_id: uploadId },
        { document_type: 'selfie', upload_id: '00000000-0000-4000-8000-000000000039' },
      ],
    },
  });
  assert.equal(response.status, 201);
  response = await request('/applications/me');
  assert.equal(response.status, 200);

  response = await request('/admin/applications');
  assert.equal(response.status, 403);
  response = await request('/admin/applications', { userId: staffId });
  assert.equal(response.status, 200);
  response = await request('/admin/users');
  assert.equal(response.status, 403);
  response = await request('/admin/users?role=student&search=test&limit=10&offset=0', {
    userId: staffId,
  });
  assert.equal(response.status, 200);
  const userDirectory = await response.json();
  assert.equal(userDirectory.users[0].email, 'student@example.edu');
  assert.deepEqual(userDirectory.pagination, {
    total: 1,
    limit: 10,
    offset: 0,
  });

  response = await request('/admin/staff/me', { userId: staffId });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).staff.role, 'administrator');
  response = await request('/admin/orders', { userId: staffId });
  assert.equal(response.status, 200);
  response = await request('/admin/analytics', { userId: staffId });
  assert.equal(response.status, 200);
  response = await request('/admin/support/reports', { userId: staffId });
  assert.equal(response.status, 200);

  response = await request('/admin/users', { userId: reviewerId });
  assert.equal(response.status, 403);
  response = await request('/admin/applications', { userId: reviewerId });
  assert.equal(response.status, 200);
  response = await request('/admin/analytics', { userId: supportId });
  assert.equal(response.status, 403);
  response = await request('/admin/support/reports', { userId: supportId });
  assert.equal(response.status, 200);
  response = await request('/admin/users?role=unknown', { userId: staffId });
  assert.equal(response.status, 400);
  response = await request(`/admin/applications/${applicationId}/decision`, {
    method: 'POST',
    userId: staffId,
    body: { status: 'approved' },
  });
  assert.equal(response.status, 200);

  response = await request('/quotes', {
    method: 'POST',
    body: {
      shop_id: '00000000-0000-4000-8000-000000000040',
      upload_id: uploadId,
      print_type: 'colour',
      paper_size: 'A4',
      page_count: 24,
      copies: 1,
      binding: 'none',
      fulfillment_mode: 'pickup',
      destination: null,
    },
  });
  assert.equal(response.status, 201);

  response = await request('/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': 'order-1' },
    body: { quote_id: quoteId, upload_id: uploadId },
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).order.payment_status, 'unpaid');
  response = await request('/orders');
  assert.equal(response.status, 200);

  response = await request('/orders/00000000-0000-4000-8000-000000000037/reports', {
    method: 'POST',
    body: { category: 'printing', message: 'Print quality is unclear.' },
  });
  assert.equal(response.status, 201);
});
