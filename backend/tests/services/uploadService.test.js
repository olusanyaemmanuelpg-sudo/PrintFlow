const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pool } = require('../../src/database/pool');
const uploadsModule = require('../../src/modules/uploads');
const app = require('../../src/app');
const {
  completeUpload,
  getDownloadUrl,
  inspectDocumentFile,
} = uploadsModule;

function storedZip(entries) {
  const localRecords = [];
  const centralRecords = [];
  let localOffset = 0;

  for (const [name, content] of entries) {
    const filename = Buffer.from(name);
    const data = Buffer.from(content);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(filename.length, 26);
    localRecords.push(localHeader, filename, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(filename.length, 28);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralRecords.push(centralHeader, filename);
    localOffset += localHeader.length + filename.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralRecords);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localRecords, centralDirectory, endRecord]);
}

async function withTemporaryFile(contents, callback) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'printflow-upload-test-'));
  const filePath = path.join(directory, 'document.bin');
  try {
    await fs.writeFile(filePath, contents);
    return await callback(filePath);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('matches claimed PDF, JPEG, and PNG MIME types against file signatures', async () => {
  assert.equal(
    await withTemporaryFile(Buffer.from('%PDF-1.7\nbody'), (file) =>
      inspectDocumentFile(file, 'application/pdf'),
    ),
    true,
  );
  assert.equal(
    await withTemporaryFile(
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]),
      (file) => inspectDocumentFile(file, 'image/jpeg'),
    ),
    true,
  );
  assert.equal(
    await withTemporaryFile(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      (file) => inspectDocumentFile(file, 'image/png'),
    ),
    true,
  );
  assert.equal(
    await withTemporaryFile(Buffer.from('not a PDF'), (file) =>
      inspectDocumentFile(file, 'application/pdf'),
    ),
    false,
  );
});

test('accepts only a ZIP package with the required DOCX parts', async () => {
  const validDocx = storedZip([
    ['[Content_Types].xml', '<Types/>'],
    ['word/document.xml', '<document/>'],
  ]);
  const unrelatedZip = storedZip([['readme.txt', 'not a document']]);

  assert.equal(
    await withTemporaryFile(validDocx, (file) =>
      inspectDocumentFile(
        file,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ),
    true,
  );
  assert.equal(
    await withTemporaryFile(unrelatedZip, (file) =>
      inspectDocumentFile(
        file,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ),
    false,
  );
});

function withFreshConfig(overrides, callback) {
  const configPath = require.resolve('../../src/config');
  const previousModule = require.cache[configPath];
  const previousEnv = {};
  for (const [key, value] of Object.entries(overrides)) {
    previousEnv[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  delete require.cache[configPath];
  try {
    return callback(require('../../src/config'));
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previousModule) require.cache[configPath] = previousModule;
    else delete require.cache[configPath];
  }
}

test('pauses malware scanning by default and validates config accordingly', () => {
  const baseProdEnv = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost:5432/printflow',
    JWT_ACCESS_SECRET: '0123456789abcdef0123456789abcdef',
    DELIVERY_CODE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    STAFF_MFA_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString('base64'),
    CLIENT_ORIGIN: 'https://printflow.example',
    R2_ACCOUNT_ID: 'acc',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
    R2_BUCKET: 'bucket',
    MESSAGE_CENTRAL_AUTH_TOKEN: 'token',
    CLAMAV_HOST: undefined,
  };

  withFreshConfig({ ...baseProdEnv, MALWARE_SCAN_ENABLED: undefined }, ({ config, assertConfig }) => {
    assert.equal(config.clamav.enabled, false);
    assert.doesNotThrow(() => assertConfig());
  });

  withFreshConfig({ ...baseProdEnv, MALWARE_SCAN_ENABLED: 'true' }, ({ config, assertConfig }) => {
    assert.equal(config.clamav.enabled, true);
    assert.throws(() => assertConfig(), /CLAMAV_HOST/);
  });
});

test('markUploadComplete selects media_type for file validation', async (context) => {
  const queries = [];
  const pdfBytes = Buffer.from('%PDF-1.7\nbody');
  context.mock.method(pool, 'query', async (sql) => {
    queries.push(sql);
    if (sql.includes('SELECT id, object_key')) {
      return {
        rows: [
          {
            id: 'upload-1',
            object_key: 'uploads/u/1/doc.pdf',
            media_type: 'application/pdf',
            byte_size: pdfBytes.length,
            scan_status: 'pending',
            lifecycle_status: 'pending',
          },
        ],
      };
    }
    if (sql.includes('UPDATE uploads') && sql.includes('RETURNING id, scan_status')) {
      return {
        rows: [{ id: 'upload-1', scan_status: 'clean', lifecycle_status: 'ready' }],
      };
    }
    return { rows: [] };
  });

  const result = await completeUpload('upload-1', 'user-1', {
    scanEnabled: false,
    storage: {
      getObjectForScanning: async () => ({
        ContentLength: pdfBytes.length,
        Body: Readable.from([pdfBytes]),
      }),
    },
  });
  assert.equal(result.scan_status, 'clean');
  assert.match(queries[0], /\bmedia_type\b/);
});

test('download URL uses the authorized upload filename', async (context) => {
  context.mock.method(pool, 'query', async () => ({
    rows: [
      {
        object_key: 'uploads/user/order/document.pdf',
        original_filename: 'course notes.pdf',
        application_id: null,
      },
    ],
  }));
  const createDownloadUrl = context.mock.fn(
    async () => 'https://storage.example/download',
  );

  const result = await getDownloadUrl('upload-id', 'shop-owner-id', false, {
    storage: { createDownloadUrl },
  });

  assert.equal(result, 'https://storage.example/download');
  assert.deepEqual(createDownloadUrl.mock.calls[0].arguments, [
    'uploads/user/order/document.pdf',
    'course notes.pdf',
  ]);
});

test('completeUpload marks valid uploads clean without calling ClamAV when scanning is paused', async (context) => {
  const pdfBytes = Buffer.from('%PDF-1.7\nhello world');
  let recordedStatus = null;
  context.mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('SELECT id, object_key')) {
      return {
        rows: [
          {
            id: 'upload-paused-1',
            object_key: 'uploads/u/1/doc.pdf',
            media_type: 'application/pdf',
            byte_size: pdfBytes.length,
            scan_status: 'pending',
            lifecycle_status: 'ready',
          },
        ],
      };
    }
    if (sql.includes('SET scan_status = $2')) {
      recordedStatus = params[1];
      return {
        rows: [{ id: params[0], scan_status: params[1], lifecycle_status: 'ready' }],
      };
    }
    return { rows: [] };
  });
  const scanMock = context.mock.fn(async () => {
    throw new Error('scanStream should not run while paused');
  });

  const result = await completeUpload('upload-paused-1', 'user-1', {
    scanEnabled: false,
    storage: {
      getObjectForScanning: async () => ({
        ContentLength: pdfBytes.length,
        Body: Readable.from([pdfBytes]),
      }),
    },
    scanner: { scanStream: scanMock },
  });
  assert.equal(scanMock.mock.callCount(), 0);
  assert.equal(recordedStatus, 'clean');
  assert.deepEqual(result, {
    id: 'upload-paused-1',
    scan_status: 'clean',
    lifecycle_status: 'ready',
  });
});

