const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const { sendOtp } = require('../services/smsService');
const userModel = require('../models/userModel');
const otpChallengeModel = require('../models/otpChallengeModel');
const { hashOtp, validateProfileUpdate } = require('../auth/validation');

function createOtp() {
  return String(crypto.randomInt(100_000, 1_000_000));
}

function profileResponse(user, roles = []) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    phone: user.phone,
    phoneVerifiedAt: user.phone_verified_at,
    phoneChangePending: Boolean(user.pending_phone),
    roles,
  };
}

function getMe(req, res) {
  res.status(200).json({
    user: profileResponse(req.authUser, req.authUser.roles),
  });
}

async function updateMe(req, res, next) {
  const validation = validateProfileUpdate(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PROFILE', message: validation.error },
    });
  }

  const client = await pool.connect();
  let updatedUser;
  let verificationCode;
  let verificationPhone;

  try {
    await client.query('BEGIN');
    const account = await userModel.findAccountForUpdate(
      client,
      req.authUser.id,
    );
    if (!account) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        error: { code: 'USER_NOT_FOUND', message: 'Account was not found.' },
      });
    }

    updatedUser = account;
    if (validation.value.fullName) {
      updatedUser = await userModel.updateFullName(
        client,
        account.id,
        validation.value.fullName,
      );
    }

    const requestedPhone = validation.value.phone;
    if (
      requestedPhone &&
      (requestedPhone !== account.phone || !account.phone_verified_at)
    ) {
      if (await userModel.phoneIsInUse(client, requestedPhone, account.id)) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: {
            code: 'PHONE_IN_USE',
            message: 'That phone number is already associated with an account.',
          },
        });
      }

      verificationPhone = requestedPhone;
      verificationCode = createOtp();
      updatedUser = await userModel.setPendingPhone(
        client,
        account.id,
        verificationPhone,
      );
      await otpChallengeModel.create(client, {
        userId: account.id,
        purpose: 'phone_change',
        phone: verificationPhone,
        codeHash: hashOtp(verificationCode),
      });
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === 'OTP_RATE_LIMITED') {
      return res.status(429).json({
        error: { code: error.code, message: error.message },
      });
    }
    return next(error);
  } finally {
    client.release();
  }

  if (verificationPhone) {
    try {
      await sendOtp(verificationPhone, verificationCode);
    } catch (error) {
      console.error(
        'Phone change SMS delivery failed:',
        error.code || error.name,
      );
      return res.status(error.code === 'SMS_NOT_CONFIGURED' ? 503 : 502).json({
        error: {
          code: error.code || 'SMS_DELIVERY_FAILED',
          message:
            'The profile was saved, but we could not send the phone verification code. Try again later.',
        },
      });
    }
  }

  return res.status(200).json({
    user: profileResponse(updatedUser, req.authUser.roles),
    phoneVerificationRequired: Boolean(verificationPhone),
  });
}

async function verifyPhoneChange(req, res, next) {
  const code = req.body?.code;
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_VERIFICATION_CODE',
        message: 'Enter the 6-digit code.',
      },
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const account = await userModel.findAccountForUpdate(
      client,
      req.authUser.id,
    );
    if (!account?.pending_phone) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: {
          code: 'NO_PHONE_CHANGE_PENDING',
          message: 'There is no phone number change waiting for verification.',
        },
      });
    }

    const challenge = await otpChallengeModel.findActiveForUpdate(client, {
      userId: account.id,
      purpose: 'phone_change',
      phone: account.pending_phone,
    });
    if (!challenge) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: {
          code: 'INVALID_VERIFICATION_CODE',
          message: 'The code is invalid or expired.',
        },
      });
    }

    const expected = Buffer.from(challenge.code_hash, 'hex');
    const actual = Buffer.from(hashOtp(code), 'hex');
    if (!crypto.timingSafeEqual(expected, actual)) {
      await otpChallengeModel.incrementAttempts(client, challenge.id);
      await client.query('COMMIT');
      return res.status(400).json({
        error: {
          code: 'INVALID_VERIFICATION_CODE',
          message: 'The code is invalid or expired.',
        },
      });
    }

    await otpChallengeModel.consume(client, challenge.id);
    const updatedUser = await userModel.completePhoneChange(
      client,
      account.id,
      account.pending_phone,
    );
    await client.query('COMMIT');
    return res.status(200).json({
      user: profileResponse(updatedUser, req.authUser.roles),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({
        error: {
          code: 'PHONE_IN_USE',
          message: 'That phone number is already associated with an account.',
        },
      });
    }
    return next(error);
  } finally {
    client.release();
  }
}

module.exports = { getMe, updateMe, verifyPhoneChange };
