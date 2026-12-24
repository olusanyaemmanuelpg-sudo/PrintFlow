const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { pool } = require('../../src/database/pool');
const quotesModule = require('../../src/modules/quotes');
const shopsModule = require('../../src/modules/shops');
const uploadsModule = require('../../src/modules/uploads');
const ordersModule = require('../../src/modules/orders');

test('creates an unpaid order from a current quote in one transaction', async (context) => {
  const clientCalls = [];
  context.mock.method(pool, 'connect', async () => ({
    async query(query, params) {
      clientCalls.push(query);
      if (query.includes('FROM order_idempotency_keys i')) {
        return { rows: [] };
      }
      if (query.includes('INSERT INTO order_idempotency_keys')) {
        return { rowCount: 1, rows: [{ user_id: params[0] }] };
      }
      if (query.includes('FROM orders') && query.includes('WHERE quote_id = $1')) {
        return { rows: [] };
      }
      if (query.includes('INSERT INTO orders')) {
        return {
          rows: [{
            id: '00000000-0000-4000-8000-000000000024',
            order_number: params[0],
            status: 'placed',
            payment_status: 'unpaid',
          }],
        };
      }
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(quotesModule, 'findQuoteForOrder', async () => ({
    id: '00000000-0000-4000-8000-000000000021',
    shop_id: '00000000-0000-4000-8000-000000000022',
    shop_price_version: 3,
    specs: {
      upload_id: '00000000-0000-4000-8000-000000000023',
      fulfillment_mode: 'pickup',
      destination: null,
    },
    subtotal_kobo: '10000',
    delivery_fee_kobo: '0',
    total_kobo: '10000',
    currency: 'NGN',
    is_valid: true,
  }));
  context.mock.method(uploadsModule, 'findCleanUploadForOrder', async () => ({
    id: 'upload',
  }));
  context.mock.method(shopsModule, 'verifyShopOpenForOrder', async () => ({
    approval_status: 'approved',
    availability_status: 'online',
    version: 3,
  }));

  const result = await ordersModule.createOrder({
    userId: '00000000-0000-4000-8000-000000000020',
    quoteId: '00000000-0000-4000-8000-000000000021',
    uploadId: '00000000-0000-4000-8000-000000000023',
    idempotencyKey: 'order-create-1',
  });

  assert.equal(result.kind, 'created');
  assert.equal(result.order.status, 'placed');
  assert.equal(result.order.payment_status, 'unpaid');
  assert.equal(clientCalls[0], 'BEGIN');
  assert.equal(clientCalls.at(-1), 'COMMIT');
});

test('replays an idempotent order response without returning internal fields', async (context) => {
  const request = {
    quote_id: '00000000-0000-4000-8000-000000000021',
    upload_id: '00000000-0000-4000-8000-000000000023',
  };
  const clientCalls = [];
  context.mock.method(pool, 'connect', async () => ({
    async query(query) {
      clientCalls.push(query);
      if (query.includes('FROM order_idempotency_keys i')) {
        return {
          rows: [{
            request_hash: crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex'),
            order_id: 'order-id',
            id: 'order-id',
            order_number: 'PF-123',
            status: 'placed',
            payment_status: 'unpaid',
            total_kobo: '10000',
            currency: 'NGN',
            fulfillment_mode: 'pickup',
            created_at: '2025-01-01T00:00:00.000Z',
          }],
        };
      }
      return { rows: [] };
    },
    release() {},
  }));

  const result = await ordersModule.createOrder({
    userId: '00000000-0000-4000-8000-000000000020',
    quoteId: '00000000-0000-4000-8000-000000000021',
    uploadId: '00000000-0000-4000-8000-000000000023',
    idempotencyKey: 'order-create-1',
  });

  assert.equal(result.kind, 'replayed');
  assert.deepEqual(result.order, {
    id: 'order-id',
    order_number: 'PF-123',
    status: 'placed',
    payment_status: 'unpaid',
    total_kobo: '10000',
    currency: 'NGN',
    fulfillment_mode: 'pickup',
    created_at: '2025-01-01T00:00:00.000Z',
  });
  assert.equal(clientCalls.at(-1), 'COMMIT');
});
