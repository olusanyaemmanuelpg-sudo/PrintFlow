require('dotenv').config();

const app = require('./app');
const { assertConfig, config } = require('./config');
const { pool } = require('./database/pool');
const { logger } = require('./shared/logger');

async function start() {
  assertConfig();
  await pool.query('SELECT 1');

  app.listen(config.port, () => {
    logger.info({ event: 'server_started', port: config.port });
  });
}

start().catch((error) => {
  logger.error({
    event: 'server_startup_failed',
    error_code: error.code || error.name || 'UnknownError',
    error,
  });
  process.exitCode = 1;
});
