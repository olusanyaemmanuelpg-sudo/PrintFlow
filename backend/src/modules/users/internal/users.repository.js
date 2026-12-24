const { pool } = require('../../../database/pool');

async function createOrFindPending(
  client,
  { fullName, email, phone, matricNumber, passwordHash },
) {
  const inserted = await client.query(
    `INSERT INTO users
       (full_name, email, phone, matric_number, password_hash)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING id, phone, phone_verified_at`,
    [fullName, email, phone, matricNumber, passwordHash],
  );

  if (inserted.rowCount) {
    const user = inserted.rows[0];
    await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE name = 'student'
       ON CONFLICT DO NOTHING`,
      [user.id],
    );
    return user;
  }

  const existing = await client.query(
    `SELECT id, phone, phone_verified_at
       FROM users
      WHERE email = $1 AND phone = $2 AND matric_number = $3
      FOR UPDATE`,
    [email, phone, matricNumber],
  );
  return existing.rows[0] || null;
}

async function findCredentialsByEmail(email) {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.matric_number,
            u.password_hash,
            u.phone_verified_at,
            COALESCE(
              array_agg(r.name) FILTER (WHERE r.name IS NOT NULL),
              '{}'
            ) AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE u.email = $1
      GROUP BY u.id`,
    [email],
  );
  return result.rows[0] || null;
}

