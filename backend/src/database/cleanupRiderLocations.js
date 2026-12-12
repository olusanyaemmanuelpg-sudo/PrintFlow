require('dotenv').config();

const { pool } = require('./pool');
const riderModel = require('../models/riderModel');

async function cleanup() {
  try {
    const deleted = await riderModel.cleanupExpiredLocations();
    console.log(`Deleted ${deleted} expired rider location record(s).`);
  } finally {
    await pool.end();
  }
}

cleanup().catch((error) => {
  console.error('Rider location cleanup failed:', error.code || error.name);
  process.exitCode = 1;
});
