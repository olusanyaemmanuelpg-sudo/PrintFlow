const { pool } = require('../database/pool');
const userModel = require('../models/userModel');
const otpChallengeModel = require('../models/otpChallengeModel');
const {
  deliverOtpChallenge,
  invalidOtpResponse,
  providerErrorResponse,
  validateOtpChallenge,
} = require('../services/phoneOtpService');
const {
  validatePendingPhoneVerification,
  validateProfileUpdate,
} = require('../auth/validation');

const PHONE_CHANGE_PURPOSE = 'phone_change';

function profileResponse(user, roles = []) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    phone: user.phone,
    matricNumber: user.matric_number,
    phoneVerifiedAt: user.phone_verified_at,
    pendingPhone: user.pending_phone,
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

  const { fullName, phone } = validation.value;
  const client = await pool.connect();
  let updatedUser;
  let challenge;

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

    if (
      phone &&
      phone !== account.phone &&
      (await userModel.phoneIsInUse(client, phone, account.id))
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: {
          code: 'PHONE_IN_USE',
          message: 'That phone number is already associated with an account.',
        },
      });
    }

    updatedUser = account;
    if (fullName) {
      updatedUser = await userModel.updateFullName(
        client,
        account.id,
        fullName,
      );
    }
    if (phone && phone !== account.phone) {
      updatedUser = await userModel.setPendingPhone(client, account.id, phone);
      challenge = await otpChallengeModel.createPending(client, {
        userId: account.id,
        purpose: PHONE_CHANGE_PURPOSE,
        phone,
      });
    }

    await client.query('COMMIT');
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
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  } finally {
    client.release();
  }

  try {
    if (challenge) await deliverOtpChallenge(challenge, phone);
    return res.status(200).json({
      user: profileResponse(updatedUser, req.authUser.roles),
      phoneVerificationRequired: Boolean(challenge),
    });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function verifyPhoneChange(req, res, next) {
  const validation = validatePendingPhoneVerification(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PHONE_VERIFICATION', message: validation.error },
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
      await client.query('COMMIT');
      return res.status(400).json({
        error: {
          code: 'NO_PHONE_CHANGE_PENDING',
          message: 'There is no phone number change waiting for verification.',
        },
      });
    }

    const verification = await validateOtpChallenge(client, {
      userId: account.id,
      purpose: PHONE_CHANGE_PURPOSE,
      phone: account.pending_phone,
      code: validation.value.code,
    });
    if (!verification.valid) {
      await client.query('COMMIT');
      return invalidOtpResponse(res, verification.code);
    }

    const updatedUser = await userModel.updateVerifiedPhone(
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
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  } finally {
    client.release();
  }
}

module.exports = { getMe, updateMe, verifyPhoneChange };
