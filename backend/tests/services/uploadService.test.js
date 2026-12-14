const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { inspectDocumentFile } = require('../../src/services/uploadService');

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
