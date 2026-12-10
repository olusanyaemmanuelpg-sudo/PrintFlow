const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  databaseUrl: process.env.DATABASE_URL,
  dbPoolMax: Number(process.env.DB_POOL_MAX || 10),
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  clientOriginConfigured: Boolean(process.env.CLIENT_ORIGIN),
  email: Object.freeze({
    smtpUrl: process.env.SMTP_URL,
    from: process.env.EMAIL_FROM,
    verificationUrl: process.env.EMAIL_VERIFICATION_URL,
  }),
});

function getJwtAccessSecret() {
  if (!config.jwtAccessSecret || Buffer.byteLength(config.jwtAccessSecret) < 32) {
    throw new Error('JWT_ACCESS_SECRET must contain at least 32 bytes');
  }

  return config.jwtAccessSecret;
}

function getClientOrigin() {
  return config.clientOrigin;
}

function assertConfig() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  getJwtAccessSecret();

  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  if (!Number.isInteger(config.dbPoolMax) || config.dbPoolMax < 1) {
    throw new Error('DB_POOL_MAX must be a positive integer');
  }

  if (config.nodeEnv === 'production' && !config.clientOriginConfigured) {
    throw new Error('CLIENT_ORIGIN is required in production');
  }
}

module.exports = {
  assertConfig,
  config,
  getClientOrigin,
  getJwtAccessSecret,
};
