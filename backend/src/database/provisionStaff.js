require('dotenv').config();

const bcrypt = require('bcrypt');
const { pool } = require('./pool');
const { normalizeEmail, validatePassword } = require('../auth/validation');
const staffMfaModel = require('../models/staffMfaModel');
const {
  createProvisioningUri,
  createSecret,
  encryptSecret,
} = require('../services/staffMfaService');

const BCRYPT_ROUNDS = 12;

async function provisionStaff() {
  const fullName = process.env.STAFF_FULL_NAME?.trim() || '';
  const email = normalizeEmail(process.env.STAFF_EMAIL);
  const password = process.env.STAFF_PASSWORD;

  if (fullName.length < 2 || fullName.length > 120) {
    throw new Error('STAFF_FULL_NAME must be between 2 and 120 characters');
  }
  if (!email) throw new Error('STAFF_EMAIL must be a valid email address');
  const passwordError = validatePassword(password);
  if (passwordError) throw new Error(`STAFF_PASSWORD: ${passwordError}`);

  const secret = createSecret();
  const secretCiphertext = encryptSecret(secret);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const user = await client.query(
      `INSERT INTO users (full_name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [fullName, email, passwordHash],
    );
    const userId = user.rows[0].id;
    const role = await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE name = 'staff'
       RETURNING user_id`,
      [userId],
    );
    if (!role.rowCount) {
      throw new Error('The staff role is missing; apply database migrations first');
    }

    await client.query(
      `INSERT INTO staff_memberships (user_id, staff_role)
       VALUES ($1, 'administrator')
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    await staffMfaModel.createFactor(client, userId, secretCiphertext);
    await client.query('COMMIT');
    console.log(`Provisioned staff account ${email}.`);
    console.log(
      'Authenticator enrollment URI (deliver securely):',
      createProvisioningUri(email, secret),
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

provisionStaff()
  .catch((error) => {
    console.error('Staff provisioning failed:', error.code || error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
