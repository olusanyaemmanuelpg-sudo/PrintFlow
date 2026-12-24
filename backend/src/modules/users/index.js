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
  listUsersForStaff: usersService.listUsersForStaff,
  createOrFindPending: usersService.createOrFindPending,
  findCredentialsByEmail: usersService.findCredentialsByEmail,
  findByPhoneForUpdate: usersService.findByPhoneForUpdate,
  findPasswordResetCandidateByEmail:
    usersService.findPasswordResetCandidateByEmail,
  getPhoneVerificationStatus: usersService.getPhoneVerificationStatus,
  markPhoneVerified: usersService.markPhoneVerified,
  updatePassword: usersService.updatePassword,
  validatePendingPhoneVerification:
    usersValidation.validatePendingPhoneVerification,
  validateProfileUpdate: usersValidation.validateProfileUpdate,
};
