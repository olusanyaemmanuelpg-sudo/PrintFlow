const test = require('node:test');
const assert = require('node:assert/strict');

process.env.CLIENT_ORIGIN =
  'https://printflow.webdeji.com, http://localhost:5173/';
process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const app = require('../src/app');
const { requireSameOrigin } = require('../src/middleware/requireSameOrigin');
const {
  getClientOrigin,
  getClientOrigins,
  parseClientOrigins,
} = require('../src/config');

test('CLIENT_ORIGIN parses and normalizes a comma-separated origin allowlist', () => {
  assert.deepEqual(getClientOrigins(), [
    'https://printflow.webdeji.com',
    'http://localhost:5173',
  ]);
  assert.equal(getClientOrigin(), 'https://printflow.webdeji.com');
  assert.deepEqual(
    parseClientOrigins('https://printflow.webdeji.com, https://printflow.webdeji.com/'),
    ['https://printflow.webdeji.com'],
  );
  assert.throws(
    () => parseClientOrigins('https://printflow.webdeji.com/app'),
    /without paths/,
  );
});

test('CORS reflects only explicitly configured frontend origins', async (context) => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  context.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );

  const url = `http://127.0.0.1:${server.address().port}/api/v1/auth/login`;
  const preflight = await fetch(url, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://printflow.webdeji.com',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(
    preflight.headers.get('access-control-allow-origin'),
    'https://printflow.webdeji.com',
  );
  assert.equal(
    preflight.headers.get('access-control-allow-credentials'),
    'true',
  );

  const blockedOrigin = await fetch(`http://127.0.0.1:${server.address().port}/health`, {
    headers: { Origin: 'https://unlisted.example' },
  });
  assert.equal(blockedOrigin.status, 200);
  assert.equal(blockedOrigin.headers.get('access-control-allow-origin'), null);

  let nextCalled = false;
  requireSameOrigin(
    { get: () => 'http://localhost:5173' },
    { status: () => ({ json: () => assert.fail('allowed origin was rejected') }) },
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, true);
});
