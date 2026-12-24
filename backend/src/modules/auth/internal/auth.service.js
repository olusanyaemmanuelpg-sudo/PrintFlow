const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../../../database/pool');
const { hashToken } = require('../../../shared/validation');
const phoneOtpService = require('../../../services/phoneOtpService');
const usersModule = require('../../users');
const authRepository = require('./auth.repository');
const staffMfaService = require('./staffMfa.service');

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

function getConfig() {
  return require('../../../config').config;
}

function getJwtSecret() {
  return require('../../../config').getJwtAccessSecret();
}

function createOpaqueToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function issueAccessToken(userId, sessionId, mfaVerified = false) {
  const claims = { sid: sessionId };
  if (mfaVerified) claims.amr = ['pwd', 'totp'];
  return jwt.sign(claims, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_SECONDS,
    subject: userId,
  });
}

function formatAuthUser(user) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    phone: user.phone,
  };
}

async function createSessionWithToken({
  userId,
  userAgent,
  mfaVerifiedAt = null,
}) {
  const sessionId = crypto.randomUUID();
  const refreshToken = createOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_MILLISECONDS);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await authRepository.createWithRefreshToken(client, {
      sessionId,
      userId,
      expiresAt,
      userAgent: (userAgent || '').slice(0, 500),
      refreshTokenHash: hashToken(refreshToken),
      mfaVerifiedAt,
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return { sessionId, refreshToken };
}

/**
 * Registers a student account or refreshes OTP delivery for a matching unverified pending user.
 */
async function register({ fullName, email, phone, matricNumber, password }) {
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
      challenge = await phoneOtpService.createPendingChallenge(client, {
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
    await phoneOtpService.deliverOtpChallenge(challenge, phone);
  }
  return { kind: 'pending_verification' };
}

/**
 * Verifies a pending registration phone number via one-time SMS OTP.
 */
async function verifyPhone({ phone, code }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const user = await usersModule.findByPhoneForUpdate(client, phone);
    if (!user || user.phone_verified_at) {
      await client.query('COMMIT');
      return { kind: 'invalid_otp' };
    }

    const verification = await phoneOtpService.validateOtpChallenge(client, {
      userId: user.id,
      purpose: PHONE_VERIFICATION_PURPOSE,
      phone,
      code,
    });
    if (!verification.valid) {
      await client.query('COMMIT');
      return { kind: 'invalid_otp', code: verification.code };
    }

    await usersModule.markPhoneVerified(client, user.id, phone);
    await client.query('COMMIT');
    return { kind: 'verified' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Re-issues a phone verification OTP when a matching unverified user exists.
 */
async function resendPhoneVerification({ phone }) {
  const client = await pool.connect();
  let user;
  let challenge;

  try {
    await client.query('BEGIN');
    user = await usersModule.findByPhoneForUpdate(client, phone);
    if (user && !user.phone_verified_at) {
      challenge = await phoneOtpService.createPendingChallenge(client, {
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
    await phoneOtpService.deliverOtpChallenge(challenge, phone);
  }
  return { kind: 'sent' };
}

/**
 * Authenticates email/password credentials (plus staff TOTP when applicable) and issues tokens.
 */
async function login({ email, password, mfaCode, userAgent }) {
  const user = await usersModule.findCredentialsByEmail(email);
  const passwordHash = user?.password_hash || (await dummyPasswordHash);
  const passwordMatches = await bcrypt.compare(password, passwordHash);

  if (!user || !passwordMatches) {
    return { kind: 'invalid_credentials' };
  }

  const isStaff = user.roles?.includes('staff');
  if (isStaff) {
    if (typeof mfaCode !== 'string' || !/^\d{6}$/.test(mfaCode)) {
      return { kind: 'staff_mfa_required' };
    }
    const mfaResult = await staffMfaService.verifyCode(user.id, mfaCode);
    if (mfaResult.kind === 'not_configured') {
      return { kind: 'staff_mfa_not_configured' };
    }
    if (mfaResult.kind === 'locked') {
      return { kind: 'staff_mfa_locked' };
    }
    if (mfaResult.kind !== 'verified') {
      return { kind: 'staff_mfa_invalid' };
    }
  }

  if (!user.phone_verified_at && !isStaff) {
    return { kind: 'phone_not_verified' };
  }

  const { sessionId, refreshToken } = await createSessionWithToken({
    userId: user.id,
    userAgent,
    mfaVerifiedAt: isStaff ? new Date() : null,
  });

  return {
    kind: 'authenticated',
    accessToken: issueAccessToken(user.id, sessionId, isStaff),
    expiresIn: ACCESS_TOKEN_SECONDS,
    refreshToken,
    user: formatAuthUser(user),
  };
}

/**
 * Rotates a refresh token, revoking the session on reuse or expired/unverified state.
 */
async function refreshSession({ refreshToken }) {
  if (!refreshToken) {
    return { kind: 'refresh_required' };
  }

  const client = await pool.connect();
  let userId;
  let sessionId;
  let replacementToken;
  let mfaVerifiedAt;

  try {
    await client.query('BEGIN');
    const row = await authRepository.findRefreshTokenForUpdate(
      client,
      hashToken(refreshToken),
    );

    if (!row) {
      await client.query('ROLLBACK');
      return { kind: 'refresh_invalid' };
    }

    if (row.used_at) {
      await authRepository.revokeInTransaction(client, row.session_id);
      await client.query('COMMIT');
      return { kind: 'refresh_reused' };
    }

    const expired =
      new Date(row.token_expires_at) <= new Date() ||
      new Date(row.session_expires_at) <= new Date();
    const phoneVerified = row.mfa_verified_at
      ? true
      : Boolean(
          (
            await usersModule.getPhoneVerificationStatus(row.user_id, {
              tx: client,
            })
          )?.phone_verified_at,
        );

    if (row.revoked_at || expired || !phoneVerified) {
      await client.query('ROLLBACK');
      return { kind: 'refresh_invalid' };
    }

    userId = row.user_id;
    sessionId = row.session_id;
    mfaVerifiedAt = row.mfa_verified_at;
    replacementToken = createOpaqueToken();
    await authRepository.markRefreshTokenUsed(client, row.token_id);
    await authRepository.storeRefreshToken(
      client,
      sessionId,
      hashToken(replacementToken),
      row.session_expires_at,
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return {
    kind: 'refreshed',
    accessToken: issueAccessToken(userId, sessionId, Boolean(mfaVerifiedAt)),
    expiresIn: ACCESS_TOKEN_SECONDS,
    refreshToken: replacementToken,
  };
}

async function logoutSession(sessionId) {
  await authRepository.revoke(sessionId);
}

/**
 * Initiates SMS OTP password reset without revealing account existence.
 */
async function forgotPassword({ email }) {
  const client = await pool.connect();
  let user;
  let challenge;

  try {
    await client.query('BEGIN');
    user = await usersModule.findPasswordResetCandidateByEmail(client, email);
    if (user) {
      challenge = await phoneOtpService.createPendingChallenge(client, {
        userId: user.id,
        purpose: PASSWORD_RESET_PURPOSE,
        phone: user.phone,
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
    await phoneOtpService.deliverOtpChallenge(challenge, user.phone);
  }
  return { kind: 'sent' };
}

/**
 * Validates a password-reset OTP, updates the password hash, and revokes active sessions.
 */
async function resetPassword({ email, code, newPassword }) {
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
      return { kind: 'invalid_otp' };
    }

    const verification = await phoneOtpService.validateOtpChallenge(client, {
      userId: user.id,
      purpose: PASSWORD_RESET_PURPOSE,
      phone: user.phone,
      code,
    });
    if (!verification.valid) {
      await client.query('COMMIT');
      return { kind: 'invalid_otp', code: verification.code };
    }

    await usersModule.updatePassword(client, user.id, passwordHash);
    await authRepository.revokeAllForUserInTransaction(client, user.id);
    await client.query('COMMIT');
    return { kind: 'reset' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function getDemoAccounts() {
  const { demoLogin: demoConfig } = getConfig();
  if (!demoConfig?.enabled) {
    return { enabled: false, accounts: [] };
  }
  return {
    enabled: true,
    accounts: [
      {
        role: 'student',
        label: 'Demo Student',
        email: demoConfig.studentEmail,
      },
      {
        role: 'shop_owner',
        label: 'Demo Print Shop',
        email: demoConfig.shopEmail,
      },
      { role: 'rider', label: 'Demo Rider', email: demoConfig.riderEmail },
    ],
  };
}

/**
 * Issues a gated sandbox session for non-staff demo accounts when ENABLE_DEMO_LOGIN=true.
 */
async function loginDemoAccount({ role, userAgent }) {
  const { demoLogin: demoConfig } = getConfig();
  if (!demoConfig?.enabled) {
    return { kind: 'demo_disabled' };
  }

  const roleMap = {
    student: demoConfig.studentEmail,
    shop_owner: demoConfig.shopEmail,
    rider: demoConfig.riderEmail,
  };
  const email = roleMap[role];
  if (!email) {
    return { kind: 'invalid_demo_role' };
  }

  const user = await usersModule.findCredentialsByEmail(email);
  if (!user || !user.phone_verified_at || user.roles?.includes('staff')) {
    return { kind: 'demo_unavailable' };
  }

  const { sessionId, refreshToken } = await createSessionWithToken({
    userId: user.id,
    userAgent,
    mfaVerifiedAt: null,
  });

  return {
    kind: 'authenticated',
    accessToken: issueAccessToken(user.id, sessionId, false),
    expiresIn: ACCESS_TOKEN_SECONDS,
    refreshToken,
    user: formatAuthUser(user),
  };
}

function revokeAllSessionsForUserInTransaction(client, userId) {
  return authRepository.revokeAllForUserInTransaction(client, userId);
}

module.exports = {
  SESSION_MILLISECONDS,
  forgotPassword,
  getDemoAccounts,
  login,
  loginDemoAccount,
  logoutSession,
  refreshSession,
  register,
  resendPhoneVerification,
  resetPassword,
  revokeAllSessionsForUserInTransaction,
  verifyPhone,
};
