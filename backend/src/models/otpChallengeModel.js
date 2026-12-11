const OTP_COOLDOWN_SECONDS = 60;
const OTP_MAX_PER_HOUR = 5;

async function create(client, { userId, purpose, phone, codeHash }) {
  await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);

  const recent = await client.query(
    `SELECT created_at
       FROM otp_challenges
      WHERE phone = $1
        AND created_at > now() - interval '1 hour'
      ORDER BY created_at DESC
      LIMIT $2`,
    [phone, OTP_MAX_PER_HOUR],
  );

  if (
    recent.rowCount >= OTP_MAX_PER_HOUR ||
    (recent.rows[0] &&
      Date.now() - new Date(recent.rows[0].created_at).getTime() <
        OTP_COOLDOWN_SECONDS * 1000)
  ) {
    const error = new Error('Please wait before requesting another code.');
    error.code = 'OTP_RATE_LIMITED';
    throw error;
  }

  await client.query(
    `UPDATE otp_challenges
        SET consumed_at = now()
      WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [userId, purpose],
  );
  const result = await client.query(
    `INSERT INTO otp_challenges (user_id, purpose, phone, code_hash, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '10 minutes')
     RETURNING id`,
    [userId, purpose, phone, codeHash],
  );
  return result.rows[0];
}

async function findActiveForUpdate(client, { userId, purpose, phone }) {
  const result = await client.query(
    `SELECT id, user_id, code_hash
       FROM otp_challenges
      WHERE user_id = $1 AND purpose = $2 AND phone = $3
        AND consumed_at IS NULL AND expires_at > now()
        AND attempts < 5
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
      WHERE id = $1`,
    [challengeId],
  );
}

async function consume(client, challengeId) {
  await client.query(
    'UPDATE otp_challenges SET consumed_at = now() WHERE id = $1',
    [challengeId],
  );
}

module.exports = {
  consume,
  create,
  findActiveForUpdate,
  incrementAttempts,
};
