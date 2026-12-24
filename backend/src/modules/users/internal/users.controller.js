const usersService = require('./users.service');
const {
  validatePendingPhoneVerification,
  validateProfileUpdate,
} = require('./users.validation');
const {
  invalidOtpResponse,
  providerErrorResponse,
} = require('../../../services/phoneOtpService');

function getMe(req, res) {
  res.status(200).json({
    user: usersService.toUserProfile(req.authUser, req.authUser.roles),
  });
}

async function updateMe(req, res, next) {
  const validation = validateProfileUpdate(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PROFILE', message: validation.error },
    });
  }

  try {
    const result = await usersService.updateProfile({
      userId: req.authUser.id,
      fullName: validation.value.fullName,
      phone: validation.value.phone,
    });

    if (result.kind === 'not_found') {
      return res.status(404).json({
        error: { code: 'USER_NOT_FOUND', message: 'Account was not found.' },
      });
    }
    if (result.kind === 'phone_in_use') {
      return res.status(409).json({
        error: {
          code: 'PHONE_IN_USE',
          message: 'That phone number is already associated with an account.',
        },
      });
    }

    return res.status(200).json({
      user: usersService.toUserProfile(result.user, req.authUser.roles),
      phoneVerificationRequired: result.phoneVerificationRequired,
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

  try {
    const result = await usersService.verifyPendingPhone({
      userId: req.authUser.id,
      code: validation.value.code,
    });

    if (result.kind === 'no_phone_change_pending') {
      return res.status(400).json({
        error: {
          code: 'NO_PHONE_CHANGE_PENDING',
          message: 'There is no phone number change waiting for verification.',
        },
      });
    }
    if (result.kind === 'invalid_otp') {
      return invalidOtpResponse(res, result.code);
    }
    if (result.kind === 'phone_in_use') {
      return res.status(409).json({
        error: {
          code: 'PHONE_IN_USE',
          message: 'That phone number is already associated with an account.',
        },
      });
    }

    return res.status(200).json({
      user: usersService.toUserProfile(result.user, req.authUser.roles),
    });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

module.exports = { getMe, updateMe, verifyPhoneChange };
