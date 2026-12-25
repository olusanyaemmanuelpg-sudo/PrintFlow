const ordersService = require('./orders.service');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function listOrders(req, res, next) {
  const limit = Number(req.query.limit || 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({
      error: { code: 'INVALID_LIMIT', message: 'Limit must be between 1 and 100.' },
    });
  }

  let cursor = null;
  if (req.query.cursor) {
    try {
      if (!/^[A-Za-z0-9_-]+$/.test(req.query.cursor)) throw new Error();
      const decoded = JSON.parse(
        Buffer.from(req.query.cursor, 'base64url').toString('utf8'),
      );
      if (
        !UUID_PATTERN.test(decoded.id || '') ||
        typeof decoded.created_at !== 'string' ||
        Number.isNaN(Date.parse(decoded.created_at))
      ) {
        throw new Error();
      }
      cursor = { id: decoded.id, createdAt: decoded.created_at };
    } catch {
      return res.status(400).json({
        error: { code: 'INVALID_CURSOR', message: 'The order cursor is invalid.' },
      });
    }
  }

  try {
    const orders = await ordersService.listOrdersForUser(req.authUser.id, {
      limit: limit + 1,
      cursor,
    });
    const hasMore = orders.length > limit;
    if (hasMore) orders.pop();
    const last = orders.at(-1);
    const nextCursor =
      hasMore && last
        ? Buffer.from(
            JSON.stringify({ id: last.id, created_at: last.created_at }),
          ).toString('base64url')
        : null;
    return res.json({ orders, next_cursor: nextCursor });
  } catch (error) {
    return next(error);
  }
}

async function createOrder(req, res, next) {
  const idempotencyKey = req.get('idempotency-key');
  const quoteId = req.body?.quote_id;
  const uploadId = req.body?.upload_id;
  if (
    !idempotencyKey ||
    idempotencyKey.length > 200 ||
    !UUID_PATTERN.test(quoteId || '') ||
    !UUID_PATTERN.test(uploadId || '')
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_ORDER_REQUEST',
        message: 'Provide valid quote and upload IDs with an Idempotency-Key header.',
      },
    });
  }

  try {
    const result = await ordersService.createOrder({
      userId: req.authUser.id,
      quoteId,
      uploadId,
      idempotencyKey,
    });
    if (result.kind === 'created') {
      return res.status(201).json({ order: result.order });
    }
    if (result.kind === 'replayed') {
      return res.json({ order: result.order });
    }
    const messages = {
      idempotency_conflict: 'This idempotency key was already used for a different request.',
      quote_unavailable: 'This quote is unavailable or has expired.',
      quote_stale: 'Shop prices changed. Request a new quote.',
      quote_used: 'This quote has already been used.',
      upload_mismatch: 'The quote was created for a different uploaded file.',
      upload_unavailable: 'The uploaded file is expired or has not passed the malware scan.',
      shop_unavailable: 'This shop is no longer available.',
    };
    return res.status(409).json({
      error: {
        code: result.kind.toUpperCase(),
        message: messages[result.kind] || 'The order could not be created.',
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function getOrder(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const order = await ordersService.getOrderForUser(
      req.params.orderId,
      req.authUser.id,
    );
    if (!order) {
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found.' },
      });
    }
    return res.json({ order });
  } catch (error) {
    return next(error);
  }
}

async function getOrderTracking(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await ordersService.getTrackingForOrder(
      req.params.orderId,
      req.authUser.id,
    );
    if (!result) {
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found.' },
      });
    }
    return res.json({ tracking: result.tracking });
  } catch (error) {
    return next(error);
  }
}

async function createSupportReport(req, res, next) {
  const category = req.body?.category;
  const message =
    typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (
    !['order', 'payment', 'printing', 'delivery', 'other'].includes(category) ||
    message.length < 5 ||
    message.length > 2000
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_SUPPORT_REPORT',
        message: 'Choose a category and provide a message between 5 and 2000 characters.',
      },
    });
  }
  try {
    const report = await ordersService.createSupportReport({
      orderId: req.params.orderId,
      userId: req.authUser.id,
      category,
      message,
    });
    if (!report) {
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found.' },
      });
    }
    return res.status(201).json({ report });
  } catch (error) {
    return next(error);
  }
}

async function listSupportReports(req, res, next) {
  try {
    const reports = await ordersService.listSupportReports(
      req.params.orderId,
      req.authUser.id,
    );
    return res.json({ reports });
  } catch (error) {
    return next(error);
  }
}

async function listOrderEvents(req, res, next) {
  try {
    const events = await ordersService.listOrderEvents(
      req.params.orderId,
      req.authUser.id,
    );
    return res.json({ events });
  } catch (error) {
    return next(error);
  }
}

async function listNotifications(req, res, next) {
  try {
    const { notifications, unreadCount } = await ordersService.listNotifications(
      req.authUser.id,
    );
    return res.json({
      notifications,
      unread_count: unreadCount,
    });
  } catch (error) {
    return next(error);
  }
}

async function markNotificationRead(req, res, next) {
  if (!UUID_PATTERN.test(req.params.notificationId || '')) {
    return res.status(400).json({
      error: { code: 'INVALID_NOTIFICATION_ID', message: 'Notification ID is invalid.' },
    });
  }
  try {
    const notification = await ordersService.markNotificationRead(
      req.params.notificationId,
      req.authUser.id,
    );
    if (!notification) {
      return res.status(404).json({
        error: { code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found.' },
      });
    }
    return res.json({ notification });
  } catch (error) {
    return next(error);
  }
}

async function markAllNotificationsRead(req, res, next) {
  try {
    await ordersService.markAllNotificationsRead(req.authUser.id);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  createOrder,
  createSupportReport,
  getOrder,
  getOrderTracking,
  listOrderEvents,
  listOrders,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  listSupportReports,
};
