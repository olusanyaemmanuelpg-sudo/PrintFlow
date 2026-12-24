const otpService = require('./internal/otp.service');
const { createMessageCentralService } = require('./internal/messageCentral.client');

/**
 * Public entrypoint for the otp module (SMS OTP challenge lifecycle and error mapping).
 */
module.exports = {
  createPendingChallenge: otpService.createPendingChallenge,
  deliverOtpChallenge: otpService.deliverOtpChallenge,
  validateOtpChallenge: otpService.validateOtpChallenge,
  invalidOtpResponse: otpService.invalidOtpResponse,
  providerErrorResponse: otpService.providerErrorResponse,
  createMessageCentralService,
};
