const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const authModule = require('../modules/auth');
const staffModel = require('../models/staffModel');

const STAFF_ROLES = new Set(['administrator', 'reviewer', 'support']);

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function createInvitation({ email, staffRole, inviterId }) {
  if (!STAFF_ROLES.has(staffRole)) {
    const error = new Error('Unsupported staff role.');
    error.code = 'INVALID_STAFF_ROLE';
    throw error;
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invitedUser = await staffModel.findUserForInvitation(client, email);
    if (!invitedUser) {
      await client.query('ROLLBACK');
      return { kind: 'user_not_found' };
    }
    if (await staffModel.findMembership(invitedUser.id, client)) {
      await client.query('ROLLBACK');
      return { kind: 'already_staff' };
    }
    await staffModel.revokePendingInvitationsForEmail(client, email);
    const invitation = await staffModel.insertInvitation(client, {
      invitedUserId: invitedUser.id,
      email: invitedUser.email,
      staffRole,
      tokenHash: hashToken(token),
      inviterId,
    });
    await staffModel.recordInvitationCreated(client, {
      actorUserId: inviterId,
      invitationId: invitation.id,
      staffRole,
    });
    await client.query('COMMIT');
    return { ...invitation, token };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function acceptInvitation({ token, userId, email }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invitation = await staffModel.findInvitationForUpdate(
      client,
      hashToken(token),
    );
    if (!invitation || invitation.invited_user_id !== userId) {
      await client.query('ROLLBACK');
      return { kind: 'invalid_invitation' };
    }

    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
      userId,
    ]);
    const existing = await staffModel.findMembership(userId, client);
    if (existing) {
      await client.query('ROLLBACK');
      return { kind: 'already_staff' };
    }

    await staffModel.createStaffMembership(client, {
      userId,
      staffRole: invitation.staff_role,
      grantedBy: invitation.invited_by,
    });
    const { provisioningUri } = await authModule.enrollMfaFactorInTransaction(
      client,
      { userId, email },
    );
    await authModule.revokeAllSessionsForUserInTransaction(client, userId);
    await staffModel.markInvitationRedeemed(client, invitation.id);
    await staffModel.recordInvitationAcceptance(client, {
      actorUserId: userId,
      invitationId: invitation.id,
      staffRole: invitation.staff_role,
    });
    await client.query('COMMIT');
    return {
      kind: 'accepted',
      staffRole: invitation.staff_role,
      provisioningUri,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function resetStaffMfa({ email, actorUserId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const target = await staffModel.findStaffForRecovery(client, email);
    if (!target) {
      await client.query('ROLLBACK');
      return { kind: 'staff_not_found' };
    }

    const { provisioningUri } = await authModule.enrollMfaFactorInTransaction(
      client,
      { userId: target.id, email: target.email, replaceExisting: true },
    );
    await authModule.revokeAllSessionsForUserInTransaction(client, target.id);
    await staffModel.recordMfaReset(client, {
      actorUserId,
      targetUserId: target.id,
    });
    await client.query('COMMIT');
    return {
      kind: 'reset',
      email: target.email,
      provisioningUri,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  acceptInvitation,
  createInvitation,
  resetStaffMfa,
};
