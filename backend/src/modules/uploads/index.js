const { createUploadsRoutes } = require('./internal/uploads.routes');
const uploadsService = require('./internal/uploads.service');
const malwareScannerClient = require('./internal/malwareScanner.client');

/**
 * Public entrypoint for the uploads module.
 */
module.exports = {
  createRoutes: createUploadsRoutes,
  checkScannerHealth: uploadsService.checkScannerHealth,
  cleanupExpiredUploads: uploadsService.cleanupExpiredUploads,
  completeUpload: uploadsService.completeUpload,
  createUpload: uploadsService.createUpload,
  getDownloadUrl: uploadsService.getDownloadUrl,
  inspectDocumentFile: uploadsService.inspectDocumentFile,
  findCleanUploadForQuote: uploadsService.findCleanUploadForQuote,
  findCleanUploadForOrder: uploadsService.findCleanUploadForOrder,
  findOwnedCleanUploadsForApplication:
    uploadsService.findOwnedCleanUploadsForApplication,
  retainUploadsUntilDecision: uploadsService.retainUploadsUntilDecision,
  extendUploadRetentionAfterDecision:
    uploadsService.extendUploadRetentionAfterDecision,
  scanStream: malwareScannerClient.scanStream,
  checkScanner: malwareScannerClient.checkScanner,
};
