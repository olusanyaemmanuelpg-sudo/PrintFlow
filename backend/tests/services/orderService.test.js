const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { pool } = require('../../src/database/pool');
const orderModel = require('../../src/models/orderModel');
const orderService = require('../../src/services/orderService');

test('creates an unpaid order from a current quote in one transaction', async (context) => {
  const clientCalls = [];
  context.mock.method(pool, 'connect', async () => ({
    async query(query) {
      clientCalls.push(query);
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(orderModel, 'findIdempotencyRecord', async () => null);
  context.mock.method(orderModel, 'insertIdempotencyRecord', async () => true);
  context.mock.method(orderModel, 'findQuoteForUpdate', async () => ({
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
  context.mock.method(orderModel, 'findCleanUploadForOrder', async () => ({ id: 'upload' }));
  context.mock.method(orderModel, 'findCurrentPriceVersion', async () => ({
    approval_status: 'approved',
    availability_status: 'online',
    version: 3,
  }));
  context.mock.method(orderModel, 'findOrderByQuote', async () => null);
  context.mock.method(orderModel, 'insertOrder', async ({ orderNumber }) => ({
    id: '00000000-0000-4000-8000-000000000024',
    order_number: orderNumber,
    status: 'placed',
    payment_status: 'unpaid',
  }));
  context.mock.method(orderModel, 'linkIdempotencyRecord', async () => {});
  context.mock.method(orderModel, 'insertInitialStatusEvent', async () => {});

  const result = await orderService.createOrder({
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
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(orderModel, 'findIdempotencyRecord', async () => ({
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
  }));

  const result = await orderService.createOrder({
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
