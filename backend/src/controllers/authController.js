const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../database/pool');
const { config, getJwtAccessSecret } = require('../config');
const usersModule = require('../modules/users');
const authSessionModel = require('../models/authSessionModel');
const otpChallengeModel = require('../models/otpChallengeModel');
const staffMfaService = require('../services/staffMfaService');
const {
  deliverOtpChallenge,
  invalidOtpResponse,
  providerErrorResponse,
  validateOtpChallenge,
} = require('../services/phoneOtpService');
const {
  hashToken,
  validateForgotPassword,
  validateLogin,
  validatePhoneResend,
  validatePhoneVerification,
  validatePasswordReset,
  validateRegistration,
} = require('../auth/validation');

const ACCESS_TOKEN_SECONDS = 15 * 60;
const SESSION_DAYS = 30;
const SESSION_MILLISECONDS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const BCRYPT_ROUNDS = 12;
const PHONE_VERIFICATION_PURPOSE = 'phone_verification';
const PASSWORD_RESET_PURPOSE = 'password_reset';

const dummyPasswordHash = bcrypt.hash(
  crypto.randomBytes(32).toString('hex'),
  BCRYPT_ROUNDS,
);

function createOpaqueToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function issueAccessToken(userId, sessionId, mfaVerified = false) {
  const claims = { sid: sessionId };
  if (mfaVerified) claims.amr = ['pwd', 'totp'];
  return jwt.sign(claims, getJwtAccessSecret(), {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_SECONDS,
    subject: userId,
  });
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: config.nodeEnv === 'production' ? 'none' : 'strict',
    path: '/api/v1/auth',
  };
}

