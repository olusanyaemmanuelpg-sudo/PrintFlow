const { pool } = require('../../../database/pool');
const { logger } = require('../../../shared/logger');
const otpRepository = require('./otp.repository');
const { messageCentralService } = require('./messageCentral.client');

async function createPendingChallenge(client, params) {
  return otpRepository.createPending(client, params);
}

async function deliverOtpChallenge(challenge, phone) {
  try {
    const providerChallenge = await messageCentralService.sendOtp(phone);
    await otpRepository.storeProviderVerification(
      pool,
      challenge.id,
      providerChallenge.verificationId,
      providerChallenge.timeoutSeconds,
    );
  } catch (error) {
    await otpRepository.consume(pool, challenge.id);
    throw error;
  }
}

async function validateOtpChallenge(
  client,
  { userId, purpose, phone, code },
) {
  const challenge = await otpRepository.findActiveForUpdate(client, {
    userId,
    purpose,
    phone,
  });
  if (!challenge) return { valid: false, code: 'INVALID_OTP' };

  try {
    await messageCentralService.validateOtp(
      challenge.provider_verification_id,
      code,
    );
  } catch (error) {
    if (error.code === 'INVALID_OTP') {
      await otpRepository.incrementAttempts(client, challenge.id);
      return { valid: false, code: 'INVALID_OTP' };
    }
    if (error.code === 'OTP_EXPIRED') {
      await otpRepository.consume(client, challenge.id);
      return { valid: false, code: 'OTP_EXPIRED' };
    }
    throw error;
  }

  await otpRepository.consume(client, challenge.id);
  return { valid: true };
}

function providerErrorResponse(res, error) {
  if (error.code === 'OTP_RATE_LIMITED') {
    return res.status(429).json({
      error: {
        code: error.code,
        message: 'Please wait before requesting another verification code.',
        retryAfterSeconds: error.retryAfterSeconds,
      },
    });
  }
  if (error.code === 'INVALID_PHONE_NUMBER') {
    return res.status(400).json({
      error: { code: error.code, message: 'Enter a valid Nigerian phone number.' },
    });
  }
  if (error.code === 'MESSAGE_CENTRAL_NOT_CONFIGURED') {
    logger.error({
      module: 'otp',
      event: 'otp_provider_not_configured',
      error_code: error.code,
      error,
    });
    return res.status(503).json({
      error: {
        code: 'OTP_SERVICE_NOT_CONFIGURED',
        message: 'Phone verification is temporarily unavailable.',
      },
    });
  }
  if (typeof error.code === 'string' && error.code.startsWith('MESSAGE_CENTRAL_')) {
    logger.error({
      module: 'otp',
      event: 'otp_provider_failed',
      error_code: error.code,
      error,
    });
    return res.status(502).json({
      error: {
        code: 'OTP_PROVIDER_UNAVAILABLE',
        message: 'Phone verification is temporarily unavailable. Try again later.',
      },
    });
  }
  return null;
}

function invalidOtpResponse(res, code = 'INVALID_OTP') {
  return res.status(400).json({
    error: {
      code,
      message: 'The verification code is invalid or has expired.',
    },
  });
}

module.exports = {
  createPendingChallenge,
  deliverOtpChallenge,
  invalidOtpResponse,
  providerErrorResponse,
  validateOtpChallenge,
};
