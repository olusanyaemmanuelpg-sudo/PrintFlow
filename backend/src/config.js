function parseBooleanEnv(value, defaultValue = false) {
  if (value === undefined || value === '') return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

function parseClientOrigins(value) {
  const origins = String(value || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error('CLIENT_ORIGIN must contain valid HTTP(S) origins');
      }
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.pathname !== '/' ||
        parsed.search ||
        parsed.hash
      ) {
        throw new Error(
          'CLIENT_ORIGIN entries must be origins without paths or credentials',
        );
      }
      return parsed.origin;
    });
  const uniqueOrigins = [...new Set(origins)];
  if (!uniqueOrigins.length) {
    throw new Error('CLIENT_ORIGIN must contain at least one origin');
  }
  return uniqueOrigins;
}

const clientOrigins = parseClientOrigins(process.env.CLIENT_ORIGIN);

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
  clientOrigin: clientOrigins[0],
  clientOrigins: Object.freeze(clientOrigins),
  clientOriginConfigured: Boolean(process.env.CLIENT_ORIGIN?.trim()),
  messageCentral: Object.freeze({
    authToken:
      process.env.MESSAGE_CENTRAL_AUTH_TOKEN || process.env.MESSAGE_CENTRAL_KEY,
    baseUrl:
      process.env.MESSAGE_CENTRAL_BASE_URL ||
      'https://cpaas.messagecentral.com',
  }),
  novac: Object.freeze({
    testPublicKey: process.env.NOVAC_TEST_PUBLIC_KEY,
    testSecretKey: process.env.NOVAC_TEST_SECRET_KEY,
  }),
  trustedProxyHops: Number(process.env.TRUST_PROXY_HOPS || 0),
  demoLogin: Object.freeze({
    enabled: parseBooleanEnv(process.env.ENABLE_DEMO_LOGIN, false) === true,
    studentEmail: (process.env.DEMO_STUDENT_EMAIL || 'student.demo@student.oauife.edu.ng').trim().toLowerCase(),
    shopEmail: (process.env.DEMO_SHOP_EMAIL || 'shop.demo@printflow.ng').trim().toLowerCase(),
    riderEmail: (process.env.DEMO_RIDER_EMAIL || 'rider.demo@student.oauife.edu.ng').trim().toLowerCase(),
  }),
  clamav: Object.freeze({
    enabled: parseBooleanEnv(process.env.MALWARE_SCAN_ENABLED, false),
    host: process.env.CLAMAV_HOST,
    port: Number(process.env.CLAMAV_PORT || 3310),
  }),
});

function getJwtAccessSecret() {
  if (
    !config.jwtAccessSecret ||
    Buffer.byteLength(config.jwtAccessSecret) < 32
  ) {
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

function getNovacTestKeys() {
  const { testPublicKey, testSecretKey } = config.novac;
  if (!testPublicKey || !testSecretKey) {
    const error = new Error(
      'Novac test API keys are not configured on the backend.',
    );
    error.code = 'NOVAC_CONFIGURATION_MISSING';
    throw error;
  }
  if (
    !testPublicKey.startsWith('nc_testpk_') ||
    !testSecretKey.startsWith('nc_test')
  ) {
    const error = new Error(
      'Only Novac test API keys are accepted by this sandbox integration.',
    );
    error.code = 'NOVAC_TEST_KEYS_REQUIRED';
    throw error;
  }
  return { publicKey: testPublicKey, secretKey: testSecretKey };
}

function getClientOrigin() {
  return config.clientOrigin;
}

function getClientOrigins() {
  return config.clientOrigins;
}

function assertConfig() {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  getJwtAccessSecret();
  getDeliveryCodeEncryptionKey();

  if (
    !Number.isInteger(config.port) ||
    config.port < 1 ||
    config.port > 65535
  ) {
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
  if (typeof config.clamav.enabled !== 'boolean') {
    throw new Error('MALWARE_SCAN_ENABLED must be a boolean (true or false)');
  }
  if (
    !Number.isInteger(config.clamav.port) ||
    config.clamav.port < 1 ||
    config.clamav.port > 65535
  ) {
    throw new Error('CLAMAV_PORT must be an integer between 1 and 65535');
  }
  if (
    !Number.isInteger(config.trustedProxyHops) ||
    config.trustedProxyHops < 0
  ) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
  }
  if (config.nodeEnv === 'production' && !config.messageCentral.authToken) {
    throw new Error(
      'Production OTP delivery requires MESSAGE_CENTRAL_AUTH_TOKEN',
    );
  }
  if (
    config.clamav.enabled &&
    config.nodeEnv === 'production' &&
    !config.clamav.host
  ) {
    throw new Error('Production document scanning requires CLAMAV_HOST');
  }
}

module.exports = {
  assertConfig,
  config,
  getDeliveryCodeEncryptionKey,
  getNovacTestKeys,
  getStaffMfaEncryptionKey,
  getClientOrigin,
  getClientOrigins,
  getJwtAccessSecret,
  parseClientOrigins,
};
