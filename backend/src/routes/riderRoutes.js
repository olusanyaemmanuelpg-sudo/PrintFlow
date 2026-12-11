const crypto = require('node:crypto');
const { Router } = require('express');
const { authenticate } = require('../middleware/authenticate');
const { pool } = require('../database/pool');
const { encryptDeliveryCode } = require('../services/deliveryCodeEncryption');

const router = Router();

function requireRider(req, res, next) {
  if (!req.authUser.roles?.includes('rider')) {
    return res.status(403).json({ error: { code: 'RIDER_REQUIRED', message: 'Approved rider role required.' } });
  }
  return next();
}

router.get('/rider/offers', authenticate, requireRider, async (req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT j.id, j.order_id, j.status, j.pickup_address, j.destination,
             j.rider_payout_kobo, j.created_at
      FROM delivery_jobs j
      WHERE j.status = 'offered' AND j.rider_user_id IS NULL
      ORDER BY j.created_at
      LIMIT 100
    `);
    res.json({ offers: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/delivery-jobs/:jobId/claim', authenticate, requireRider, async (req, res, next) => {
  const key = req.get('idempotency-key');
  if (!key || key.length > 200) {
    return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'An Idempotency-Key header is required.' } });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT rider_user_id FROM delivery_jobs WHERE id = $1 AND claim_idempotency_key = $2',
      [req.params.jobId, key],
    );
    if (existing.rows[0]?.rider_user_id === req.authUser.id) {
      await client.query('COMMIT');
      return res.json({ delivery_job: { id: req.params.jobId, status: 'claimed' } });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const codeCiphertext = encryptDeliveryCode(code);
    const result = await client.query(
      `UPDATE delivery_jobs
       SET status = 'claimed', rider_user_id = $2,
           claim_idempotency_key = $3, claimed_at = now(),
           delivery_code_hash = $4,
           delivery_code_ciphertext = $5,
           delivery_code_expires_at = now() + interval '24 hours',
           failed_attempt_count = 0, version = version + 1
       WHERE id = $1 AND status = 'offered' AND rider_user_id IS NULL
       RETURNING id, status, claimed_at`,
      [req.params.jobId, req.authUser.id, key, codeHash, codeCiphertext],
    );
    await client.query('COMMIT');
    if (!result.rows[0]) {
      return res.status(409).json({ error: { code: 'JOB_CLAIM_CONFLICT', message: 'This job is no longer available.' } });
    }
    return res.status(200).json({ delivery_job: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }
});

async function requireAssignedJob(req, res, next) {
  const result = await pool.query(
    'SELECT id FROM delivery_jobs WHERE id = $1 AND rider_user_id = $2',
    [req.params.jobId, req.authUser.id],
  );
  if (!result.rows[0]) {
    return res.status(403).json({ error: { code: 'JOB_FORBIDDEN', message: 'This job is not assigned to you.' } });
  }
  return next();
}

router.post('/delivery-jobs/:jobId/pickup', authenticate, requireRider, requireAssignedJob, async (req, res, next) => {
  try {
    const result = await pool.query(
      `UPDATE delivery_jobs
       SET status = 'picked_up', picked_up_at = now(), version = version + 1
       WHERE id = $1 AND status = 'claimed'
       RETURNING id, status, picked_up_at`,
      [req.params.jobId],
    );
    if (!result.rows[0]) {
      return res.status(409).json({ error: { code: 'INVALID_JOB_STATE', message: 'The job cannot be marked picked up.' } });
    }
    res.json({ delivery_job: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.post('/delivery-jobs/:jobId/location', authenticate, requireRider, requireAssignedJob, async (req, res, next) => {
  const { latitude, longitude, accuracy } = req.body || {};
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return res.status(400).json({ error: { code: 'INVALID_LOCATION', message: 'Invalid coordinates.' } });
  }
  try {
    const active = await pool.query(
      `SELECT 1 FROM delivery_jobs
       WHERE id = $1 AND rider_user_id = $2
         AND status IN ('claimed', 'picked_up', 'delivering')`,
      [req.params.jobId, req.authUser.id],
    );
    if (!active.rows[0]) {
      return res.status(409).json({ error: { code: 'LOCATION_NOT_ALLOWED', message: 'Location updates are not allowed for this job.' } });
    }
    await pool.query(
      `INSERT INTO delivery_locations (job_id, rider_user_id, latitude, longitude, accuracy)
       VALUES ($1,$2,$3,$4,$5)`,
      [req.params.jobId, req.authUser.id, latitude, longitude,
       Number.isFinite(accuracy) ? accuracy : null],
    );
    await pool.query(
      `UPDATE delivery_jobs SET status = 'delivering', version = version + 1
       WHERE id = $1 AND status IN ('claimed', 'picked_up')`,
      [req.params.jobId],
    );
    res.status(201).json({ message: 'Location recorded.' });
  } catch (error) {
    next(error);
  }
});

router.post('/delivery-jobs/:jobId/complete', authenticate, requireRider, requireAssignedJob, async (req, res, next) => {
  const code = req.body?.code;
  if (!/^\d{6}$/.test(code || '')) {
    return res.status(400).json({ error: { code: 'INVALID_DELIVERY_CODE', message: 'A six-digit delivery code is required.' } });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const job = await client.query(
      `SELECT delivery_code_hash, delivery_code_expires_at, failed_attempt_count, status
       FROM delivery_jobs
       WHERE id = $1 AND rider_user_id = $2
       FOR UPDATE`,
      [req.params.jobId, req.authUser.id],
    );
    const row = job.rows[0];
    if (
      !row ||
      !['claimed', 'picked_up', 'delivering'].includes(row.status)
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: { code: 'JOB_NOT_ACTIVE', message: 'This delivery is not active.' } });
    }
    if (
      !row.delivery_code_hash ||
      !row.delivery_code_expires_at ||
      row.failed_attempt_count >= 5 ||
      new Date(row.delivery_code_expires_at) <= new Date()
    ) {
      await client.query('ROLLBACK');
      return res.status(423).json({ error: { code: 'DELIVERY_CODE_LOCKED', message: 'Delivery code verification is locked or expired.' } });
    }

    const suppliedHash = crypto.createHash('sha256').update(code).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(suppliedHash), Buffer.from(row.delivery_code_hash))) {
      await client.query(
        'UPDATE delivery_jobs SET failed_attempt_count = failed_attempt_count + 1 WHERE id = $1',
        [req.params.jobId],
      );
      await client.query('COMMIT');
      return res.status(400).json({ error: { code: 'INVALID_DELIVERY_CODE', message: 'Delivery code is incorrect.' } });
    }

    await client.query(
      `UPDATE delivery_jobs
       SET status = 'completed', completed_at = now(),
           delivery_code_hash = NULL, delivery_code_ciphertext = NULL,
           delivery_code_expires_at = NULL,
           version = version + 1
       WHERE id = $1`,
      [req.params.jobId],
    );
    await client.query('COMMIT');
    return res.json({ delivery_job: { id: req.params.jobId, status: 'completed' } });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }
});

router.get('/riders/me/earnings', authenticate, requireRider, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT COALESCE(SUM(rider_payout_kobo), 0)::bigint AS earnings_kobo,
              COUNT(*) FILTER (WHERE status = 'completed')::integer AS completed_jobs
       FROM delivery_jobs
       WHERE rider_user_id = $1`,
      [req.authUser.id],
    );
    res.json({ earnings: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
