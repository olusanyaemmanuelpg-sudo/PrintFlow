const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../database/pool');
const { config, getJwtAccessSecret } = require('../config');
const { sendVerificationEmail } = require('../auth/email');
const userModel = require('../models/userModel');
const authSessionModel = require('../models/authSessionModel');
const emailVerificationTokenModel = require('../models/emailVerificationTokenModel');
const {
  hashToken,
  isVerificationToken,
  validateLogin,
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

async function register(req, res, next) {
  const validation = validateRegistration(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_REGISTRATION', message: validation.error },
    });
  }

  const { fullName, email, password } = validation.value;

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const token = createOpaqueToken();
    const client = await pool.connect();
    let user;

    try {
      await client.query('BEGIN');
      user = await userModel.createOrFindPending(client, {
        fullName,
        email,
        passwordHash,
      });

      if (user && !user.email_verified_at) {
        await emailVerificationTokenModel.replacePendingForUser(
          client,
          user.id,
          hashToken(token),
        );
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    if (user && !user.email_verified_at) {
      try {
        await sendVerificationEmail(email, token);
      } catch (error) {
        if (error.code === 'EMAIL_NOT_CONFIGURED') {
          return res.status(503).json({
            error: {
              code: 'EMAIL_DELIVERY_UNAVAILABLE',
              message: 'Account verification email is not configured.',
            },
          });
        }

        console.error('Verification email delivery failed.');
        return res.status(502).json({
          error: {
            code: 'EMAIL_DELIVERY_FAILED',
            message: 'Could not send the verification email. Please try again.',
          },
        });
      }
    }

    return res.status(202).json({
      message:
        'If this address can be registered, verification instructions will be sent.',
    });
  } catch (error) {
    return next(error);
  }
}

async function verifyEmail(req, res, next) {
  const token = req.body?.token;
  if (!isVerificationToken(token)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_VERIFICATION_TOKEN',
        message: 'Verification link is invalid or expired.',
      },
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const verificationToken =
      await emailVerificationTokenModel.findValidForUpdate(
        client,
        hashToken(token),
      );

    if (!verificationToken) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: {
          code: 'INVALID_VERIFICATION_TOKEN',
          message: 'Verification link is invalid or expired.',
        },
      });
    }

    await emailVerificationTokenModel.markUsed(
      client,
      verificationToken.token_id,
    );
    await userModel.markEmailVerified(client, verificationToken.user_id);
    await client.query('COMMIT');

    return res
      .status(200)
      .json({ message: 'Email verified. You can now sign in.' });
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
    if (!user.email_verified_at) {
      return res.status(403).json({
        error: {
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Verify your email before signing in.',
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
      user: { id: user.id, fullName: user.full_name, email: user.email },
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
    if (row.revoked_at || expired || !row.email_verified_at) {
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

module.exports = { login, logout, refresh, register, verifyEmail };
