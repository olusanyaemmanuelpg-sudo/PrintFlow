const express = require('express');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const crypto = require('node:crypto');
const { pool } = require('./database/pool');
const { config, getClientOrigins } = require('./config');
const { authenticate } = require('./middleware/authenticate');
const { requireSameOrigin } = require('./middleware/requireSameOrigin');
const adminModule = require('./modules/admin');
const applicationsModule = require('./modules/applications');
const authModule = require('./modules/auth');
const ordersModule = require('./modules/orders');
const paymentsModule = require('./modules/payments');
const quotesModule = require('./modules/quotes');
const ridersModule = require('./modules/riders');
const shopsModule = require('./modules/shops');
const uploadsModule = require('./modules/uploads');
const usersModule = require('./modules/users');
const withdrawalsModule = require('./modules/withdrawals');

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
      await uploadsModule.checkScannerHealth();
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
app.use('/api/v1', shopsModule.createRoutes({ authenticate }));
app.use(
  '/api/v1',
  ridersModule.createRoutes({
    authenticate,
    requireStaffPermission: adminModule.requireStaffPermission,
  }),
);
app.use(
  '/api/v1',
  withdrawalsModule.createRoutes({
    authenticate,
    requireRider: ridersModule.requireRider,
    requireShopOwner: shopsModule.requireShopOwner,
  }),
);
app.use('/api/v1', uploadsModule.createRoutes({ authenticate }));
app.use('/api/v1', quotesModule.createRoutes({ authenticate }));
app.use('/api/v1', ordersModule.createRoutes({ authenticate }));
app.use('/api/v1', paymentsModule.createRoutes({ authenticate }));
app.use(
  '/api/v1',
  applicationsModule.createRoutes({
    authenticate,
    requireStaffPermission: adminModule.requireStaffPermission,
  }),
);
app.use('/api/v1', adminModule.createRoutes({ authenticate }));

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
