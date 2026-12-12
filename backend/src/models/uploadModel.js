const { pool } = require('../database/pool');

async function createUpload(
  { uploadId, userId, objectKey, filename, contentType, size },
) {
  const result = await pool.query(
    `INSERT INTO uploads (
      id, user_id, object_key, original_filename, media_type, byte_size, expires_at
    ) VALUES ($1,$2,$3,$4,$5,$6,now() + interval '24 hours')
    RETURNING id, expires_at`,
    [uploadId, userId, objectKey, filename, contentType, size],
  );
  return result.rows[0];
}

async function markUploadComplete(uploadId, userId) {
  const result = await pool.query(
    `UPDATE uploads
     SET lifecycle_status = 'ready', scan_status = 'pending'
     WHERE id = $1 AND user_id = $2 AND expires_at > now()
     RETURNING id, scan_status, lifecycle_status`,
    [uploadId, userId],
  );
  return result.rows[0] || null;
}

async function findDownloadableObject(uploadId, userId) {
  const result = await pool.query(
    `SELECT u.object_key
     FROM uploads u
     LEFT JOIN orders o ON o.upload_id = u.id
     LEFT JOIN shops s ON s.id = o.shop_id
     WHERE u.id = $1
       AND (
         u.user_id = $2
         OR s.owner_user_id = $2
         OR EXISTS (
           SELECT 1 FROM shop_members sm
           WHERE sm.shop_id = s.id AND sm.user_id = $2 AND sm.revoked_at IS NULL
         )
       )
       AND u.scan_status = 'clean'
       AND u.lifecycle_status = 'ready'
       AND u.deleted_at IS NULL`,
    [uploadId, userId],
  );
  return result.rows[0] || null;
}

module.exports = {
  createUpload,
  findDownloadableObject,
  markUploadComplete,
};
