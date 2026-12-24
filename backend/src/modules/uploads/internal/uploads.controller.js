const { config } = require('../../../config');
const { logger } = require('../../../shared/logger');
const uploadsService = require('./uploads.service');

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
    const { upload, uploadUrl } = await uploadsService.createUpload({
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
    const upload = await uploadsService.completeUpload(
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
    if (upload.scan_status === 'rejected') {
      return res.status(422).json({
        error: {
          code: 'UPLOAD_REJECTED',
          message: 'The uploaded file failed validation and was deleted.',
        },
      });
    }
    return res.status(202).json({
      upload,
      message: config.clamav.enabled
        ? 'Upload passed the malware scan and is ready to use.'
        : 'Upload verified and ready to use (malware scanning is paused).',
    });
  } catch (error) {
    if (
      ['MALWARE_SCANNER_NOT_CONFIGURED', 'MALWARE_SCANNER_UNAVAILABLE', 'MALWARE_SCANNER_TIMEOUT'].includes(error.code)
    ) {
      logger.error({
        module: 'uploads',
        event: 'malware_scanner_failed',
        error_code: error.code,
        error,
      });
      return res.status(503).json({
        error: {
          code: error.code,
          message: 'The document scanner is unavailable. Please try again later.',
        },
      });
    }
    if (error.code === 'UPLOAD_SCAN_STATE_CONFLICT') {
      return res.status(409).json({
        error: {
          code: error.code,
          message: 'The upload scan changed. Refresh the upload status and try again.',
        },
      });
    }
    return next(error);
  }
}

async function downloadUpload(req, res, next) {
  try {
    const downloadUrl = await uploadsService.getDownloadUrl(
      req.params.uploadId,
      req.authUser.id,
      req.authUser.roles?.includes('staff'),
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
