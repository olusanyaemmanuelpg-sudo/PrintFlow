const { Router } = require('express');
const {
  completeUpload,
  createUpload,
  downloadUpload,
} = require('./uploads.controller');

/**
 * Builds the HTTP router for the uploads domain with injected auth middleware.
 */
function createUploadsRoutes({ authenticate }) {
  const router = Router();

  router.post('/uploads', authenticate, createUpload);
  router.post('/uploads/:uploadId/complete', authenticate, completeUpload);
  router.get('/uploads/:uploadId/download', authenticate, downloadUpload);

  return router;
}

module.exports = { createUploadsRoutes };
