const adminRepository = require('./admin.repository');

function listOrdersForStaff(filters) {
  return adminRepository.listOrdersForStaff(filters);
}

function findOrderHistoryForStaff(orderId, actorUserId) {
  return adminRepository.findOrderHistoryForStaff(orderId, actorUserId);
}

function getAnalytics() {
  return adminRepository.getAnalytics();
}

function listSupportReports(filters) {
  return adminRepository.listSupportReports(filters);
}

function updateSupportReport(payload) {
  return adminRepository.updateSupportReport(payload);
}

module.exports = {
  findOrderHistoryForStaff,
  getAnalytics,
  listOrdersForStaff,
  listSupportReports,
  updateSupportReport,
};
