require('dotenv').config();

const { pool } = require('./pool');
const ridersModule = require('../modules/riders');
const { logger, runWithLogContext } = require('../shared/logger');

async function cleanup() {
  return runWithLogContext({ job: 'cleanup_rider_locations' }, async () => {
    try {
      const deleted = await ridersModule.cleanupExpiredLocations();
      logger.info({
        event: 'rider_location_cleanup_completed',
        deleted_count: deleted,
      });
    } finally {
      await pool.end();
    }
  });
}

cleanup().catch((error) => {
  logger.error({
    job: 'cleanup_rider_locations',
    event: 'rider_location_cleanup_failed',
    error_code: error.code || error.name || 'UnknownError',
    error,
  });
  process.exitCode = 1;
});
