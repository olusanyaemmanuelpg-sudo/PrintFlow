const { pool } = require('../../../database/pool');

async function createUpload(
  { uploadId, userId, objectKey, filename, contentType, size },
) {
  const result = await pool.query(
    `INSERT INTO uploads (
      id, user_id, object_key, original_filename, media_type, byte_size, expires_at
    ) VALUES ($1,$2,$3,$4,$5,$6,now() + interval '7 days')
    RETURNING id, expires_at`,
    [uploadId, userId, objectKey, filename, contentType, size],
  );
  return result.rows[0];
}

async function markUploadComplete(uploadId, userId) {
  const result = await pool.query(
    `SELECT id, object_key, media_type, byte_size, scan_status, lifecycle_status
     FROM uploads
     WHERE id = $1 AND user_id = $2 AND expires_at > now()
       AND lifecycle_status != 'deleted'`,
    [uploadId, userId],
  );
  const upload = result.rows[0];
  if (!upload) return null;
  if (upload.scan_status === 'pending') {
    await pool.query(
      `UPDATE uploads SET lifecycle_status = 'ready'
       WHERE id = $1 AND user_id = $2 AND scan_status = 'pending'`,
      [uploadId, userId],
    );
    upload.lifecycle_status = 'ready';
  }
  return upload;
}

async function setScanResult(uploadId, scanStatus) {
  const lifecycleStatus = scanStatus === 'rejected' ? 'deleted' : 'ready';
  const result = await pool.query(
    `UPDATE uploads
     SET scan_status = $2,
         lifecycle_status = $3
     WHERE id = $1 AND scan_status = 'pending'
     RETURNING id, scan_status, lifecycle_status`,
    [uploadId, scanStatus, lifecycleStatus],
  );
  return result.rows[0] || null;
}

async function findCleanUpload(userId, uploadId, queryable = pool) {
  const result = await queryable.query(
    `SELECT id
     FROM uploads
     WHERE id = $1 AND user_id = $2
       AND scan_status = 'clean'
       AND lifecycle_status = 'ready'
       AND expires_at > now()
       AND deleted_at IS NULL`,
    [uploadId, userId],
  );
  return result.rows[0] || null;
}

async function findCleanUploadForUpdate(client, uploadId, userId) {
  const result = await client.query(
    `SELECT id
     FROM uploads
     WHERE id = $1 AND user_id = $2
       AND scan_status = 'clean' AND lifecycle_status = 'ready'
       AND expires_at > now() AND deleted_at IS NULL
     FOR UPDATE`,
    [uploadId, userId],
  );
  return result.rows[0] || null;
}

async function findOwnedCleanUploadsForUpdate(client, userId, uploadIds) {
  const result = await client.query(
    `SELECT id, scan_status
     FROM uploads
     WHERE id = ANY($2::uuid[])
       AND user_id = $1
       AND scan_status = 'clean'
       AND lifecycle_status = 'ready'
       AND expires_at > now()
       AND deleted_at IS NULL
     FOR UPDATE`,
    [userId, uploadIds],
  );
  return result.rows;
}

async function retainUntilDecision(client, uploadIds) {
  await client.query(
    `UPDATE uploads
     SET expires_at = 'infinity'::timestamptz
     WHERE id = ANY($1::uuid[]) AND scan_status = 'clean'`,
    [uploadIds],
  );
}

async function extendRetentionAfterDecision(client, uploadIds) {
  if (!uploadIds.length) return;
  await client.query(
    `UPDATE uploads
     SET expires_at = now() + interval '7 days'
     WHERE id = ANY($1::uuid[])
       AND scan_status = 'clean'
       AND deleted_at IS NULL`,
    [uploadIds],
  );
}

async function listExpiredUploads(limit = 100) {
  const result = await pool.query(
    `SELECT id, object_key
     FROM uploads
     WHERE expires_at <= now() AND deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1
         FROM application_documents ad
         JOIN role_applications a ON a.id = ad.application_id
         WHERE ad.upload_id = uploads.id AND a.status = 'pending'
       )
     ORDER BY expires_at
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

async function markObjectDeleted(uploadId) {
  await pool.query(
    `UPDATE uploads
     SET lifecycle_status = 'deleted', deleted_at = now()
     WHERE id = $1 AND deleted_at IS NULL`,
    [uploadId],
  );
}

async function findDownloadableObject(uploadId, userId, isStaff = false) {
  const result = await pool.query(
    `SELECT u.object_key, u.original_filename, ad.application_id
     FROM uploads u
     LEFT JOIN orders o ON o.upload_id = u.id
     LEFT JOIN shops s ON s.id = o.shop_id
     LEFT JOIN application_documents ad ON ad.upload_id = u.id
     WHERE u.id = $1
       AND (
         u.user_id = $2
         OR (
           o.payment_status = 'paid'
           AND (
             s.owner_user_id = $2
             OR EXISTS (
               SELECT 1 FROM shop_members sm
               WHERE sm.shop_id = s.id
                 AND sm.user_id = $2
                 AND sm.revoked_at IS NULL
             )
           )
         )
         OR ($3::boolean AND ad.application_id IS NOT NULL)
       )
       AND u.scan_status = 'clean'
       AND u.lifecycle_status = 'ready'
       AND u.expires_at > now()
       AND u.deleted_at IS NULL`,
    [uploadId, userId, isStaff],
  );
  return result.rows[0] || null;
}

async function recordDocumentAccess(actorUserId, applicationId, uploadId) {
  await pool.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id, metadata
     )
     VALUES ($1, 'application_document.downloaded', 'role_application', $2, $3)`,
    [actorUserId, applicationId, { upload_id: uploadId }],
  );
}

module.exports = {
  createUpload,
  extendRetentionAfterDecision,
  findCleanUpload,
  findCleanUploadForUpdate,
  findDownloadableObject,
  findOwnedCleanUploadsForUpdate,
  listExpiredUploads,
  markObjectDeleted,
  markUploadComplete,
  recordDocumentAccess,
  retainUntilDecision,
  setScanResult,
};
