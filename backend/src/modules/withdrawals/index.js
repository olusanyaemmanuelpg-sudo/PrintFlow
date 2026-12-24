const { createWithdrawalsRoutes } = require('./internal/withdrawals.routes');
const withdrawalsService = require('./internal/withdrawals.service');

/**
 * Public entrypoint for the withdrawals module.
 */
module.exports = {
  createRoutes: createWithdrawalsRoutes,
  decideWithdrawal: withdrawalsService.decideWithdrawal,
  listWithdrawals: withdrawalsService.listWithdrawals,
  listWithdrawalsForStaff: withdrawalsService.listWithdrawalsForStaff,
  requestWithdrawal: withdrawalsService.requestWithdrawal,
};