async function listUsersForStaff({ search, role, limit, offset }) {
  const searchPattern = search
    ? `%${search.replace(/[\\%_]/g, '\\$&')}%`
    : null;
  const filterValues = [searchPattern, role];
  const [usersResult, countResult] = await Promise.all([
    pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.matric_number,
              u.phone_verified_at, u.created_at,
              COALESCE(
                array_agg(DISTINCT r.name ORDER BY r.name)
                  FILTER (WHERE r.name IS NOT NULL),
                '{}'
              ) AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE ($1::text IS NULL OR
              u.full_name ILIKE $1 ESCAPE '\\' OR
              u.email ILIKE $1 ESCAPE '\\' OR
              COALESCE(u.phone, '') ILIKE $1 ESCAPE '\\' OR
              COALESCE(u.matric_number, '') ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR EXISTS (
           SELECT 1
           FROM user_roles filtered_ur
           JOIN roles filtered_role ON filtered_role.id = filtered_ur.role_id
           WHERE filtered_ur.user_id = u.id AND filtered_role.name = $2
         ))
       GROUP BY u.id
       ORDER BY u.created_at DESC, u.id
       LIMIT $3 OFFSET $4`,
      [...filterValues, limit, offset],
    ),
    pool.query(
      `SELECT count(*)::int AS total
       FROM users u
       WHERE ($1::text IS NULL OR
              u.full_name ILIKE $1 ESCAPE '\\' OR
              u.email ILIKE $1 ESCAPE '\\' OR
              COALESCE(u.phone, '') ILIKE $1 ESCAPE '\\' OR
              COALESCE(u.matric_number, '') ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR EXISTS (
           SELECT 1
           FROM user_roles filtered_ur
           JOIN roles filtered_role ON filtered_role.id = filtered_ur.role_id
           WHERE filtered_ur.user_id = u.id AND filtered_role.name = $2
         ))`,
      filterValues,
    ),
  ]);
  return {
    users: usersResult.rows,
    total: countResult.rows[0].total,
  };
}

async function findByEmailForUpdate(client, email) {
  const result = await client.query(
    `SELECT id, email
     FROM users
     WHERE lower(email) = $1
     FOR UPDATE`,
    [email],
  );
  return result.rows[0] || null;
}

async function lockUserForUpdate(client, userId) {
  await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
}

async function findByPhoneForUpdate(client, phone) {
  const result = await client.query(
    `SELECT id, phone, phone_verified_at
       FROM users
      WHERE phone = $1
      FOR UPDATE`,
    [phone],
  );
  return result.rows[0] || null;
}

async function findPasswordResetCandidateByEmail(client, email) {
  const result = await client.query(
    `SELECT id, phone, phone_verified_at
       FROM users
      WHERE email = $1 AND phone_verified_at IS NOT NULL
      FOR UPDATE`,
    [email],
  );
  return result.rows[0] || null;
}

// TODO(auth-module): split session validation (auth_sessions) into auth module once auth is modularized.
async function findAuthenticatedUser(sessionId, userId) {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.matric_number,
            u.phone_verified_at,
            u.pending_phone, u.created_at,
            COALESCE(array_agg(r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE s.id = $1 AND s.user_id = $2
        AND s.revoked_at IS NULL AND s.expires_at > now()
      GROUP BY u.id`,
    [sessionId, userId],
  );
  return result.rows[0] || null;
}

async function findAccountForUpdate(client, userId) {
  const result = await client.query(
    `SELECT id, full_name, email, phone, matric_number, phone_verified_at,
            pending_phone
       FROM users WHERE id = $1 FOR UPDATE`,
    [userId],
  );
  return result.rows[0] || null;
}

async function phoneIsInUse(client, phone, excludingUserId) {
  const result = await client.query(
    `SELECT 1 FROM users
      WHERE id <> $2 AND (phone = $1 OR pending_phone = $1)
      LIMIT 1`,
    [phone, excludingUserId],
  );
  return result.rowCount > 0;
}

async function updateFullName(client, userId, fullName) {
  const result = await client.query(
    `UPDATE users SET full_name = $2, updated_at = now()
      WHERE id = $1
      RETURNING id, full_name, email, phone, matric_number, phone_verified_at,
                pending_phone`,
    [userId, fullName],
  );
  return result.rows[0] || null;
}

async function updateVerifiedPhone(client, userId, phone) {
  const result = await client.query(
    `UPDATE users
        SET phone = $2,
            phone_verified_at = now(),
            pending_phone = NULL,
            updated_at = now()
      WHERE id = $1
      RETURNING id, full_name, email, phone, matric_number, phone_verified_at,
                pending_phone`,
    [userId, phone],
  );
  return result.rows[0] || null;
}

async function setPendingPhone(client, userId, phone) {
  const result = await client.query(
    `UPDATE users
        SET pending_phone = $2, updated_at = now()
      WHERE id = $1
      RETURNING id, full_name, email, phone, matric_number, phone_verified_at,
                pending_phone`,
    [userId, phone],
  );
  return result.rows[0] || null;
}

async function markPhoneVerified(client, userId, phone) {
  const result = await client.query(
    `UPDATE users
        SET phone_verified_at = COALESCE(phone_verified_at, now()),
            updated_at = now()
      WHERE id = $1 AND phone = $2
      RETURNING id, phone, phone_verified_at`,
    [userId, phone],
  );
  return result.rows[0] || null;
}

async function findPhoneVerificationById(queryable, userId) {
  const result = await queryable.query(
    'SELECT phone_verified_at FROM users WHERE id = $1',
    [userId],
  );
  return result.rows[0] || null;
}

async function findContactById(queryable, userId) {
  const result = await queryable.query(
    'SELECT id, full_name, email, phone FROM users WHERE id = $1',
    [userId],
  );
  return result.rows[0] || null;
}

async function hasRole(queryable, userId, roleName) {
  const result = await queryable.query(
    `SELECT 1
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = $1 AND r.name = $2
     LIMIT 1`,
    [userId, roleName],
  );
  return Boolean(result.rows[0]);
}

async function grantRole(client, userId, roleName) {
  await client.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE name = $2
     ON CONFLICT (user_id, role_id) DO NOTHING`,
    [userId, roleName],
  );
}

async function updatePassword(client, userId, passwordHash) {
  await client.query(
    'UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1',
    [userId, passwordHash],
  );
}

module.exports = {
  createOrFindPending,
  findAccountForUpdate,
  findAuthenticatedUser,
  findByEmailForUpdate,
  findByPhoneForUpdate,
  listUsersForStaff,
  lockUserForUpdate,
  markPhoneVerified,
  phoneIsInUse,
  findContactById,
  findCredentialsByEmail,
  findPasswordResetCandidateByEmail,
  findPhoneVerificationById,
  grantRole,
  hasRole,
  setPendingPhone,
  updateFullName,
  updatePassword,
  updateVerifiedPhone,
};
