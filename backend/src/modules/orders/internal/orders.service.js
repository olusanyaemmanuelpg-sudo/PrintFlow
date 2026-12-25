const crypto = require('node:crypto');
const { pool } = require('../../../database/pool');
const { createDeliveryTicketToken } = require('../../../shared/deliveryTicket');
const {
  decryptDeliveryCode,
  encryptDeliveryCode,
} = require('../../../shared/deliveryCodeEncryption');
const quotesModule = require('../../quotes');
const shopsModule = require('../../shops');
const uploadsModule = require('../../uploads');
const usersModule = require('../../users');
const ordersRepository = require('./orders.repository');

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
    const order = await ordersRepository.findOrderForUser(
      client,
      orderId,
      userId,
    );
    if (!order) {
      await client.query('COMMIT');
      return null;
    }

    const job = await ordersRepository.findDeliveryJobForOrder(client, order.id);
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
          await ordersRepository.updateDeliveryCode(client, job.id, {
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
  return ordersRepository.findTrackingForOrder(orderId, userId);
}

async function createOrder({ userId, quoteId, uploadId, idempotencyKey }) {
  const requestHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ quote_id: quoteId, upload_id: uploadId }))
    .digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let existing = await ordersRepository.findIdempotencyRecord(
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

    const inserted = await ordersRepository.insertIdempotencyRecord(
      client,
      userId,
      idempotencyKey,
      requestHash,
    );
    if (!inserted) {
      existing = await ordersRepository.findIdempotencyRecord(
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

    const quote = await quotesModule.findQuoteForOrder(client, quoteId, userId);
    if (!quote || !quote.is_valid) {
      await client.query('ROLLBACK');
      return { kind: 'quote_unavailable' };
    }
    if (quote.specs.upload_id !== uploadId) {
      await client.query('ROLLBACK');
      return { kind: 'upload_mismatch' };
    }
    const upload = await uploadsModule.findCleanUploadForOrder(
      client,
      uploadId,
      userId,
    );
    if (!upload) {
      await client.query('ROLLBACK');
      return { kind: 'upload_unavailable' };
    }

    const currentPrice = await shopsModule.verifyShopOpenForOrder(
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

    const usedQuote = await ordersRepository.findOrderByQuote(client, quoteId);
    if (usedQuote) {
      await client.query('ROLLBACK');
      return { kind: 'quote_used' };
    }

    const order = await ordersRepository.insertOrder(client, {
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
    await ordersRepository.linkIdempotencyRecord(
      client,
      userId,
      idempotencyKey,
      order.id,
    );
    await ordersRepository.insertInitialStatusEvent(client, order.id, userId);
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

async function findOrderForPayment(client, orderId, userId) {
  const order = await ordersRepository.findOrderRowForPayment(
    client,
    orderId,
    userId,
  );
  if (!order) return null;
  const contact = await usersModule.getContactById(order.user_id, {
    tx: client,
  });
  return {
    ...order,
    full_name: contact?.full_name || '',
    email: contact?.email || '',
    phone: contact?.phone || null,
  };
}

function markOrderPaymentPending(client, orderId) {
  return ordersRepository.markOrderPaymentPending(client, orderId);
}

async function markOrderPaidAndRecordEvent(client, { orderId, previousStatus }) {
  const orderUpdated = await ordersRepository.markOrderPaid(client, orderId);
  if (orderUpdated) {
    await ordersRepository.insertPaidOrderEvent(
      client,
      orderId,
      previousStatus,
    );
  }
  return orderUpdated;
}

function markOrderPaymentFailedIfNoActive(client, orderId) {
  return ordersRepository.markOrderPaymentFailedIfNoActive(client, orderId);
}

function markOrderPaymentReversed(client, orderId, excludePaymentId) {
  return ordersRepository.markOrderPaymentReversed(
    client,
    orderId,
    excludePaymentId,
  );
}

function markOrderPaymentReviewRequired(client, orderId) {
  return ordersRepository.markOrderPaymentReviewRequired(client, orderId);
}

async function listOrdersForUser(userId, options) {
  return ordersRepository.listOrdersForUser(userId, options);
}

async function createSupportReport(input) {
  return ordersRepository.createSupportReport(input);
}

async function listSupportReports(orderId, userId) {
  return ordersRepository.listSupportReports(orderId, userId);
}

async function listOrderEvents(orderId, userId) {
  return ordersRepository.listOrderEvents(orderId, userId);
}

async function listNotifications(userId) {
  return ordersRepository.listNotifications(userId);
}

async function markNotificationRead(notificationId, userId) {
  return ordersRepository.markNotificationRead(notificationId, userId);
}

async function markAllNotificationsRead(userId) {
  return ordersRepository.markAllNotificationsRead(userId);
}

module.exports = {
  createOrder,
  createSupportReport,
  findOrderForPayment,
  getOrderForUser,
  getTrackingForOrder,
  listOrderEvents,
  listOrdersForUser,
  listNotifications,
  listSupportReports,
  markAllNotificationsRead,
  markNotificationRead,
  markOrderPaidAndRecordEvent,
  markOrderPaymentFailedIfNoActive,
  markOrderPaymentPending,
  markOrderPaymentReversed,
  markOrderPaymentReviewRequired,
};
