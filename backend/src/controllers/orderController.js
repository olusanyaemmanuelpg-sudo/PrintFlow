const orderService = require('../services/orderService');

async function getOrder(req, res, next) {
  try {
    const order = await orderService.getOrderForUser(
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

module.exports = { getOrder };
