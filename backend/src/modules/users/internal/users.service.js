const { pool } = require('../../../database/pool');
const usersRepository = require('./users.repository');
const otpModule = require('../../otp');

const PHONE_CHANGE_PURPOSE = 'phone_change';

/**
 * Formats a user row and role list into the public API user profile shape.
 */
function toUserProfile(user, roles = []) {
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

/**
 * Updates the authenticated user's profile and queues phone-change OTP delivery when needed.
 */
async function updateProfile({ userId, fullName, phone }) {
  const client = await pool.connect();
  let updatedUser;
  let challenge;

  try {
    await client.query('BEGIN');
    const account = await usersRepository.findAccountForUpdate(client, userId);
    if (!account) {
      await client.query('ROLLBACK');
      return { kind: 'not_found' };
    }

    if (
      phone &&
      phone !== account.phone &&
      (await usersRepository.phoneIsInUse(client, phone, account.id))
    ) {
      await client.query('ROLLBACK');
      return { kind: 'phone_in_use' };
    }

    updatedUser = account;
    if (fullName) {
      updatedUser = await usersRepository.updateFullName(
        client,
        account.id,
        fullName,
      );
    }
    if (phone && phone !== account.phone) {
      updatedUser = await usersRepository.setPendingPhone(
        client,
        account.id,
        phone,
      );
      challenge = await otpModule.createPendingChallenge(client, {
        userId: account.id,
        purpose: PHONE_CHANGE_PURPOSE,
        phone,
      });
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return { kind: 'phone_in_use' };
    }
    throw error;
  } finally {
    client.release();
  }

  if (challenge) {
    await otpModule.deliverOtpChallenge(challenge, phone);
  }

  return {
    kind: 'updated',
    user: updatedUser,
    phoneVerificationRequired: Boolean(challenge),
  };
}

/**
 * Verifies a pending phone number change with a one-time SMS OTP inside a transaction.
 */
async function verifyPendingPhone({ userId, code }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const account = await usersRepository.findAccountForUpdate(client, userId);
    if (!account?.pending_phone) {
      await client.query('COMMIT');
      return { kind: 'no_phone_change_pending' };
    }

    const verification = await otpModule.validateOtpChallenge(client, {
      userId: account.id,
      purpose: PHONE_CHANGE_PURPOSE,
      phone: account.pending_phone,
      code,
    });
    if (!verification.valid) {
      await client.query('COMMIT');
      return { kind: 'invalid_otp', code: verification.code };
    }

    const updatedUser = await usersRepository.updateVerifiedPhone(
      client,
      account.id,
      account.pending_phone,
    );
    await client.query('COMMIT');
    return { kind: 'verified', user: updatedUser };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return { kind: 'phone_in_use' };
    }
    throw error;
  } finally {
    client.release();
  }
}

function findAuthenticatedUser(sessionId, userId) {
  return usersRepository.findAuthenticatedUser(sessionId, userId);
}

function listUsersForStaff(filters) {
  return usersRepository.listUsersForStaff(filters);
}

function createOrFindPending(client, payload) {
  return usersRepository.createOrFindPending(client, payload);
}

function findCredentialsByEmail(email) {
  return usersRepository.findCredentialsByEmail(email);
}

function findByEmailForUpdate(client, email) {
  return usersRepository.findByEmailForUpdate(client, email);
}

function lockUserForUpdate(client, userId) {
  return usersRepository.lockUserForUpdate(client, userId);
}

function findByPhoneForUpdate(client, phone) {
  return usersRepository.findByPhoneForUpdate(client, phone);
}

function findPasswordResetCandidateByEmail(client, email) {
  return usersRepository.findPasswordResetCandidateByEmail(client, email);
}

function markPhoneVerified(client, userId, phone) {
  return usersRepository.markPhoneVerified(client, userId, phone);
}

function getPhoneVerificationStatus(userId, { tx } = {}) {
  return usersRepository.findPhoneVerificationById(tx || pool, userId);
}

function getContactById(userId, { tx } = {}) {
  return usersRepository.findContactById(tx || pool, userId);
}

function hasRole(userId, roleName, { tx } = {}) {
  return usersRepository.hasRole(tx || pool, userId, roleName);
}

function grantRole(client, userId, roleName) {
  return usersRepository.grantRole(client, userId, roleName);
}

function updatePassword(client, userId, passwordHash) {
  return usersRepository.updatePassword(client, userId, passwordHash);
}

module.exports = {
  createOrFindPending,
  findAuthenticatedUser,
  findByEmailForUpdate,
  findByPhoneForUpdate,
  findCredentialsByEmail,
  findPasswordResetCandidateByEmail,
  getContactById,
  getPhoneVerificationStatus,
  grantRole,
  hasRole,
  listUsersForStaff,
  lockUserForUpdate,
  markPhoneVerified,
  toUserProfile,
  updatePassword,
  updateProfile,
  verifyPendingPhone,
};
