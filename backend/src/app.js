const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { pool } = require('./database/pool');
const { getClientOrigin } = require('./config');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const shopRoutes = require('./routes/shopRoutes');
const riderRoutes = require('./routes/riderRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const orderRoutes = require('./routes/orderRoutes');
const applicationRoutes = require('./routes/applicationRoutes');

const app = express();

app.use(
  cors({
    origin: getClientOrigin(),
    credentials: true,
  }),
);
app.use(express.json({ limit: '16kb' }));
app.use(
  '/api/v1/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.get('/', (req, res) => {
  res.status(200).json({ message: 'Server is running' });
});

app.get('/health', async (req, res, next) => {
  try {
    await pool.query('SELECT 1');
    return res.status(200).json({ status: 'ok' });
  } catch (error) {
    return next(error);
  }
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1', userRoutes);
app.use('/api/v1', shopRoutes);
app.use('/api/v1', riderRoutes);
app.use('/api/v1', uploadRoutes);
app.use('/api/v1', orderRoutes);
app.use('/api/v1', applicationRoutes);

app.use((req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested endpoint was not found.',
    },
  });
});

app.use((error, req, res, next) => {
  console.error('Request failed:', error.code || error.name || 'UnknownError');
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  });
});

module.exports = app;
