const COOLDOWN_SECONDS = 60;
const MAX_SENDS_PER_HOUR = 5;

async function createPending(client, { userId, purpose, phone }) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [phone]);

  const recent = await client.query(
    `SELECT created_at
       FROM otp_challenges
      WHERE phone = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [phone],
  );
  if (recent.rowCount) {
    const elapsedSeconds =
      (Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000;
    if (elapsedSeconds < COOLDOWN_SECONDS) {
      const error = new Error('OTP_RATE_LIMITED');
      error.code = 'OTP_RATE_LIMITED';
      error.retryAfterSeconds = Math.ceil(COOLDOWN_SECONDS - elapsedSeconds);
      throw error;
    }
  }

  const sends = await client.query(
    `SELECT count(*)::int AS count
       FROM otp_challenges
      WHERE phone = $1 AND created_at > now() - interval '1 hour'`,
    [phone],
  );
  if (sends.rows[0].count >= MAX_SENDS_PER_HOUR) {
    const error = new Error('OTP_RATE_LIMITED');
    error.code = 'OTP_RATE_LIMITED';
    error.retryAfterSeconds = 3600;
    throw error;
  }

  await client.query(
    `UPDATE otp_challenges
        SET consumed_at = now()
      WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [userId, purpose],
  );

  const result = await client.query(
    `INSERT INTO otp_challenges (user_id, purpose, phone, expires_at)
     VALUES ($1, $2, $3, now() + interval '10 minutes')
     RETURNING id`,
    [userId, purpose, phone],
  );
  return result.rows[0];
}

async function storeProviderVerification(
  queryable,
  challengeId,
  verificationId,
  timeoutSeconds,
) {
  const result = await queryable.query(
    `UPDATE otp_challenges
        SET provider_verification_id = $2,
            expires_at = now() + ($3::int * interval '1 second')
      WHERE id = $1 AND consumed_at IS NULL
      RETURNING id`,
    [challengeId, verificationId, timeoutSeconds],
  );
  if (!result.rowCount) {
    const error = new Error('OTP_CHALLENGE_NOT_FOUND');
    error.code = 'OTP_CHALLENGE_NOT_FOUND';
    throw error;
  }
}

async function findActiveForUpdate(client, { userId, purpose, phone }) {
  const result = await client.query(
    `SELECT id, provider_verification_id, attempts
       FROM otp_challenges
      WHERE user_id = $1 AND purpose = $2 AND phone = $3
        AND consumed_at IS NULL AND expires_at > now()
        AND provider_verification_id IS NOT NULL AND attempts < 5
      ORDER BY created_at DESC
      LIMIT 1
      FOR UPDATE`,
    [userId, purpose, phone],
  );
  return result.rows[0] || null;
}

async function incrementAttempts(client, challengeId) {
  await client.query(
    `UPDATE otp_challenges
        SET attempts = attempts + 1,
            consumed_at = CASE WHEN attempts + 1 >= 5 THEN now() ELSE consumed_at END
      WHERE id = $1 AND consumed_at IS NULL`,
    [challengeId],
  );
}

async function consume(queryable, challengeId) {
  await queryable.query(
    `UPDATE otp_challenges
        SET consumed_at = COALESCE(consumed_at, now())
      WHERE id = $1`,
    [challengeId],
  );
}

module.exports = {
  consume,
  createPending,
  findActiveForUpdate,
  incrementAttempts,
  storeProviderVerification,
};
