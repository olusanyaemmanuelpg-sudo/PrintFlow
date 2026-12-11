const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../database/pool');
const { config, getJwtAccessSecret } = require('../config');
const { sendOtp } = require('../services/smsService');
const userModel = require('../models/userModel');
const authSessionModel = require('../models/authSessionModel');
const otpChallengeModel = require('../models/otpChallengeModel');
const {
  hashOtp,
  hashToken,
  validateForgotPassword,
  validateLogin,
  validatePasswordReset,
  validatePhoneOtp,
  validateRegistration,
} = require('../auth/validation');

const ACCESS_TOKEN_SECONDS = 15 * 60;
const SESSION_DAYS = 30;
const SESSION_MILLISECONDS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const BCRYPT_ROUNDS = 12;

const dummyPasswordHash = bcrypt.hash(
  crypto.randomBytes(32).toString('hex'),
  BCRYPT_ROUNDS,
);

function createOpaqueToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function createOtp() {
  return String(crypto.randomInt(100_000, 1_000_000));
}

function matchesOtp(code, codeHash) {
  const expected = Buffer.from(codeHash, 'hex');
  const actual = Buffer.from(hashOtp(code), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function issueAccessToken(userId, sessionId) {
  return jwt.sign({ sid: sessionId }, getJwtAccessSecret(), {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_SECONDS,
    subject: userId,
  });
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'strict',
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

function otpErrorResponse(res, error) {
  if (error.code === 'OTP_RATE_LIMITED') {
    return res.status(429).json({
      error: { code: error.code, message: error.message },
    });
  }
  if (error.code === 'SMS_NOT_CONFIGURED') {
    return res.status(503).json({
      error: {
        code: error.code,
        message: 'Phone verification is temporarily unavailable.',
      },
    });
  }
  if (error.code === 'SMS_DELIVERY_FAILED' || error.name === 'TimeoutError') {
    console.error('SMS delivery failed:', error.code || error.name);
    return res.status(502).json({
      error: {
        code: 'SMS_DELIVERY_FAILED',
        message: 'Could not send the SMS code. Please try again later.',
      },
    });
  }
  return null;
}

async function register(req, res, next) {
  const validation = validateRegistration(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_REGISTRATION', message: validation.error },
    });
  }

  const { fullName, email, phone, password } = validation.value;

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const code = createOtp();
    const client = await pool.connect();
    let user;
    let targetPhone;

    try {
      await client.query('BEGIN');
      user = await userModel.createOrFindPending(client, {
        fullName,
        email,
        phone,
        passwordHash,
      });

      if (user && user.phone && !user.phone_verified_at) {
        targetPhone = user.phone;
        await otpChallengeModel.create(client, {
          userId: user.id,
          purpose: 'phone_verification',
          phone: targetPhone,
          codeHash: hashOtp(code),
        });
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    if (targetPhone) {
      try {
        await sendOtp(targetPhone, code);
      } catch (error) {
        const response = otpErrorResponse(res, error);
        if (response) return response;
        return next(error);
      }
    }

    return res.status(202).json({
      message:
        'If this account can be registered, a verification code will be sent to its phone.',
    });
  } catch (error) {
    const response = otpErrorResponse(res, error);
    if (response) return response;
    return next(error);
  }
}

async function verifyPhone(req, res, next) {
  const validation = validatePhoneOtp(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: {
        code: 'INVALID_VERIFICATION_CODE',
        message: validation.error,
      },
    });
  }

  const { phone, code } = validation.value;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userId = await userModel.findUserIdByPhone(client, phone);
    const challenge = userId
      ? await otpChallengeModel.findActiveForUpdate(client, {
          userId,
          purpose: 'phone_verification',
          phone,
        })
      : null;

    if (!challenge) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: {
          code: 'INVALID_VERIFICATION_CODE',
          message: 'The code is invalid or expired.',
        },
      });
    }

    if (!matchesOtp(code, challenge.code_hash)) {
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
    await userModel.markPhoneVerified(client, userId, phone);
    await client.query('COMMIT');

    return res.status(200).json({
      message: 'Phone verified. You can now sign in.',
    });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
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
    const user = await userModel.findCredentialsByEmail(email);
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
    if (!user.phone_verified_at) {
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
      access_token: issueAccessToken(user.id, sessionId),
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
    if (row.revoked_at || expired || !row.phone_verified_at) {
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
    access_token: issueAccessToken(userId, sessionId),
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

async function forgotPassword(req, res, next) {
  const validation = validateForgotPassword(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_EMAIL', message: validation.error },
    });
  }

  try {
    const user = await userModel.findPasswordResetCandidate(
      validation.value.email,
    );
    if (user?.phone && user.phone_verified_at) {
      const code = createOtp();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await otpChallengeModel.create(client, {
          userId: user.id,
          purpose: 'password_reset',
          phone: user.phone,
          codeHash: hashOtp(code),
        });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        if (error.code !== 'OTP_RATE_LIMITED') throw error;
        return res.status(202).json({
          message:
            'If an account matches that email, a password reset code will be sent to its verified phone.',
        });
      } finally {
        client.release();
      }

      try {
        await sendOtp(user.phone, code);
      } catch (error) {
        console.error('Password reset SMS delivery failed:', error.code || error.name);
      }
    }

    return res.status(202).json({
      message:
        'If an account matches that email, a password reset code will be sent to its verified phone.',
    });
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
    const user = await userModel.findPasswordResetCandidate(email);
    if (!user?.phone || !user.phone_verified_at) {
      return res.status(400).json({
        error: {
          code: 'INVALID_RESET_CODE',
          message: 'The reset code is invalid or expired.',
        },
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const challenge = await otpChallengeModel.findActiveForUpdate(client, {
        userId: user.id,
        purpose: 'password_reset',
        phone: user.phone,
      });
      if (!challenge) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: {
            code: 'INVALID_RESET_CODE',
            message: 'The reset code is invalid or expired.',
          },
        });
      }

      if (!matchesOtp(code, challenge.code_hash)) {
        await otpChallengeModel.incrementAttempts(client, challenge.id);
        await client.query('COMMIT');
        return res.status(400).json({
          error: {
            code: 'INVALID_RESET_CODE',
            message: 'The reset code is invalid or expired.',
          },
        });
      }

      await otpChallengeModel.consume(client, challenge.id);
      await userModel.updatePassword(client, user.id, passwordHash);
      await authSessionModel.revokeAllForUserInTransaction(client, user.id);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return res.status(200).json({
      message: 'Password has been reset. Sign in with your new password.',
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  forgotPassword,
  login,
  logout,
  refresh,
  register,
  resetPassword,
  verifyPhone,
};
