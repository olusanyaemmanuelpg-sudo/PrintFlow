const { createAuthRoutes } = require('./internal/auth.routes');
const authService = require('./internal/auth.service');
const authValidation = require('./internal/auth.validation');
const staffMfaService = require('./internal/staffMfa.service');

/**
 * Public entrypoint for the auth module. Sibling modules and staff tooling
 * must import from this file rather than reaching into ./internal/*.
 */
module.exports = {
  createRoutes: createAuthRoutes,
  register: authService.register,
  verifyPhone: authService.verifyPhone,
  resendPhoneVerification: authService.resendPhoneVerification,
  login: authService.login,
  refreshSession: authService.refreshSession,
  logoutSession: authService.logoutSession,
  forgotPassword: authService.forgotPassword,
  resetPassword: authService.resetPassword,
  getDemoAccounts: authService.getDemoAccounts,
  loginDemoAccount: authService.loginDemoAccount,
  revokeAllSessionsForUserInTransaction:
    authService.revokeAllSessionsForUserInTransaction,
  enrollMfaFactorInTransaction: staffMfaService.enrollFactorInTransaction,
  verifyMfaCode: staffMfaService.verifyCode,
  createTotpCode: staffMfaService.createTotpCode,
  matchingMfaStep: staffMfaService.matchingStep,
  createMfaSecret: staffMfaService.createSecret,
  encryptMfaSecret: staffMfaService.encryptSecret,
  decryptMfaSecret: staffMfaService.decryptSecret,
  createMfaProvisioningUri: staffMfaService.createProvisioningUri,
  validateForgotPassword: authValidation.validateForgotPassword,
  validateLogin: authValidation.validateLogin,
  validatePasswordReset: authValidation.validatePasswordReset,
  validatePhoneResend: authValidation.validatePhoneResend,
  validatePhoneVerification: authValidation.validatePhoneVerification,
  validateRegistration: authValidation.validateRegistration,
};
