const { createUsersRoutes } = require('./internal/users.routes');
const usersService = require('./internal/users.service');
const usersValidation = require('./internal/users.validation');

/**
 * Public entrypoint for the users module. Sibling modules and middleware
 * must import from this file rather than reaching into ./internal/*.
 */
module.exports = {
  createRoutes: createUsersRoutes,
  toUserProfile: usersService.toUserProfile,
  updateProfile: usersService.updateProfile,
  verifyPendingPhone: usersService.verifyPendingPhone,
  findAuthenticatedUser: usersService.findAuthenticatedUser,
  findByEmailForUpdate: usersService.findByEmailForUpdate,
  listUsersForStaff: usersService.listUsersForStaff,
  lockUserForUpdate: usersService.lockUserForUpdate,
  createOrFindPending: usersService.createOrFindPending,
  findCredentialsByEmail: usersService.findCredentialsByEmail,
  findByPhoneForUpdate: usersService.findByPhoneForUpdate,
  findPasswordResetCandidateByEmail:
    usersService.findPasswordResetCandidateByEmail,
  getContactById: usersService.getContactById,
  getPhoneVerificationStatus: usersService.getPhoneVerificationStatus,
  grantRole: usersService.grantRole,
  hasRole: usersService.hasRole,
  markPhoneVerified: usersService.markPhoneVerified,
  updatePassword: usersService.updatePassword,
  validatePendingPhoneVerification:
    usersValidation.validatePendingPhoneVerification,
  validateProfileUpdate: usersValidation.validateProfileUpdate,
};
