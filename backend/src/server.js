require('dotenv').config();

const app = require('./app');
const { assertConfig, config } = require('./config');
const { pool } = require('./database/pool');

async function start() {
  assertConfig();
  await pool.query('SELECT 1');

  app.listen(config.port, () => {
    console.log(`Server is running on port ${config.port}`);
  });
}

start().catch((error) => {
  console.error(
    'Server startup failed:',
    error.message || error.code || error.name,
  );
  process.exitCode = 1;
});
