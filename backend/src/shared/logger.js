const { AsyncLocalStorage } = require('node:async_hooks');

const requestContext = new AsyncLocalStorage();

const SENSITIVE_KEY_PATTERN =
  /^(password|passcode|token|secret|authorization|cookie|otp|otp_code|pin|api_key|apikey|delivery_code|auth_token|private_key)$/i;
const SENSITIVE_SUFFIX_PATTERN = /(_password|_token|_secret|_otp|_pin)$/i;

function isSensitiveKey(key) {
  return (
    SENSITIVE_KEY_PATTERN.test(key) || SENSITIVE_SUFFIX_PATTERN.test(key)
  );
}

function sanitizeString(value) {
  const withoutBearer = value.replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]');
  return withoutBearer.length > 1000
    ? `${withoutBearer.slice(0, 1000)}...[truncated]`
    : withoutBearer;
}

function sanitizeValue(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'string') return sanitizeString(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return serializeError(value);
  if (depth >= 4) return '[Truncated]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value
      .slice(0, 25)
      .map((item) => sanitizeValue(item, depth + 1, seen));
  }

  const sanitized = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    sanitized[key] = isSensitiveKey(key)
      ? '[REDACTED]'
      : sanitizeValue(entry, depth + 1, seen);
  }
  return sanitized;
}

/**
 * Extract safe server-side diagnostics from an error without Postgres `detail`
 * (which can contain row values or PII).
 */
function serializeError(error) {
  if (!error) return undefined;
  if (typeof error === 'string') return { message: sanitizeString(error) };
  if (typeof error !== 'object') return { message: String(error) };

  const serialized = {
    name: error.name || 'Error',
  };
  if (error.code !== undefined) serialized.code = error.code;
  if (error.status !== undefined) serialized.status = error.status;
  if (error.message) serialized.message = sanitizeString(String(error.message));
  if (error.constraint) serialized.constraint = error.constraint;
  if (error.table) serialized.table = error.table;
  if (error.column) serialized.column = error.column;
  if (error.stack) serialized.stack = sanitizeString(String(error.stack));
  return serialized;
}

function runWithLogContext(initialContext, fn) {
  const parentStore = requestContext.getStore();
  const nextStore = {
    ...(parentStore || {}),
    ...(sanitizeValue(initialContext) || {}),
  };
  return requestContext.run(nextStore, fn);
}

function setLogContext(fields) {
  const store = requestContext.getStore();
  if (!store || !fields || typeof fields !== 'object') return;
  Object.assign(store, sanitizeValue(fields));
}

function getLogContext() {
  const store = requestContext.getStore();
  return store ? { ...store } : {};
}

function writeLog(level, writer, eventOrFields, maybeFields) {
  const rawFields =
    typeof eventOrFields === 'string'
      ? { event: eventOrFields, ...(maybeFields || {}) }
      : { ...(eventOrFields || {}) };

  const { error, err, ...rest } = rawFields;
  const serializedError = serializeError(error ?? err);
  const record = {
    timestamp: new Date().toISOString(),
    level,
    ...getLogContext(),
    ...sanitizeValue(rest),
    ...(serializedError ? { error: serializedError } : {}),
  };

  writer(JSON.stringify(record));
  return record;
}

const logger = {
  info(eventOrFields, fields) {
    return writeLog('info', console.info, eventOrFields, fields);
  },
  warn(eventOrFields, fields) {
    return writeLog('warn', console.warn, eventOrFields, fields);
  },
  error(eventOrFields, fields) {
    return writeLog('error', console.error, eventOrFields, fields);
  },
};

module.exports = {
  getLogContext,
  logger,
  runWithLogContext,
  serializeError,
  setLogContext,
};
