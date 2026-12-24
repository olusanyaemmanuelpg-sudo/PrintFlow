const {
  invalidOtpResponse,
  providerErrorResponse,
} = require('../../../services/phoneOtpService');
const authService = require('./auth.service');
const {
  validateForgotPassword,
  validateLogin,
  validatePasswordReset,
  validatePhoneResend,
  validatePhoneVerification,
  validateRegistration,
} = require('./auth.validation');

function getConfig() {
  return require('../../../config').config;
}

function cookieOptions() {
  const { nodeEnv } = getConfig();
  return {
    httpOnly: true,
    secure: nodeEnv === 'production',
    sameSite: nodeEnv === 'production' ? 'none' : 'strict',
    path: '/api/v1/auth',
  };
}

function setRefreshCookie(res, token) {
  res.cookie('printflow_refresh', token, {
    ...cookieOptions(),
    maxAge: authService.SESSION_MILLISECONDS,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('printflow_refresh', cookieOptions());
}

function getCookie(req, name) {
  const cookieHeader = req.get('cookie') || '';
  const prefix = `${name}=`;
  const value = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);

  if (!value) return null;

  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

async function register(req, res, next) {
  const validation = validateRegistration(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_REGISTRATION', message: validation.error },
    });
  }

  try {
    await authService.register(validation.value);
    return res.status(202).json({
      message:
        'If the account can be created, a verification code has been sent.',
    });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function verifyPhone(req, res, next) {
  const validation = validatePhoneVerification(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PHONE_VERIFICATION', message: validation.error },
    });
  }

  try {
    const result = await authService.verifyPhone(validation.value);
    if (result.kind === 'invalid_otp') {
      return invalidOtpResponse(res, result.code);
    }
    return res.status(200).json({ message: 'Phone verified.' });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function resendPhoneVerification(req, res, next) {
  const validation = validatePhoneResend(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PHONE_VERIFICATION', message: validation.error },
    });
  }

  try {
    await authService.resendPhoneVerification(validation.value);
    return res.status(202).json({
      message:
        'If a pending account matches that phone number, a verification code has been sent.',
    });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function login(req, res, next) {
  const validation = validateLogin(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_CREDENTIALS', message: validation.error },
    });
  }

  try {
    const result = await authService.login({
      ...validation.value,
      mfaCode: req.body?.mfaCode,
      userAgent: req.get('user-agent'),
    });

    if (result.kind === 'invalid_credentials') {
      return res.status(401).json({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
        },
      });
    }
    if (result.kind === 'staff_mfa_required') {
      return res.status(401).json({
        error: {
          code: 'STAFF_MFA_REQUIRED',
          message: 'A valid authenticator code is required.',
        },
      });
    }
    if (result.kind === 'staff_mfa_not_configured') {
      return res.status(403).json({
        error: {
          code: 'STAFF_MFA_NOT_CONFIGURED',
          message: 'Staff authenticator enrollment is required.',
        },
      });
    }
    if (result.kind === 'staff_mfa_locked') {
      return res.status(429).json({
        error: {
          code: 'STAFF_MFA_LOCKED',
          message: 'Too many invalid authenticator codes. Try again later.',
        },
      });
    }
    if (result.kind === 'staff_mfa_invalid') {
      return res.status(401).json({
        error: {
          code: 'STAFF_MFA_INVALID',
          message: 'Authenticator code is invalid.',
        },
      });
    }
    if (result.kind === 'phone_not_verified') {
      return res.status(403).json({
        error: {
          code: 'PHONE_NOT_VERIFIED',
          message: 'Verify your phone number before signing in.',
        },
      });
    }

    setRefreshCookie(res, result.refreshToken);
    return res.status(200).json({
      token_type: 'Bearer',
      access_token: result.accessToken,
      expires_in: result.expiresIn,
      user: result.user,
    });
  } catch (error) {
    return next(error);
  }
}

async function refresh(req, res, next) {
  try {
    const result = await authService.refreshSession({
      refreshToken: getCookie(req, 'printflow_refresh'),
    });

    if (result.kind === 'refresh_required') {
      clearRefreshCookie(res);
      return res.status(401).json({
        error: {
          code: 'REFRESH_REQUIRED',
          message: 'Sign in again to continue.',
        },
      });
    }
    if (result.kind === 'refresh_reused') {
      clearRefreshCookie(res);
      return res.status(401).json({
        error: {
          code: 'REFRESH_REUSED',
          message: 'Session expired. Sign in again.',
        },
      });
    }
    if (result.kind === 'refresh_invalid') {
      clearRefreshCookie(res);
      return res.status(401).json({
        error: {
          code: 'REFRESH_INVALID',
          message: 'Sign in again to continue.',
        },
      });
    }

    setRefreshCookie(res, result.refreshToken);
    return res.status(200).json({
      token_type: 'Bearer',
      access_token: result.accessToken,
      expires_in: result.expiresIn,
    });
  } catch (error) {
    return next(error);
  }
}

async function logout(req, res, next) {
  try {
    await authService.logoutSession(req.sessionId);
    clearRefreshCookie(res);
    return res.sendStatus(204);
  } catch (error) {
    return next(error);
  }
}

async function forgotPassword(req, res, next) {
  const validation = validateForgotPassword(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PASSWORD_RESET', message: validation.error },
    });
  }

  try {
    await authService.forgotPassword(validation.value);
    return res.status(202).json({
      message: 'If an account matches that email, a reset code has been sent.',
    });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function resetPassword(req, res, next) {
  const validation = validatePasswordReset(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_PASSWORD_RESET', message: validation.error },
    });
  }

  try {
    const result = await authService.resetPassword(validation.value);
    if (result.kind === 'invalid_otp') {
      return invalidOtpResponse(res, result.code);
    }
    return res.status(200).json({ message: 'Password has been reset.' });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

function getDemoAccounts(_req, res) {
  return res.json(authService.getDemoAccounts());
}

async function demoLogin(req, res, next) {
  try {
    const result = await authService.loginDemoAccount({
      role: req.body?.role,
      userAgent: req.get?.('user-agent') || '',
    });

    if (result.kind === 'demo_disabled') {
      return res.status(404).json({
        error: {
          code: 'DEMO_LOGIN_DISABLED',
          message: 'Demo login is disabled.',
        },
      });
    }
    if (result.kind === 'invalid_demo_role') {
      return res.status(400).json({
        error: {
          code: 'INVALID_DEMO_ROLE',
          message: 'Choose student, shop_owner, or rider.',
        },
      });
    }
    if (result.kind === 'demo_unavailable') {
      return res.status(404).json({
        error: {
          code: 'DEMO_ACCOUNT_UNAVAILABLE',
          message: 'Verified demo account is not provisioned yet.',
        },
      });
    }

    setRefreshCookie(res, result.refreshToken);
    return res.status(200).json({
      token_type: 'Bearer',
      access_token: result.accessToken,
      expires_in: result.expiresIn,
      user: result.user,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  demoLogin,
  forgotPassword,
  getDemoAccounts,
  login,
  logout,
  refresh,
  register,
  resendPhoneVerification,
  resetPassword,
  verifyPhone,
};