function setRefreshCookie(res, token) {
  res.cookie('printflow_refresh', token, {
    ...cookieOptions(),
    maxAge: SESSION_MILLISECONDS,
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

  const { fullName, email, phone, matricNumber, password } = validation.value;

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const client = await pool.connect();
    let user;
    let challenge;

    try {
      await client.query('BEGIN');
      user = await usersModule.createOrFindPending(client, {
        fullName,
        email,
        phone,
        matricNumber,
        passwordHash,
      });
      if (user && !user.phone_verified_at) {
        challenge = await otpChallengeModel.createPending(client, {
          userId: user.id,
          purpose: PHONE_VERIFICATION_PURPOSE,
          phone,
        });
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    if (challenge) {
      await deliverOtpChallenge(challenge, phone);
    }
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

  const { phone, code } = validation.value;
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const user = await usersModule.findByPhoneForUpdate(client, phone);
      if (!user || user.phone_verified_at) {
        await client.query('COMMIT');
        return invalidOtpResponse(res);
      }
      const verification = await validateOtpChallenge(client, {
        userId: user.id,
        purpose: PHONE_VERIFICATION_PURPOSE,
        phone,
        code,
      });
      if (!verification.valid) {
        await client.query('COMMIT');
        return invalidOtpResponse(res, verification.code);
      }
      await usersModule.markPhoneVerified(client, user.id, phone);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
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

  const { phone } = validation.value;
  try {
    const client = await pool.connect();
    let user;
    let challenge;

    try {
      await client.query('BEGIN');
      user = await usersModule.findByPhoneForUpdate(client, phone);
      if (user && !user.phone_verified_at) {
        challenge = await otpChallengeModel.createPending(client, {
          userId: user.id,
          purpose: PHONE_VERIFICATION_PURPOSE,
          phone,
        });
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    if (challenge) await deliverOtpChallenge(challenge, phone);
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

  const { email, password } = validation.value;

  try {
    const user = await usersModule.findCredentialsByEmail(email);
    const passwordHash = user?.password_hash || (await dummyPasswordHash);
    const passwordMatches = await bcrypt.compare(password, passwordHash);

    if (!user || !passwordMatches) {
      return res.status(401).json({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
        },
      });
    }
    const isStaff = user.roles?.includes('staff');
    if (isStaff) {
      if (
        typeof req.body?.mfaCode !== 'string' ||
        !/^\d{6}$/.test(req.body.mfaCode)
      ) {
        return res.status(401).json({
          error: {
            code: 'STAFF_MFA_REQUIRED',
            message: 'A valid authenticator code is required.',
          },
        });
      }
      const mfaResult = await staffMfaService.verifyCode(
        user.id,
        req.body?.mfaCode,
      );
      if (mfaResult.kind === 'not_configured') {
        return res.status(403).json({
          error: {
            code: 'STAFF_MFA_NOT_CONFIGURED',
            message: 'Staff authenticator enrollment is required.',
          },
        });
      }
      if (mfaResult.kind === 'locked') {
        return res.status(429).json({
          error: {
            code: 'STAFF_MFA_LOCKED',
            message: 'Too many invalid authenticator codes. Try again later.',
          },
        });
      }
      if (mfaResult.kind !== 'verified') {
        return res.status(401).json({
          error: {
            code: 'STAFF_MFA_INVALID',
            message: 'Authenticator code is invalid.',
          },
        });
      }
    }
    if (!user.phone_verified_at && !isStaff) {
      return res.status(403).json({
        error: {
          code: 'PHONE_NOT_VERIFIED',
          message: 'Verify your phone number before signing in.',
        },
      });
    }

    const sessionId = crypto.randomUUID();
    const refreshToken = createOpaqueToken();
    const expiresAt = new Date(Date.now() + SESSION_MILLISECONDS);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await authSessionModel.createWithRefreshToken(client, {
        sessionId,
        userId: user.id,
        expiresAt,
        userAgent: (req.get('user-agent') || '').slice(0, 500),
        refreshTokenHash: hashToken(refreshToken),
        mfaVerifiedAt: isStaff ? new Date() : null,
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    setRefreshCookie(res, refreshToken);
    return res.status(200).json({
      token_type: 'Bearer',
      access_token: issueAccessToken(user.id, sessionId, isStaff),
      expires_in: ACCESS_TOKEN_SECONDS,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function refresh(req, res, next) {
  const refreshToken = getCookie(req, 'printflow_refresh');
  if (!refreshToken) {
    clearRefreshCookie(res);
    return res.status(401).json({
      error: {
        code: 'REFRESH_REQUIRED',
        message: 'Sign in again to continue.',
      },
    });
  }

  const client = await pool.connect();
  let userId;
  let sessionId;
  let replacementToken;
  let mfaVerifiedAt;

  try {
    await client.query('BEGIN');
    const row = await authSessionModel.findRefreshTokenForUpdate(
      client,
      hashToken(refreshToken),
    );

    if (!row) {
      await client.query('ROLLBACK');
      clearRefreshCookie(res);
      return res.status(401).json({
        error: {
          code: 'REFRESH_INVALID',
          message: 'Sign in again to continue.',
        },
      });
    }

    if (row.used_at) {
      await authSessionModel.revokeInTransaction(client, row.session_id);
      await client.query('COMMIT');
      clearRefreshCookie(res);
      return res.status(401).json({
        error: {
          code: 'REFRESH_REUSED',
          message: 'Session expired. Sign in again.',
        },
      });
    }

    const expired =
      new Date(row.token_expires_at) <= new Date() ||
      new Date(row.session_expires_at) <= new Date();
    if (
      row.revoked_at ||
      expired ||
      (!row.phone_verified_at && !row.mfa_verified_at)
    ) {
      await client.query('ROLLBACK');
      clearRefreshCookie(res);
      return res.status(401).json({
        error: {
          code: 'REFRESH_INVALID',
          message: 'Sign in again to continue.',
        },
      });
    }

    userId = row.user_id;
    sessionId = row.session_id;
    mfaVerifiedAt = row.mfa_verified_at;
    replacementToken = createOpaqueToken();
    await authSessionModel.markRefreshTokenUsed(client, row.token_id);
    await authSessionModel.storeRefreshToken(
      client,
      sessionId,
      hashToken(replacementToken),
      row.session_expires_at,
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }

  setRefreshCookie(res, replacementToken);
  return res.status(200).json({
    token_type: 'Bearer',
    access_token: issueAccessToken(
      userId,
      sessionId,
      Boolean(mfaVerifiedAt),
    ),
    expires_in: ACCESS_TOKEN_SECONDS,
  });
}

async function logout(req, res, next) {
  try {
    await authSessionModel.revoke(req.sessionId);
    clearRefreshCookie(res);
    return res.sendStatus(204);
  } catch (error) {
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

  const { email, code, newPassword } = validation.value;
  try {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const user = await usersModule.findPasswordResetCandidateByEmail(
        client,
        email,
      );
      if (!user) {
        await client.query('COMMIT');
        return invalidOtpResponse(res);
      }
      const verification = await validateOtpChallenge(client, {
        userId: user.id,
        purpose: PASSWORD_RESET_PURPOSE,
        phone: user.phone,
        code,
      });
      if (!verification.valid) {
        await client.query('COMMIT');
        return invalidOtpResponse(res, verification.code);
      }
      await usersModule.updatePassword(client, user.id, passwordHash);
      await authSessionModel.revokeAllForUserInTransaction(client, user.id);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return res.status(200).json({ message: 'Password has been reset.' });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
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

  const { email } = validation.value;
  const client = await pool.connect();
  let user;
  let challenge;

  try {
    await client.query('BEGIN');
    user = await usersModule.findPasswordResetCandidateByEmail(client, email);
    if (user) {
      challenge = await otpChallengeModel.createPending(client, {
        userId: user.id,
        purpose: PASSWORD_RESET_PURPOSE,
        phone: user.phone,
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  } finally {
    client.release();
  }

  try {
    if (challenge) await deliverOtpChallenge(challenge, user.phone);
    return res.status(202).json({
      message: 'If an account matches that email, a reset code has been sent.',
    });
  } catch (error) {
    const response = providerErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function getDemoAccounts(req, res) {
  if (!config.demoLogin?.enabled) {
    return res.json({ enabled: false, accounts: [] });
  }
  return res.json({
    enabled: true,
    accounts: [
      { role: 'student', label: 'Demo Student', email: config.demoLogin.studentEmail },
      { role: 'shop_owner', label: 'Demo Print Shop', email: config.demoLogin.shopEmail },
      { role: 'rider', label: 'Demo Rider', email: config.demoLogin.riderEmail },
    ],
  });
}

async function demoLogin(req, res, next) {
  if (!config.demoLogin?.enabled) {
    return res.status(404).json({
      error: { code: 'DEMO_LOGIN_DISABLED', message: 'Demo login is disabled.' },
    });
  }
  const roleMap = {
    student: config.demoLogin.studentEmail,
    shop_owner: config.demoLogin.shopEmail,
    rider: config.demoLogin.riderEmail,
  };
  const email = roleMap[req.body?.role];
  if (!email) {
    return res.status(400).json({
      error: { code: 'INVALID_DEMO_ROLE', message: 'Choose student, shop_owner, or rider.' },
    });
  }

  try {
    const user = await usersModule.findCredentialsByEmail(email);
    if (!user || !user.phone_verified_at || user.roles?.includes('staff')) {
      return res.status(404).json({
        error: {
          code: 'DEMO_ACCOUNT_UNAVAILABLE',
          message: 'Verified demo account is not provisioned yet.',
        },
      });
    }

    const sessionId = crypto.randomUUID();
    const refreshToken = createOpaqueToken();
    const expiresAt = new Date(Date.now() + SESSION_MILLISECONDS);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await authSessionModel.createWithRefreshToken(client, {
        sessionId,
        userId: user.id,
        expiresAt,
        userAgent: (req.get('user-agent') || '').slice(0, 500),
        refreshTokenHash: hashToken(refreshToken),
        mfaVerifiedAt: null,
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    setRefreshCookie(res, refreshToken);
    return res.status(200).json({
      token_type: 'Bearer',
      access_token: issueAccessToken(user.id, sessionId, false),
      expires_in: ACCESS_TOKEN_SECONDS,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
      },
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
