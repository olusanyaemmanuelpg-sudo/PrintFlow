const express = require('express');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const crypto = require('node:crypto');
const { pool } = require('./database/pool');
const { config, getClientOrigins } = require('./config');
const malwareScanner = require('./services/malwareScanner');
const { authenticate } = require('./middleware/authenticate');
const { requireSameOrigin } = require('./middleware/requireSameOrigin');
const authModule = require('./modules/auth');
const usersModule = require('./modules/users');
const shopRoutes = require('./routes/shopRoutes');
const riderRoutes = require('./routes/riderRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const orderRoutes = require('./routes/orderRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const applicationRoutes = require('./routes/applicationRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
app.set('trust proxy', config.trustedProxyHops);

app.use((req, res, next) => {
  const requestId = crypto.randomUUID();
  const startedAt = Date.now();
  req.requestId = requestId;
  res.set('X-Request-Id', requestId);
  res.on('finish', () => {
    console.info(
      JSON.stringify({
        event: 'http_request',
        request_id: requestId,
        method: req.method,
        route: req.route?.path || 'unmatched',
        status_code: res.statusCode,
        duration_ms: Date.now() - startedAt,
      }),
    );
  });
  return next();
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      return callback(
        null,
        getClientOrigins().includes(origin) ? origin : false,
      );
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: '16kb' }));
app.use(
  '/api/v1/auth/refresh',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);
app.use(
  '/api/v1/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    skip: (req) => req.path === '/refresh' || req.path === '/demo-accounts',
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.get('/', (req, res) => {
  res.status(200).json({ message: 'Server is running' });
});

app.get('/health', (req, res) => {
  return res.status(200).json({ status: 'ok' });
});

app.get('/ready', async (req, res) => {
  const dependencies = { database: 'unavailable', scanner: 'not_configured' };
  try {
    await pool.query('SELECT 1');
    dependencies.database = 'ready';
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'readiness_dependency_failed',
        request_id: req.requestId,
        dependency: 'database',
        error_code: error.code || error.name || 'UnknownError',
      }),
    );
  }

  if (!config.clamav.enabled) {
    dependencies.scanner = 'paused';
  } else if (config.clamav.host) {
    try {
      await malwareScanner.checkScanner();
      dependencies.scanner = 'ready';
    } catch (error) {
      dependencies.scanner = 'unavailable';
      console.error(
        JSON.stringify({
          event: 'readiness_dependency_failed',
          request_id: req.requestId,
          dependency: 'clamav',
          error_code: error.code || error.name || 'UnknownError',
        }),
      );
    }
  }

  const ready =
    dependencies.database === 'ready' &&
    (!config.clamav.enabled ||
      config.nodeEnv !== 'production' ||
      dependencies.scanner === 'ready');
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    dependencies,
  });
});

app.use('/api/v1/auth', authModule.createRoutes({ authenticate, requireSameOrigin }));
app.use('/api/v1', usersModule.createRoutes({ authenticate }));
app.use('/api/v1', shopRoutes);
app.use('/api/v1', riderRoutes);
app.use('/api/v1', uploadRoutes);
app.use('/api/v1', orderRoutes);
app.use('/api/v1', paymentRoutes);
app.use('/api/v1', applicationRoutes);
app.use('/api/v1', adminRoutes);

app.use((req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested endpoint was not found.',
    },
  });
});

app.use((error, req, res, next) => {
  console.error(
    JSON.stringify({
      event: 'http_error',
      request_id: req.requestId,
      error_code: error.code || error.name || 'UnknownError',
    }),
  );
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      request_id: req.requestId,
    },
  });
});

module.exports = app;
