process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const userModel = require('../../src/models/userModel');
const { encryptDeliveryCode } = require('../../src/services/deliveryCodeEncryption');
const app = require('../../src/app');

const ownerId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const orderId = '00000000-0000-4000-8000-000000000003';

test('returns the active delivery code only to the order owner', async (context) => {
  const ciphertext = encryptDeliveryCode('012345');
  context.mock.method(pool, 'query', async (_query, [, userId]) => ({
    rows: [{ id: userId }],
  }));
  context.mock.method(pool, 'connect', async () => ({
    async query(query, parameters) {
      if (query === 'BEGIN' || query === 'COMMIT' || query === 'ROLLBACK') {
        return { rows: [] };
      }
      if (query.includes('FROM orders')) {
        return {
          rows:
            parameters[1] === ownerId
              ? [{
                  id: orderId,
                  order_number: 'PF-1001',
                  status: 'paid',
                  payment_status: 'paid',
                  total_kobo: '10000',
                  currency: 'NGN',
                  fulfillment_mode: 'delivery',
                }]
              : [],
        };
      }
      if (query.includes('FROM delivery_jobs')) {
        return {
          rows: [{
            id: '00000000-0000-4000-8000-000000000004',
            status: 'claimed',
            delivery_code_hash: 'unused-in-this-test',
            delivery_code_ciphertext: ciphertext,
            delivery_code_expires_at: new Date(Date.now() + 60_000),
            failed_attempt_count: 0,
          }],
        };
      }
      throw new Error(`Unexpected SQL in test: ${query}`);
    },
    release() {},
  }));

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/orders/${orderId}`;

  const ownerToken = jwt.sign({ sid: sessionId }, process.env.JWT_ACCESS_SECRET, {
    subject: ownerId,
    expiresIn: 60,
  });
  const ownerResponse = await fetch(url, {
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(ownerResponse.status, 200);
  const ownerBody = await ownerResponse.json();
  assert.equal(ownerBody.order.delivery_code, '012345');
  assert.equal(ownerBody.order.delivery_status, 'claimed');
  assert.equal(Object.hasOwn(ownerBody.order, 'delivery_code_ciphertext'), false);

  const otherToken = jwt.sign(
    { sid: sessionId },
    process.env.JWT_ACCESS_SECRET,
    { subject: '00000000-0000-4000-8000-000000000005', expiresIn: 60 },
  );
  const otherResponse = await fetch(url, {
    headers: { authorization: `Bearer ${otherToken}` },
  });
  assert.equal(otherResponse.status, 404);
});
