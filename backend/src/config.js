const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  databaseUrl: process.env.DATABASE_URL,
  dbPoolMax: Number(process.env.DB_POOL_MAX || 10),
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
  deliveryCodeEncryptionKey: process.env.DELIVERY_CODE_ENCRYPTION_KEY,
  staffMfaEncryptionKey: process.env.STAFF_MFA_ENCRYPTION_KEY,
  r2: Object.freeze({
    accountId: process.env.R2_ACCOUNT_ID,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucket: process.env.R2_BUCKET,
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL,
  }),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  clientOriginConfigured: Boolean(process.env.CLIENT_ORIGIN),
  messageCentral: Object.freeze({
    authToken:
      process.env.MESSAGE_CENTRAL_AUTH_TOKEN ||
      process.env.MESSAGE_CENTRAL_KEY,
    baseUrl:
      process.env.MESSAGE_CENTRAL_BASE_URL ||
      'https://cpaas.messagecentral.com',
  }),
  clamav: Object.freeze({
    host: process.env.CLAMAV_HOST,
    port: Number(process.env.CLAMAV_PORT || 3310),
  }),
});

function getJwtAccessSecret() {
  if (!config.jwtAccessSecret || Buffer.byteLength(config.jwtAccessSecret) < 32) {
    throw new Error('JWT_ACCESS_SECRET must contain at least 32 bytes');
  }

  return config.jwtAccessSecret;
}

function getDeliveryCodeEncryptionKey() {
  const encoded = config.deliveryCodeEncryptionKey || '';
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error(
      'DELIVERY_CODE_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
    );
  }
  return key;
}

function getStaffMfaEncryptionKey() {
  const encoded = config.staffMfaEncryptionKey || '';
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error(
      'STAFF_MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
    );
  }
  return key;
}

function getClientOrigin() {
  return config.clientOrigin;
}

function assertConfig() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  getJwtAccessSecret();
  getDeliveryCodeEncryptionKey();

  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  if (!Number.isInteger(config.dbPoolMax) || config.dbPoolMax < 1) {
    throw new Error('DB_POOL_MAX must be a positive integer');
  }

  if (config.nodeEnv === 'production' && !config.clientOriginConfigured) {
    throw new Error('CLIENT_ORIGIN is required in production');
  }
  if (
    config.nodeEnv === 'production' &&
    (!config.r2.accountId ||
      !config.r2.accessKeyId ||
      !config.r2.secretAccessKey ||
      !config.r2.bucket)
  ) {
    throw new Error(
      'Production document storage requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET',
    );
  }
  if (config.nodeEnv === 'production') {
    getStaffMfaEncryptionKey();
  }
  if (
    !Number.isInteger(config.clamav.port) ||
    config.clamav.port < 1 ||
    config.clamav.port > 65535
  ) {
    throw new Error('CLAMAV_PORT must be an integer between 1 and 65535');
  }
  if (config.nodeEnv === 'production' && !config.messageCentral.authToken) {
    throw new Error(
      'Production OTP delivery requires MESSAGE_CENTRAL_AUTH_TOKEN',
    );
  }
  if (config.nodeEnv === 'production' && !config.clamav.host) {
    throw new Error('Production document scanning requires CLAMAV_HOST');
  }
}

module.exports = {
  assertConfig,
  config,
  getDeliveryCodeEncryptionKey,
  getStaffMfaEncryptionKey,
  getClientOrigin,
  getJwtAccessSecret,
};
