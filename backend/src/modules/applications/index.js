const { createApplicationsRoutes } = require('./internal/applications.routes');
const applicationsService = require('./internal/applications.service');

/**
 * Public entrypoint for the applications module.
 */
module.exports = {
  createRoutes: createApplicationsRoutes,
  APPLICATION_POLICY_VERSION: applicationsService.APPLICATION_POLICY_VERSION,
  decideApplication: applicationsService.decideApplication,
  listForStaff: applicationsService.listForStaff,
  listForUser: applicationsService.listForUser,
  submitApplication: applicationsService.submitApplication,
};
