const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { config } = require('../config');

function getClient() {
  const { accountId, accessKeyId, secretAccessKey } = config.r2;
  if (!accountId || !accessKeyId || !secretAccessKey) {
    const error = new Error('Cloudflare R2 is not configured');
    error.code = 'DOCUMENT_STORAGE_NOT_CONFIGURED';
    throw error;
  }

  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
}

async function createUploadUrl(objectKey, contentType) {
  return getSignedUrl(
    getClient(),
    new PutObjectCommand({
      Bucket: config.r2.bucket,
      Key: objectKey,
      ContentType: contentType,
    }),
    { expiresIn: 900 },
  );
}

async function createDownloadUrl(objectKey) {
  return getSignedUrl(
    getClient(),
    new GetObjectCommand({ Bucket: config.r2.bucket, Key: objectKey }),
    { expiresIn: 300 },
  );
}

async function getObjectForScanning(objectKey) {
  return getClient().send(
    new GetObjectCommand({ Bucket: config.r2.bucket, Key: objectKey }),
  );
}

async function deleteObject(objectKey) {
  await getClient().send(
    new DeleteObjectCommand({ Bucket: config.r2.bucket, Key: objectKey }),
  );
}

module.exports = {
  createDownloadUrl,
  createUploadUrl,
  deleteObject,
  getObjectForScanning,
};
