require('dotenv').config();

const { pool } = require('./pool');
const uploadsModule = require('../modules/uploads');
const { logger, runWithLogContext } = require('../shared/logger');

async function cleanup() {
  return runWithLogContext({ job: 'cleanup_expired_uploads' }, async () => {
    try {
      const deleted = await uploadsModule.cleanupExpiredUploads();
      logger.info({ event: 'upload_cleanup_completed', deleted_count: deleted });
    } finally {
      await pool.end();
    }
  });
}

cleanup().catch((error) => {
  logger.error({
    job: 'cleanup_expired_uploads',
    event: 'upload_cleanup_failed',
    error_code: error.code || error.name || 'UnknownError',
    error,
  });
  process.exitCode = 1;
});
