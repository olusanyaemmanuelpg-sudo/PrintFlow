const { pool } = require('../database/pool');

async function createWithRefreshToken(
  client,
  {
    sessionId,
    userId,
    expiresAt,
    userAgent,
    refreshTokenHash,
    mfaVerifiedAt = null,
  },
) {
  await client.query(
    `INSERT INTO auth_sessions (
       id, user_id, expires_at, user_agent, mfa_verified_at
     ) VALUES ($1, $2, $3, $4, $5)`,
    [sessionId, userId, expiresAt, userAgent, mfaVerifiedAt],
  );
  await storeRefreshToken(client, sessionId, refreshTokenHash, expiresAt);
}

async function findRefreshTokenForUpdate(client, tokenHash) {
  const result = await client.query(
    `SELECT rt.id AS token_id, rt.expires_at AS token_expires_at, rt.used_at,
            s.id AS session_id, s.user_id, s.expires_at AS session_expires_at,
            s.revoked_at, s.mfa_verified_at, u.phone_verified_at
       FROM refresh_tokens rt
       JOIN auth_sessions s ON s.id = rt.session_id
       JOIN users u ON u.id = s.user_id
      WHERE rt.token_hash = $1
      FOR UPDATE OF rt, s`,
    [tokenHash],
  );
  return result.rows[0] || null;
}

async function markRefreshTokenUsed(client, tokenId) {
  await client.query(
    'UPDATE refresh_tokens SET used_at = now() WHERE id = $1',
    [tokenId],
  );
}

async function storeRefreshToken(client, sessionId, tokenHash, expiresAt) {
  await client.query(
    `INSERT INTO refresh_tokens (session_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [sessionId, tokenHash, expiresAt],
  );
}

async function revokeInTransaction(client, sessionId) {
  await client.query(
    'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1',
    [sessionId],
  );
}

async function revokeAllForUserInTransaction(client, userId) {
  await client.query(
    `UPDATE auth_sessions
        SET revoked_at = COALESCE(revoked_at, now())
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
}

async function revoke(sessionId) {
  await pool.query(
    `UPDATE auth_sessions
        SET revoked_at = COALESCE(revoked_at, now())
      WHERE id = $1`,
    [sessionId],
  );
}

module.exports = {
  createWithRefreshToken,
  findRefreshTokenForUpdate,
  markRefreshTokenUsed,
  revoke,
  revokeAllForUserInTransaction,
  revokeInTransaction,
  storeRefreshToken,
};
