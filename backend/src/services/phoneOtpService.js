const { pool } = require('../database/pool');
const otpChallengeModel = require('../models/otpChallengeModel');
const { messageCentralService } = require('./messageCentralService');

async function createPendingChallenge(client, params) {
  return otpChallengeModel.createPending(client, params);
}

async function deliverOtpChallenge(challenge, phone) {
  try {
    const providerChallenge = await messageCentralService.sendOtp(phone);
    await otpChallengeModel.storeProviderVerification(
      pool,
      challenge.id,
      providerChallenge.verificationId,
      providerChallenge.timeoutSeconds,
    );
  } catch (error) {
    await otpChallengeModel.consume(pool, challenge.id);
    throw error;
  }
}

async function validateOtpChallenge(
  client,
  { userId, purpose, phone, code },
) {
  const challenge = await otpChallengeModel.findActiveForUpdate(client, {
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
      await otpChallengeModel.incrementAttempts(client, challenge.id);
      return { valid: false, code: 'INVALID_OTP' };
    }
    if (error.code === 'OTP_EXPIRED') {
      await otpChallengeModel.consume(client, challenge.id);
      return { valid: false, code: 'OTP_EXPIRED' };
    }
    throw error;
  }

  await otpChallengeModel.consume(client, challenge.id);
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
    return res.status(503).json({
      error: {
        code: 'OTP_SERVICE_NOT_CONFIGURED',
        message: 'Phone verification is temporarily unavailable.',
      },
    });
  }
  if (typeof error.code === 'string' && error.code.startsWith('MESSAGE_CENTRAL_')) {
    console.error('Message Central request failed:', error.code);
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
