const crypto = require('node:crypto');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { config } = require('../../../config');
const uploadsRepository = require('./uploads.repository');
const r2Client = require('./r2.client');
const malwareScannerClient = require('./malwareScanner.client');

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_DOCX_ENTRIES = 4096;
const MAX_DOCX_UNCOMPRESSED_BYTES = 90 * 1024 * 1024;

async function hasDocxPackage(filePath) {
  const file = await fsPromises.open(filePath, 'r');
  try {
    const { size } = await file.stat();
    const tailLength = Math.min(size, 65_557);
    const tail = Buffer.alloc(tailLength);
    const tailRead = await file.read(tail, 0, tailLength, size - tailLength);
    if (tailRead.bytesRead !== tailLength) return false;

    let eocdOffset = -1;
    for (let index = tail.length - 22; index >= 0; index -= 1) {
      if (tail.readUInt32LE(index) !== 0x06054b50) continue;
      const commentLength = tail.readUInt16LE(index + 20);
      if (index + 22 + commentLength === tail.length) {
        eocdOffset = index;
        break;
      }
    }
    if (eocdOffset < 0) return false;

    const diskNumber = tail.readUInt16LE(eocdOffset + 4);
    const centralDirectoryDisk = tail.readUInt16LE(eocdOffset + 6);
    const entriesOnDisk = tail.readUInt16LE(eocdOffset + 8);
    const entryCount = tail.readUInt16LE(eocdOffset + 10);
    const centralDirectorySize = tail.readUInt32LE(eocdOffset + 12);
    const centralDirectoryOffset = tail.readUInt32LE(eocdOffset + 16);
    const eocdPosition = size - tailLength + eocdOffset;
    const centralDirectoryEnd = centralDirectoryOffset + centralDirectorySize;

    if (
      diskNumber !== 0 ||
      centralDirectoryDisk !== 0 ||
      entriesOnDisk !== entryCount ||
      entryCount < 1 ||
      entryCount > MAX_DOCX_ENTRIES ||
      centralDirectorySize === 0xffffffff ||
      centralDirectoryOffset === 0xffffffff ||
      centralDirectoryEnd > eocdPosition
    ) {
      return false;
    }

    let offset = centralDirectoryOffset;
    let totalUncompressedBytes = 0;
    let hasContentTypes = false;
    let hasWordDocument = false;
    const fixedHeader = Buffer.alloc(46);

    for (let index = 0; index < entryCount; index += 1) {
      const headerRead = await file.read(fixedHeader, 0, 46, offset);
      if (
        headerRead.bytesRead !== 46 ||
        fixedHeader.readUInt32LE(0) !== 0x02014b50
      ) {
        return false;
      }

      const flags = fixedHeader.readUInt16LE(8);
      const compressedSize = fixedHeader.readUInt32LE(20);
      const uncompressedSize = fixedHeader.readUInt32LE(24);
      const filenameLength = fixedHeader.readUInt16LE(28);
      const extraLength = fixedHeader.readUInt16LE(30);
      const commentLength = fixedHeader.readUInt16LE(32);
      if (
        flags & 1 ||
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff ||
        filenameLength < 1
      ) {
        return false;
      }

      totalUncompressedBytes += uncompressedSize;
      if (totalUncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) return false;

      const filename = Buffer.alloc(filenameLength);
      const filenameRead = await file.read(
        filename,
        0,
        filenameLength,
        offset + 46,
      );
      if (filenameRead.bytesRead !== filenameLength) return false;
      const name = filename.toString('utf8');
      hasContentTypes ||= name === '[Content_Types].xml';
      hasWordDocument ||= name === 'word/document.xml';
      offset += 46 + filenameLength + extraLength + commentLength;
    }

    return (
      offset <= centralDirectoryEnd && hasContentTypes && hasWordDocument
    );
  } finally {
    await file.close();
  }
}

async function inspectDocumentFile(filePath, expectedContentType) {
  const file = await fsPromises.open(filePath, 'r');
  let header;
  try {
    header = Buffer.alloc(1024);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    header = header.subarray(0, bytesRead);
  } finally {
    await file.close();
  }

  if (
    expectedContentType === 'application/pdf' &&
    header.subarray(0, 1024).includes(Buffer.from('%PDF-'))
  ) {
    return true;
  }
  if (
    expectedContentType === 'image/jpeg' &&
    header.length >= 3 &&
    header[0] === 0xff &&
    header[1] === 0xd8 &&
    header[2] === 0xff
  ) {
    return true;
  }
  if (
    expectedContentType === 'image/png' &&
    header.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return true;
  }
  if (
    expectedContentType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' &&
    header.length >= 4 &&
    header.readUInt32LE(0) === 0x04034b50
  ) {
    return hasDocxPackage(filePath);
  }
  return false;
}

async function rejectUpload(uploadId, objectKey, storage = r2Client) {
  const rejected = await uploadsRepository.setScanResult(uploadId, 'rejected');
  if (!rejected) {
    const error = new Error('Upload scan state changed concurrently.');
    error.code = 'UPLOAD_SCAN_STATE_CONFLICT';
    throw error;
  }
  await storage.deleteObject(objectKey);
  await uploadsRepository.markObjectDeleted(uploadId);
  return { scan_status: 'rejected', lifecycle_status: 'deleted' };
}

