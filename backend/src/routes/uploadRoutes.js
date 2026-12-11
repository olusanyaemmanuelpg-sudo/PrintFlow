const crypto = require('node:crypto');
const { Router } = require('express');
const { authenticate } = require('../middleware/authenticate');
const { pool } = require('../database/pool');
const { createUploadUrl, createDownloadUrl } = require('../services/r2Service');

const router = Router();
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

router.post('/uploads', authenticate, async (req, res, next) => {
  try {
    const contentType = req.body?.content_type;
    const filename = typeof req.body?.filename === 'string'
      ? req.body.filename.slice(0, 255)
      : 'document';
    const size = Number(req.body?.byte_size);

    if (!ALLOWED_TYPES.has(contentType)) {
      return res.status(400).json({ error: { code: 'INVALID_FILE_TYPE', message: 'Unsupported document type.' } });
    }
    if (!Number.isSafeInteger(size) || size < 1 || size > 25 * 1024 * 1024) {
      return res.status(400).json({ error: { code: 'INVALID_FILE_SIZE', message: 'Document must be between 1 byte and 25 MB.' } });
    }

    const uploadId = crypto.randomUUID();
    const objectKey = `uploads/${req.authUser.id}/${uploadId}/${filename}`;
    const result = await pool.query(
      `INSERT INTO uploads (
        id, user_id, object_key, original_filename, media_type, byte_size, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,now() + interval '24 hours')
      RETURNING id, expires_at`,
      [uploadId, req.authUser.id, objectKey, filename, contentType, size],
    );
    const uploadUrl = await createUploadUrl(objectKey, contentType);
    return res.status(201).json({
      upload: result.rows[0],
      upload_url: uploadUrl,
      expires_in: 900,
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/uploads/:uploadId/complete', authenticate, async (req, res, next) => {
  try {
    const result = await pool.query(
      `UPDATE uploads
       SET lifecycle_status = 'ready', scan_status = 'pending'
       WHERE id = $1 AND user_id = $2 AND expires_at > now()
       RETURNING id, scan_status, lifecycle_status`,
      [req.params.uploadId, req.authUser.id],
    );
    if (!result.rows[0]) {
      return res.status(404).json({ error: { code: 'UPLOAD_NOT_FOUND', message: 'Upload not found or expired.' } });
    }
    return res.status(202).json({
      upload: result.rows[0],
      message: 'Upload recorded and awaiting malware scan.',
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/uploads/:uploadId/download', authenticate, async (req, res, next) => {
  try {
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
      [req.params.uploadId, req.authUser.id],
    );
    if (!result.rows[0]) {
      return res.status(404).json({ error: { code: 'DOCUMENT_NOT_AVAILABLE', message: 'Document is unavailable or not authorized.' } });
    }
    const downloadUrl = await createDownloadUrl(result.rows[0].object_key);
    return res.json({ download_url: downloadUrl, expires_in: 300 });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
