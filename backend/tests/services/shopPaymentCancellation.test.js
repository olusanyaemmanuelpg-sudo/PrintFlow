const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const shopsModule = require('../../src/modules/shops');

test('does not cancel a paid order before refund handling exists', async (context) => {
  const statements = [];
  context.mock.method(pool, 'connect', async () => ({
    async query(statement) {
      statements.push(statement);
      if (statement.includes('FROM orders o')) {
        return {
          rows: [{
            id: '00000000-0000-4000-8000-000000000001',
            status: 'paid',
            payment_status: 'paid',
          }],
        };
      }
      return { rows: [] };
    },
    release() {},
  }));

  const result = await shopsModule.transitionOrder({
    orderId: '00000000-0000-4000-8000-000000000001',
    userId: '00000000-0000-4000-8000-000000000002',
    nextStatus: 'cancelled',
  });

  assert.deepEqual(result, { kind: 'payment_review_required' });
  assert.equal(statements.includes('ROLLBACK'), true);
  assert.equal(statements.includes('COMMIT'), false);
});
