const uploadModel = require('../models/uploadModel');
const uploadService = require('../services/uploadService');

const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

async function createUpload(req, res, next) {
  const contentType = req.body?.content_type;
  const filename = typeof req.body?.filename === 'string'
    ? req.body.filename.slice(0, 255)
    : 'document';
  const size = Number(req.body?.byte_size);

  if (!ALLOWED_TYPES.has(contentType)) {
    return res.status(400).json({
      error: { code: 'INVALID_FILE_TYPE', message: 'Unsupported document type.' },
    });
  }
  if (!Number.isSafeInteger(size) || size < 1 || size > 25 * 1024 * 1024) {
    return res.status(400).json({
      error: {
        code: 'INVALID_FILE_SIZE',
        message: 'Document must be between 1 byte and 25 MB.',
      },
    });
  }

  try {
    const { upload, uploadUrl } = await uploadService.createUpload({
      userId: req.authUser.id,
      filename,
      contentType,
      size,
    });
    return res.status(201).json({
      upload,
      upload_url: uploadUrl,
      expires_in: 900,
    });
  } catch (error) {
    return next(error);
  }
}

async function completeUpload(req, res, next) {
  try {
    const upload = await uploadModel.markUploadComplete(
      req.params.uploadId,
      req.authUser.id,
    );
    if (!upload) {
      return res.status(404).json({
        error: {
          code: 'UPLOAD_NOT_FOUND',
          message: 'Upload not found or expired.',
        },
      });
    }
    return res.status(202).json({
      upload,
      message: 'Upload recorded and awaiting malware scan.',
    });
  } catch (error) {
    return next(error);
  }
}

async function downloadUpload(req, res, next) {
  try {
    const downloadUrl = await uploadService.getDownloadUrl(
      req.params.uploadId,
      req.authUser.id,
    );
    if (!downloadUrl) {
      return res.status(404).json({
        error: {
          code: 'DOCUMENT_NOT_AVAILABLE',
          message: 'Document is unavailable or not authorized.',
        },
      });
    }
    return res.json({ download_url: downloadUrl, expires_in: 300 });
  } catch (error) {
    return next(error);
  }
}

module.exports = { completeUpload, createUpload, downloadUpload };