async function createUpload({ userId, filename, contentType, size }) {
  const uploadId = crypto.randomUUID();
  const objectKey = `uploads/${userId}/${uploadId}/${filename}`;
  const upload = await uploadsRepository.createUpload({
    uploadId,
    userId,
    objectKey,
    filename,
    contentType,
    size,
  });
  const uploadUrl = await r2Client.createUploadUrl(objectKey, contentType);
  return { upload, uploadUrl };
}

async function getDownloadUrl(
  uploadId,
  userId,
  isStaff = false,
  { storage = r2Client } = {},
) {
  const object = await uploadsRepository.findDownloadableObject(
    uploadId,
    userId,
    isStaff,
  );
  if (!object) return null;
  if (isStaff && object.application_id) {
    await uploadsRepository.recordDocumentAccess(
      userId,
      object.application_id,
      uploadId,
    );
  }
  return storage.createDownloadUrl(
    object.object_key,
    object.original_filename,
  );
}

async function completeUpload(
  uploadId,
  userId,
  {
    scanEnabled = config.clamav.enabled,
    storage = r2Client,
    scanner = malwareScannerClient,
  } = {},
) {
  const upload = await uploadsRepository.markUploadComplete(uploadId, userId);
  if (!upload) return null;
  if (upload.scan_status !== 'pending') return upload;

  const object = await storage.getObjectForScanning(upload.object_key);
  if (
    !object.Body ||
    Number(object.ContentLength) !== Number(upload.byte_size) ||
    Number(upload.byte_size) > MAX_UPLOAD_BYTES
  ) {
    return {
      ...upload,
      ...(await rejectUpload(uploadId, upload.object_key, storage)),
    };
  }

  const temporaryDirectory = await fsPromises.mkdtemp(
    path.join(os.tmpdir(), 'printflow-scan-'),
  );
  const temporaryFile = path.join(temporaryDirectory, 'document.bin');
  try {
    let byteCount = 0;
    const sizeGuard = new Transform({
      transform(chunk, encoding, callback) {
        byteCount += chunk.length;
        if (byteCount > MAX_UPLOAD_BYTES) {
          const error = new Error('Uploaded object exceeds the allowed size.');
          error.code = 'UPLOAD_SIZE_EXCEEDED';
          callback(error);
          return;
        }
        callback(null, chunk);
      },
    });

    try {
      await pipeline(
        object.Body,
        sizeGuard,
        fs.createWriteStream(temporaryFile, { flags: 'wx', mode: 0o600 }),
      );
    } catch (error) {
      if (error.code === 'UPLOAD_SIZE_EXCEEDED') {
        return {
          ...upload,
          ...(await rejectUpload(uploadId, upload.object_key, storage)),
        };
      }
      throw error;
    }

    if (
      byteCount !== Number(upload.byte_size) ||
      !(await inspectDocumentFile(temporaryFile, upload.media_type))
    ) {
      return {
        ...upload,
        ...(await rejectUpload(uploadId, upload.object_key, storage)),
      };
    }

    if (scanEnabled) {
      const result = await scanner.scanStream(
        fs.createReadStream(temporaryFile),
      );
      if (result === 'infected') {
        return {
          ...upload,
          ...(await rejectUpload(uploadId, upload.object_key, storage)),
        };
      }
    }

    const scanned = await uploadsRepository.setScanResult(uploadId, 'clean');
    if (!scanned) {
      const error = new Error('Upload scan state changed concurrently.');
      error.code = 'UPLOAD_SCAN_STATE_CONFLICT';
      throw error;
    }
    return scanned;
  } finally {
    await fsPromises.rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function cleanupExpiredUploads() {
  let deletedCount = 0;
  while (true) {
    const expired = await uploadsRepository.listExpiredUploads();
    for (const upload of expired) {
      await r2Client.deleteObject(upload.object_key);
      await uploadsRepository.markObjectDeleted(upload.id);
      deletedCount += 1;
    }
    if (expired.length < 100) break;
  }
  return deletedCount;
}

function checkScannerHealth(options) {
  return malwareScannerClient.checkScanner(options);
}

function findCleanUploadForQuote(userId, uploadId) {
  return uploadsRepository.findCleanUpload(userId, uploadId);
}

function findCleanUploadForOrder(client, uploadId, userId) {
  return uploadsRepository.findCleanUploadForUpdate(client, uploadId, userId);
}

function findOwnedCleanUploadsForApplication(client, userId, uploadIds) {
  return uploadsRepository.findOwnedCleanUploadsForUpdate(
    client,
    userId,
    uploadIds,
  );
}

function retainUploadsUntilDecision(client, uploadIds) {
  return uploadsRepository.retainUntilDecision(client, uploadIds);
}

function extendUploadRetentionAfterDecision(client, uploadIds) {
  return uploadsRepository.extendRetentionAfterDecision(client, uploadIds);
}

module.exports = {
  checkScannerHealth,
  cleanupExpiredUploads,
  completeUpload,
  createUpload,
  extendUploadRetentionAfterDecision,
  findCleanUploadForOrder,
  findCleanUploadForQuote,
  findOwnedCleanUploadsForApplication,
  getDownloadUrl,
  inspectDocumentFile,
  retainUploadsUntilDecision,
};
