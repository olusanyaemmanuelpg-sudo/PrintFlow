const crypto = require('node:crypto');
const uploadModel = require('../models/uploadModel');
const { createUploadUrl, createDownloadUrl } = require('./r2Service');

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

async function getDownloadUrl(uploadId, userId) {
  const object = await uploadModel.findDownloadableObject(uploadId, userId);
  if (!object) return null;
  return createDownloadUrl(object.object_key);
}

module.exports = { createUpload, getDownloadUrl };
