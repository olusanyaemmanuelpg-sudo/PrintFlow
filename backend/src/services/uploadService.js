const crypto = require('node:crypto');
const uploadModel = require('../models/uploadModel');
const {
  createUploadUrl,
  createDownloadUrl,
  deleteObject,
  getObjectForScanning,
} = require('./r2Service');
const { scanStream } = require('./malwareScanner');

async function createUpload({ userId, filename, contentType, size }) {
  const uploadId = crypto.randomUUID();
  const objectKey = `uploads/${userId}/${uploadId}/${filename}`;
  const upload = await uploadModel.createUpload({
    uploadId,
    userId,
    objectKey,
    filename,
    contentType,
    size,
  });
  const uploadUrl = await createUploadUrl(objectKey, contentType);
  return { upload, uploadUrl };
}

async function getDownloadUrl(uploadId, userId, isStaff = false) {
  const object = await uploadModel.findDownloadableObject(
    uploadId,
    userId,
    isStaff,
  );
  if (!object) return null;
  if (isStaff && object.application_id) {
    await uploadModel.recordDocumentAccess(
      userId,
      object.application_id,
      uploadId,
    );
  }
  return createDownloadUrl(object.object_key);
}

async function completeUpload(uploadId, userId) {
  const upload = await uploadModel.markUploadComplete(uploadId, userId);
  if (!upload) return null;
  if (upload.scan_status !== 'pending') return upload;

  const object = await getObjectForScanning(upload.object_key);
  if (!object.Body || Number(object.ContentLength) !== Number(upload.byte_size)) {
    await uploadModel.setScanResult(uploadId, 'rejected');
    await deleteObject(upload.object_key);
    await uploadModel.markObjectDeleted(uploadId);
    return { ...upload, scan_status: 'rejected', lifecycle_status: 'deleted' };
  }

  const result = await scanStream(object.Body);
  if (result === 'infected') {
    await uploadModel.setScanResult(uploadId, 'rejected');
    await deleteObject(upload.object_key);
    await uploadModel.markObjectDeleted(uploadId);
    return { ...upload, scan_status: 'rejected', lifecycle_status: 'deleted' };
  }

  const scanned = await uploadModel.setScanResult(uploadId, 'clean');
  if (!scanned) {
    const error = new Error('Upload scan state changed concurrently.');
    error.code = 'UPLOAD_SCAN_STATE_CONFLICT';
    throw error;
  }
  return scanned;
}

async function cleanupExpiredUploads() {
  let deletedCount = 0;
  while (true) {
    const expired = await uploadModel.listExpiredUploads();
    for (const upload of expired) {
      await deleteObject(upload.object_key);
      await uploadModel.markObjectDeleted(upload.id);
      deletedCount += 1;
    }
    if (expired.length < 100) break;
  }
  return deletedCount;
}

module.exports = {
  cleanupExpiredUploads,
  completeUpload,
  createUpload,
  getDownloadUrl,
};
