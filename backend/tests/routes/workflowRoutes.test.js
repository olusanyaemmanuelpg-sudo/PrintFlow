process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const applicationModel = require('../../src/models/applicationModel');
const applicationService = require('../../src/services/applicationService');
const orderService = require('../../src/services/orderService');
const quoteService = require('../../src/services/quoteService');
const userModel = require('../../src/models/userModel');
const adminModel = require('../../src/models/adminModel');
const staffModel = require('../../src/models/staffModel');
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
  context.mock.method(userModel, 'findAuthenticatedUser', async (_sid, id) => ({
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
  context.mock.method(userModel, 'listUsersForStaff', async (filters) => ({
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
  context.mock.method(staffModel, 'findMembership', async (id) => {
    const roles = {
      [staffId]: 'administrator',
      [reviewerId]: 'reviewer',
      [supportId]: 'support',
    };
    return roles[id] ? { staff_role: roles[id] } : null;
  });
  context.mock.method(adminModel, 'listOrdersForStaff', async () => ({
    orders: [],
    total: 0,
  }));
  context.mock.method(adminModel, 'findOrderHistoryForStaff', async () => ({
    id: '00000000-0000-4000-8000-000000000043',
    events: [],
  }));
  context.mock.method(adminModel, 'getAnalytics', async () => ({
    summary: { order_count: 0 },
    daily: [],
    shops: [],
  }));
  context.mock.method(adminModel, 'listSupportReports', async () => ({
    reports: [],
    total: 0,
  }));
  context.mock.method(adminModel, 'updateSupportReport', async () => ({
    id: '00000000-0000-4000-8000-000000000044',
    status: 'resolved',
  }));
  context.mock.method(applicationModel, 'listForUser', async () => []);
  context.mock.method(applicationModel, 'listForStaff', async () => []);
  context.mock.method(applicationService, 'submitApplication', async () => ({
    kind: 'created',
    application: { id: applicationId, status: 'pending' },
  }));
  context.mock.method(applicationService, 'decideApplication', async () => ({
    kind: 'decided',
    application: { id: applicationId, status: 'approved' },
  }));
  context.mock.method(quoteService, 'createQuote', async () => ({
    kind: 'created',
    quote: { id: quoteId, total_kobo: '10000', currency: 'NGN' },
  }));
  context.mock.method(orderService, 'createOrder', async () => ({
    kind: 'created',
    order: { id: '00000000-0000-4000-8000-000000000037', payment_status: 'unpaid' },
  }));
  context.mock.method(orderService, 'listOrdersForUser', async () => []);
  context.mock.method(orderService, 'createSupportReport', async () => ({
    id: '00000000-0000-4000-8000-000000000038',
    status: 'open',
  }));
  context.mock.method(orderService, 'listSupportReports', async () => []);
  context.mock.method(orderService, 'listOrderEvents', async () => []);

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
