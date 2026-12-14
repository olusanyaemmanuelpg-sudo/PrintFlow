process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createDeliveryTicketToken,
  verifyDeliveryTicketToken,
} = require('../../src/services/deliveryTicket');

const orderId = '00000000-0000-4000-8000-000000000051';
const jobId = '00000000-0000-4000-8000-000000000052';

test('creates a short-lived stable ticket token with no customer details', () => {
  const first = createDeliveryTicketToken(
    orderId,
    jobId,
    Date.UTC(2026, 11, 14, 8, 1),
  );
  const second = createDeliveryTicketToken(
    orderId,
    jobId,
    Date.UTC(2026, 11, 14, 8, 14),
  );

  assert.equal(first.token, second.token);
  assert.deepEqual(
    verifyDeliveryTicketToken(
      first.token,
      jobId,
      Date.UTC(2026, 11, 14, 8, 14),
    ),
    {
      orderId,
      expiresAt: Math.floor(Date.parse(first.expiresAt) / 1000),
    },
  );
  assert.equal(first.token.includes('student'), false);
});

test('rejects altered, expired, and wrong-job ticket tokens', () => {
  const issuedAt = Date.UTC(2026, 11, 14, 8, 1);
  const ticket = createDeliveryTicketToken(orderId, jobId, issuedAt);
  const expiry = Date.parse(ticket.expiresAt);
  const [payload, signature] = ticket.token.split('.');

  assert.equal(
    verifyDeliveryTicketToken(`${payload}.${signature.slice(0, -1)}x`, jobId, issuedAt),
    null,
  );
  assert.equal(
    verifyDeliveryTicketToken(ticket.token, '00000000-0000-4000-8000-000000000053', issuedAt),
    null,
  );
  assert.equal(verifyDeliveryTicketToken(ticket.token, jobId, expiry), null);
});
