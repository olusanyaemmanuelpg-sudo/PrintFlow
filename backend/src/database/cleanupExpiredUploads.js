require('dotenv').config();

const { pool } = require('./pool');
const uploadService = require('../services/uploadService');

async function cleanup() {
  try {
    const deleted = await uploadService.cleanupExpiredUploads();
    console.log(`Deleted ${deleted} expired upload(s).`);
  } finally {
    await pool.end();
  }
}

cleanup().catch((error) => {
  console.error('Upload cleanup failed:', error.code || error.name);
  process.exitCode = 1;
});
