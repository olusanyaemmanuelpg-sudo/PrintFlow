const { createPaymentsRoutes } = require('./internal/payments.routes');
const paymentsService = require('./internal/payments.service');
const novacClient = require('./internal/novac.client');

/**
 * Public entrypoint for the payments module.
 */
module.exports = {
  createRoutes: createPaymentsRoutes,
  applyVerifiedTransaction: paymentsService.applyVerifiedTransaction,
  createCheckout: paymentsService.createCheckout,
  handleWebhook: paymentsService.handleWebhook,
  verifyLatestPayment: paymentsService.verifyLatestPayment,
  createNovacCheckout: novacClient.createCheckout,
  verifyNovacTransaction: novacClient.verifyTransaction,
  koboToMajorUnits: novacClient.koboToMajorUnits,
  majorUnitsToKobo: novacClient.majorUnitsToKobo,
};
