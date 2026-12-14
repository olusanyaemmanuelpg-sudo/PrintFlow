const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const orderModel = require('../models/orderModel');
const { createDeliveryTicketToken } = require('./deliveryTicket');
const {
  decryptDeliveryCode,
  encryptDeliveryCode,
} = require('./deliveryCodeEncryption');

const ACTIVE_DELIVERY_STATUSES = new Set([
  'claimed',
  'picked_up',
  'delivering',
]);

function orderFromIdempotencyRecord(record) {
  return {
    id: record.id,
    order_number: record.order_number,
    status: record.status,
    payment_status: record.payment_status,
    total_kobo: record.total_kobo,
    currency: record.currency,
    fulfillment_mode: record.fulfillment_mode,
    created_at: record.created_at,
  };
}

async function getOrderForUser(orderId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const order = await orderModel.findOrderForUser(
      client,
      orderId,
      userId,
    );
    if (!order) {
      await client.query('COMMIT');
      return null;
    }

    const job = await orderModel.findDeliveryJobForOrder(client, order.id);
    let deliveryCode = null;
    let deliveryTicket = null;
    const activePaidDelivery =
      job &&
      ACTIVE_DELIVERY_STATUSES.has(job.status) &&
      order.payment_status === 'paid' &&
      order.fulfillment_mode === 'delivery';
    if (activePaidDelivery) {
      if (job.failed_attempt_count < 5) {
        const codeExpired =
          !job.delivery_code_expires_at ||
          new Date(job.delivery_code_expires_at) <= new Date();
        if (
          !job.delivery_code_hash ||
          !job.delivery_code_ciphertext ||
          codeExpired
        ) {
          deliveryCode = String(crypto.randomInt(100000, 1000000));
          const codeHash = crypto
            .createHash('sha256')
            .update(deliveryCode)
            .digest('hex');
          await orderModel.updateDeliveryCode(client, job.id, {
            codeHash,
            codeCiphertext: encryptDeliveryCode(deliveryCode),
          });
        } else {
          deliveryCode = decryptDeliveryCode(job.delivery_code_ciphertext);
        }
      }
        if (deliveryCode) {
          const ticket = createDeliveryTicketToken(order.id, job.id);
          deliveryTicket = {
            token: ticket.token,
            expires_at: ticket.expiresAt,
            validated: Boolean(job.ticket_validated_at),
          };
        }
    }

    await client.query('COMMIT');
    return {
      ...order,
      delivery_status: job?.status || null,
      delivery_code: deliveryCode,
      delivery_ticket: deliveryTicket,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function getTrackingForOrder(orderId, userId) {
  return orderModel.findTrackingForOrder(orderId, userId);
}

async function createOrder({ userId, quoteId, uploadId, idempotencyKey }) {
  const requestHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ quote_id: quoteId, upload_id: uploadId }))
    .digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let existing = await orderModel.findIdempotencyRecord(
      client,
      userId,
      idempotencyKey,
    );
    if (existing) {
      await client.query('COMMIT');
      if (existing.request_hash !== requestHash) {
        return { kind: 'idempotency_conflict' };
      }
      return existing.order_id
        ? { kind: 'replayed', order: orderFromIdempotencyRecord(existing) }
        : { kind: 'idempotency_conflict' };
    }

    const inserted = await orderModel.insertIdempotencyRecord(
      client,
      userId,
      idempotencyKey,
      requestHash,
    );
    if (!inserted) {
      existing = await orderModel.findIdempotencyRecord(
        client,
        userId,
        idempotencyKey,
      );
      await client.query('COMMIT');
      if (!existing || existing.request_hash !== requestHash || !existing.order_id) {
        return { kind: 'idempotency_conflict' };
      }
      return { kind: 'replayed', order: orderFromIdempotencyRecord(existing) };
    }

    const quote = await orderModel.findQuoteForUpdate(
      client,
      quoteId,
      userId,
    );
    if (!quote || !quote.is_valid) {
      await client.query('ROLLBACK');
      return { kind: 'quote_unavailable' };
    }
    if (quote.specs.upload_id !== uploadId) {
      await client.query('ROLLBACK');
      return { kind: 'upload_mismatch' };
    }
    const upload = await orderModel.findCleanUploadForOrder(
      client,
      uploadId,
      userId,
    );
    if (!upload) {
      await client.query('ROLLBACK');
      return { kind: 'upload_unavailable' };
    }

    await client.query('SELECT id FROM shops WHERE id = $1 FOR SHARE', [
      quote.shop_id,
    ]);
    const currentPrice = await orderModel.findCurrentPriceVersion(
      client,
      quote.shop_id,
    );
    if (
      !currentPrice ||
      currentPrice.approval_status !== 'approved' ||
      currentPrice.availability_status !== 'online'
    ) {
      await client.query('ROLLBACK');
      return { kind: 'shop_unavailable' };
    }
    if (Number(currentPrice.version) !== Number(quote.shop_price_version)) {
      await client.query('ROLLBACK');
      return { kind: 'quote_stale' };
    }

    const usedQuote = await orderModel.findOrderByQuote(client, quoteId);
    if (usedQuote) {
      await client.query('ROLLBACK');
      return { kind: 'quote_used' };
    }

    const order = await orderModel.insertOrder(client, {
      orderNumber: `PF-${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`,
      userId,
      shopId: quote.shop_id,
      uploadId,
      quoteId,
      specs: quote.specs,
      subtotalKobo: quote.subtotal_kobo,
      deliveryFeeKobo: quote.delivery_fee_kobo,
      totalKobo: quote.total_kobo,
      currency: quote.currency,
      fulfillmentMode: quote.specs.fulfillment_mode,
      destination: quote.specs.destination
        ? { hostel: quote.specs.destination }
        : null,
    });
    await orderModel.linkIdempotencyRecord(
      client,
      userId,
      idempotencyKey,
      order.id,
    );
    await orderModel.insertInitialStatusEvent(client, order.id, userId);
    await client.query('COMMIT');
    return { kind: 'created', order };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505' && error.constraint === 'orders_quote_unique_idx') {
      return { kind: 'quote_used' };
    }
    throw error;
  } finally {
    client.release();
  }
}

async function listOrdersForUser(userId, options) {
  return orderModel.listOrdersForUser(userId, options);
}

async function createSupportReport(input) {
  return orderModel.createSupportReport(input);
}

async function listSupportReports(orderId, userId) {
  return orderModel.listSupportReports(orderId, userId);
}

async function listOrderEvents(orderId, userId) {
  return orderModel.listOrderEvents(orderId, userId);
}

module.exports = {
  createOrder,
  createSupportReport,
  getOrderForUser,
  getTrackingForOrder,
  listOrdersForUser,
  listOrderEvents,
  listSupportReports,
};