test('completeUpload still rejects invalid file signatures when scanning is paused', async (context) => {
  const invalidBytes = Buffer.from('not really a pdf');
  let markedDeleted = false;
  context.mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('SELECT id, object_key')) {
      return {
        rows: [
          {
            id: 'upload-invalid-1',
            object_key: 'uploads/u/1/fake.pdf',
            media_type: 'application/pdf',
            byte_size: invalidBytes.length,
            scan_status: 'pending',
            lifecycle_status: 'ready',
          },
        ],
      };
    }
    if (sql.includes('SET scan_status = $2')) {
      return {
        rows: [{ id: params[0], scan_status: params[1], lifecycle_status: 'deleted' }],
      };
    }
    if (sql.includes('SET lifecycle_status = \'deleted\'')) {
      markedDeleted = true;
    }
    return { rows: [] };
  });
  const scanMock = context.mock.fn(async () => 'clean');
  const deleteMock = context.mock.fn(async () => {});

  const result = await completeUpload('upload-invalid-1', 'user-1', {
    scanEnabled: false,
    storage: {
      getObjectForScanning: async () => ({
        ContentLength: invalidBytes.length,
        Body: Readable.from([invalidBytes]),
      }),
      deleteObject: deleteMock,
    },
    scanner: { scanStream: scanMock },
  });
  assert.equal(scanMock.mock.callCount(), 0);
  assert.equal(deleteMock.mock.callCount(), 1);
  assert.equal(markedDeleted, true);
  assert.equal(result.scan_status, 'rejected');
  assert.equal(result.lifecycle_status, 'deleted');
});

test('completeUpload invokes ClamAV when scanning is enabled', async (context) => {
  const pdfBytes = Buffer.from('%PDF-1.7\ninfected');
  context.mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('SELECT id, object_key')) {
      return {
        rows: [
          {
            id: 'upload-active-1',
            object_key: 'uploads/u/1/doc.pdf',
            media_type: 'application/pdf',
            byte_size: pdfBytes.length,
            scan_status: 'pending',
            lifecycle_status: 'ready',
          },
        ],
      };
    }
    if (sql.includes('SET scan_status = $2')) {
      return {
        rows: [{ id: params[0], scan_status: params[1], lifecycle_status: 'deleted' }],
      };
    }
    return { rows: [] };
  });
  const scanMock = context.mock.fn(async () => 'infected');

  const result = await completeUpload('upload-active-1', 'user-1', {
    scanEnabled: true,
    storage: {
      getObjectForScanning: async () => ({
        ContentLength: pdfBytes.length,
        Body: Readable.from([pdfBytes]),
      }),
      deleteObject: async () => {},
    },
    scanner: { scanStream: scanMock },
  });
  assert.equal(scanMock.mock.callCount(), 1);
  assert.equal(result.scan_status, 'rejected');
});

test('GET /ready succeeds without ClamAV when malware scanning is paused', async (context) => {
  context.mock.method(pool, 'query', async () => ({ rows: [{ '?column?': 1 }] }));
  const checkMock = context.mock.method(uploadsModule, 'checkScannerHealth', async () => {
    throw new Error('checkScannerHealth should not run when paused');
  });

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/ready`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ready');
  assert.deepEqual(body.dependencies, { database: 'ready', scanner: 'paused' });
  assert.equal(checkMock.mock.callCount(), 0);
});
