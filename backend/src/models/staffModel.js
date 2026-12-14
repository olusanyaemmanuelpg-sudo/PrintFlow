const { pool } = require('../database/pool');

async function findMembership(userId, client = pool) {
  const result = await client.query(
    `SELECT staff_role, granted_at
     FROM staff_memberships
     WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0] || null;
}

async function revokePendingInvitationsForEmail(client, email) {
  await client.query(
    `UPDATE staff_invitations
     SET revoked_at = now()
     WHERE lower(email) = $1
       AND redeemed_at IS NULL
       AND revoked_at IS NULL`,
    [email],
  );
}

async function findUserForInvitation(client, email) {
  const result = await client.query(
    `SELECT id, email
     FROM users
     WHERE lower(email) = $1
     FOR UPDATE`,
    [email],
  );
  return result.rows[0] || null;
}

async function findStaffForRecovery(client, email) {
  const result = await client.query(
    `SELECT u.id, u.email, sm.staff_role
     FROM users u
     JOIN staff_memberships sm ON sm.user_id = u.id
     WHERE lower(u.email) = $1
     FOR UPDATE OF u, sm`,
    [email],
  );
  return result.rows[0] || null;
}

async function insertInvitation(
  client,
  { invitedUserId, email, staffRole, tokenHash, inviterId },
) {
  const result = await client.query(
    `INSERT INTO staff_invitations (
       invited_user_id, email, staff_role, token_hash, invited_by, expires_at
     )
     VALUES ($1, $2, $3, $4, $5, now() + interval '72 hours')
     RETURNING id, invited_user_id, email, staff_role, expires_at`,
    [invitedUserId, email, staffRole, tokenHash, inviterId],
  );
  return result.rows[0];
}

async function findInvitationForUpdate(client, tokenHash) {
  const result = await client.query(
    `SELECT id, invited_user_id, email, staff_role, invited_by
     FROM staff_invitations
     WHERE token_hash = $1
       AND redeemed_at IS NULL
       AND revoked_at IS NULL
       AND expires_at > now()
     FOR UPDATE`,
    [tokenHash],
  );
  return result.rows[0] || null;
}

async function createStaffMembership(
  client,
  { userId, staffRole, grantedBy },
) {
  await client.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE name = 'staff'
     ON CONFLICT DO NOTHING`,
    [userId],
  );
  await client.query(
    `INSERT INTO staff_memberships (user_id, staff_role, granted_by)
     VALUES ($1, $2, $3)`,
    [userId, staffRole, grantedBy],
  );
}

async function markInvitationRedeemed(client, invitationId) {
  await client.query(
    `UPDATE staff_invitations
     SET redeemed_at = now()
     WHERE id = $1`,
    [invitationId],
  );
}

async function recordInvitationCreated(
  client,
  { actorUserId, invitationId, staffRole },
) {
  await client.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id, metadata
     )
     VALUES ($1, 'staff.invitation.created', 'staff_invitation', $2, $3)`,
    [actorUserId, invitationId, { staff_role: staffRole }],
  );
}

async function recordInvitationAcceptance(
  client,
  { actorUserId, invitationId, staffRole },
) {
  await client.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id, metadata
     )
     VALUES ($1, 'staff.invitation.accepted', 'staff_invitation', $2, $3)`,
    [actorUserId, invitationId, { staff_role: staffRole }],
  );
}

async function recordMfaReset(client, { actorUserId, targetUserId }) {
  await client.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id
     )
     VALUES ($1, 'staff.mfa.reset', 'user', $2)`,
    [actorUserId, targetUserId],
  );
}

module.exports = {
  createStaffMembership,
  findInvitationForUpdate,
  findMembership,
  findStaffForRecovery,
  findUserForInvitation,
  insertInvitation,
  markInvitationRedeemed,
  recordInvitationAcceptance,
  recordInvitationCreated,
  recordMfaReset,
  revokePendingInvitationsForEmail,
};
