async function findFactorForUpdate(client, userId) {
  const result = await client.query(
    `SELECT secret_ciphertext, last_used_step, failed_attempts, locked_until
     FROM staff_mfa_factors
     WHERE user_id = $1 AND enabled_at IS NOT NULL
     FOR UPDATE`,
    [userId],
  );
  return result.rows[0] || null;
}

async function incrementFailures(client, userId) {
  await client.query(
    `UPDATE staff_mfa_factors
     SET failed_attempts = LEAST(failed_attempts + 1, 5),
         locked_until = CASE
           WHEN failed_attempts + 1 >= 5
             THEN now() + interval '15 minutes'
           ELSE locked_until
         END
     WHERE user_id = $1`,
    [userId],
  );
}

async function recordSuccessfulUse(client, userId, step) {
  await client.query(
    `UPDATE staff_mfa_factors
     SET last_used_step = $2, failed_attempts = 0, locked_until = NULL
     WHERE user_id = $1`,
    [userId, step],
  );
}

async function createFactor(client, userId, secretCiphertext) {
  await client.query(
    `INSERT INTO staff_mfa_factors (user_id, secret_ciphertext)
     VALUES ($1, $2)`,
    [userId, secretCiphertext],
  );
}

async function deleteFactorsForUser(client, userId) {
  await client.query('DELETE FROM staff_mfa_factors WHERE user_id = $1', [
    userId,
  ]);
}

module.exports = {
  createFactor,
  deleteFactorsForUser,
  findFactorForUpdate,
  incrementFailures,
  recordSuccessfulUse,
};
