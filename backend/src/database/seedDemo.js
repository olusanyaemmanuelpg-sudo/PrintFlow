require('dotenv').config();

const bcrypt = require('bcrypt');
const { pool } = require('./pool');
const {
  normalizeEmail,
  normalizeMatricNumber,
  normalizeNigerianPhone,
  validatePassword,
} = require('../shared/validation');

const BCRYPT_ROUNDS = 12;

async function ensureUserWithRole(
  client,
  { fullName, email, phone, matricNumber, passwordHash, roles },
) {
  const existing = await client.query(
    'SELECT id FROM users WHERE email = $1 FOR UPDATE',
    [email],
  );
  let userId;
  if (existing.rowCount) {
    userId = existing.rows[0].id;
    await client.query(
      `UPDATE users
       SET full_name = COALESCE(NULLIF(full_name, ''), $2),
           phone = COALESCE(phone, $3),
           matric_number = COALESCE(matric_number, $4),
           phone_verified_at = COALESCE(phone_verified_at, now()),
           password_hash = $5,
           updated_at = now()
       WHERE id = $1`,
      [userId, fullName, phone, matricNumber, passwordHash],
    );
  } else {
    const inserted = await client.query(
      `INSERT INTO users (
         full_name, email, phone, matric_number, password_hash, phone_verified_at
       )
       VALUES ($1, $2, $3, $4, $5, now())
       RETURNING id`,
      [fullName, email, phone, matricNumber, passwordHash],
    );
    userId = inserted.rows[0].id;
  }

  await client.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, r.id
     FROM roles r
     WHERE r.name = ANY($2::text[])
     ON CONFLICT (user_id, role_id) DO NOTHING`,
    [userId, roles],
  );
  return userId;
}

async function seedDemo() {
  const password = process.env.DEMO_PASSWORD;
  const passwordError = validatePassword(password);
  if (passwordError) {
    throw new Error(`DEMO_PASSWORD: ${passwordError}`);
  }

  const studentEmail = normalizeEmail(
    process.env.DEMO_STUDENT_EMAIL || 'student.demo@student.oauife.edu.ng',
  );
  const shopEmail = normalizeEmail(
    process.env.DEMO_SHOP_EMAIL || 'shop.demo@printflow.ng',
  );
  const riderEmail = normalizeEmail(
    process.env.DEMO_RIDER_EMAIL || 'rider.demo@student.oauife.edu.ng',
  );
  const studentPhone = normalizeNigerianPhone(
    process.env.DEMO_STUDENT_PHONE || '08030000001',
  );
  const shopPhone = normalizeNigerianPhone(
    process.env.DEMO_SHOP_PHONE || '08030000002',
  );
  const riderPhone = normalizeNigerianPhone(
    process.env.DEMO_RIDER_PHONE || '08030000003',
  );
  const studentMatric = normalizeMatricNumber(
    process.env.DEMO_STUDENT_MATRIC || 'CSC/2023/101',
  );
  const riderMatric = normalizeMatricNumber(
    process.env.DEMO_RIDER_MATRIC || 'EEG/2023/102',
  );
  const shopName = (process.env.DEMO_SHOP_NAME || 'SUB Demo Print Hub').trim();

  if (!studentEmail || !shopEmail || !riderEmail) {
    throw new Error('Demo account emails must be valid email addresses.');
  }
  if (!studentPhone || !shopPhone || !riderPhone) {
    throw new Error('Demo account phones must be valid 11-digit Nigerian numbers.');
  }
  if (!studentMatric || !riderMatric) {
    throw new Error('Demo matric numbers must match ABC/2023/110.');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await ensureUserWithRole(client, {
      fullName: process.env.DEMO_STUDENT_NAME?.trim() || 'Demo Student',
      email: studentEmail,
      phone: studentPhone,
      matricNumber: studentMatric,
      passwordHash,
      roles: ['student'],
    });

    const shopOwnerId = await ensureUserWithRole(client, {
      fullName: process.env.DEMO_SHOP_OWNER_NAME?.trim() || 'Demo Shop Owner',
      email: shopEmail,
      phone: shopPhone,
      matricNumber: null,
      passwordHash,
      roles: ['student', 'shop_owner'],
    });

    const existingShop = await client.query(
      'SELECT id FROM shops WHERE owner_user_id = $1 ORDER BY created_at LIMIT 1',
      [shopOwnerId],
    );
    let shopId;
    if (existingShop.rowCount) {
      shopId = existingShop.rows[0].id;
      await client.query(
        `UPDATE shops
         SET approval_status = 'approved',
             availability_status = 'online',
             updated_at = now()
         WHERE id = $1`,
        [shopId],
      );
    } else {
      const insertedShop = await client.query(
        `INSERT INTO shops (
           owner_user_id, name, address, phone, approval_status, availability_status
         )
         VALUES ($1, $2, 'Student Union Building, OAU', '08030000002', 'approved', 'online')
         RETURNING id`,
        [shopOwnerId, shopName],
      );
      shopId = insertedShop.rows[0].id;
    }

    const priceExists = await client.query(
      'SELECT 1 FROM shop_prices WHERE shop_id = $1 LIMIT 1',
      [shopId],
    );
    if (!priceExists.rowCount) {
      await client.query(
        `INSERT INTO shop_prices (
           shop_id, version, black_white_per_page_kobo, colour_per_page_kobo,
           spiral_per_copy_kobo, hardcover_per_copy_kobo, updated_by
         )
         VALUES ($1, 1, 5000, 15000, 30000, 120000, $2)`,
        [shopId, shopOwnerId],
      );
    }
    await client.query(
      `INSERT INTO shop_ledger_accounts (shop_id)
       VALUES ($1) ON CONFLICT (shop_id) DO NOTHING`,
      [shopId],
    );

    const riderId = await ensureUserWithRole(client, {
      fullName: process.env.DEMO_RIDER_NAME?.trim() || 'Demo Campus Rider',
      email: riderEmail,
      phone: riderPhone,
      matricNumber: riderMatric,
      passwordHash,
      roles: ['student', 'rider'],
    });
    await client.query(
      `INSERT INTO rider_profiles (rider_user_id, availability_status)
       VALUES ($1, 'online')
       ON CONFLICT (rider_user_id) DO UPDATE SET availability_status = 'online', updated_at = now()`,
      [riderId],
    );
    await client.query(
      `INSERT INTO rider_ledger_accounts (rider_user_id)
       VALUES ($1) ON CONFLICT (rider_user_id) DO NOTHING`,
      [riderId],
    );

    await client.query('COMMIT');
    console.log(`Verified demo accounts ready:
- Student: ${studentEmail}
- Shop owner (${shopName}): ${shopEmail}
- Rider: ${riderEmail}`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

seedDemo()
  .catch((error) => {
    console.error('Demo seeding failed:', error.code || error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
