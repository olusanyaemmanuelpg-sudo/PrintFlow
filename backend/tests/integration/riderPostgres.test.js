require('dotenv').config();
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const test = require('node:test');
const { pool } = require('../../src/database/pool');
const orderModel = require('../../src/models/orderModel');
const orderService = require('../../src/services/orderService');
const riderModel = require('../../src/models/riderModel');
const riderService = require('../../src/services/riderService');

test(
  'PostgreSQL serializes rider claims and enforces live-location and ledger rules',
  { skip: process.env.RUN_POSTGRES_INTEGRATION !== '1' },
  async (t) => {
    t.after(() => pool.end());

    const ids = {
      student: crypto.randomUUID(),
      shopOwner: crypto.randomUUID(),
      riderA: crypto.randomUUID(),
      riderB: crypto.randomUUID(),
      staff: crypto.randomUUID(),
      shop: crypto.randomUUID(),
      upload: crypto.randomUUID(),
      quotes: [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()],
      orders: [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()],
      jobs: [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()],
    };
    const allUserIds = [
      ids.student,
      ids.shopOwner,
      ids.riderA,
      ids.riderB,
      ids.staff,
    ];

    try {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const [index, userId] of allUserIds.entries()) {
          await client.query(
            `INSERT INTO users (id, full_name, email, password_hash)
             VALUES ($1, $2, $3, 'test-hash')`,
            [
              userId,
              `Rider integration ${index}`,
              `rider-integration-${userId}@example.test`,
            ],
          );
        }
        await client.query(
          `INSERT INTO user_roles (user_id, role_id)
           SELECT user_id, r.id
           FROM unnest($1::uuid[]) AS user_id
           CROSS JOIN roles r
           WHERE r.name = 'rider'`,
          [[ids.riderA, ids.riderB]],
        );
        await client.query(
          `INSERT INTO user_roles (user_id, role_id)
           SELECT $1, id FROM roles WHERE name = 'staff'`,
          [ids.staff],
        );
        await client.query(
          `INSERT INTO shops (id, owner_user_id, name, approval_status)
           VALUES ($1, $2, 'Rider integration shop', 'approved')`,
          [ids.shop, ids.shopOwner],
        );
        await client.query(
          `INSERT INTO uploads (id, user_id, object_key, expires_at)
           VALUES ($1, $2, $3, now() + interval '1 day')`,
          [ids.upload, ids.student, `rider-test/${ids.upload}`],
        );
        for (const [index, orderId] of ids.orders.entries()) {
          await client.query(
            `INSERT INTO quotes (
               id, user_id, shop_id, shop_price_version, specs,
               subtotal_kobo, delivery_fee_kobo, total_kobo, expires_at
             )
             VALUES ($1, $2, $3, 1, '{}', 1000, 100, 1100, now() + interval '1 day')`,
            [ids.quotes[index], ids.student, ids.shop],
          );
          await client.query(
            `INSERT INTO orders (
               id, order_number, user_id, shop_id, upload_id, quote_id, specs,
               subtotal_kobo, delivery_fee_kobo, total_kobo, fulfillment_mode,
               destination, payment_status
             )
             VALUES ($1, $2, $3, $4, $5, $6, '{}', 1000, 100, 1100,
                     'delivery', '{"address":"Campus"}', 'paid')`,
            [
              orderId,
              `RIDER-TEST-${orderId}`,
              ids.student,
              ids.shop,
              ids.upload,
              ids.quotes[index],
            ],
          );
          await client.query(
            `INSERT INTO delivery_jobs (
               id, order_id, rider_payout_kobo, pickup_address, destination
             )
             VALUES ($1, $2, 1500, 'Print shop', '{"address":"Campus"}')`,
            [ids.jobs[index], orderId],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      assert.equal((await riderModel.listOffers(ids.riderA)).length, 0);
      assert.equal(
        (
          await riderService.claimDeliveryJob({
            jobId: ids.jobs[0],
            riderId: ids.riderA,
            idempotencyKey: `integration-${crypto.randomUUID()}`,
            shareLocation: true,
          })
        ).kind,
        'offline',
      );

      assert.deepEqual(
        await Promise.all([
          riderService.setAvailability(ids.riderA, true),
          riderService.setAvailability(ids.riderB, true),
        ]),
        [
          { kind: 'updated', availability: 'online' },
          { kind: 'updated', availability: 'online' },
        ],
      );

      const claims = await Promise.all([
        riderService.claimDeliveryJob({
          jobId: ids.jobs[0],
          riderId: ids.riderA,
          idempotencyKey: `integration-${crypto.randomUUID()}`,
          shareLocation: true,
        }),
        riderService.claimDeliveryJob({
          jobId: ids.jobs[0],
          riderId: ids.riderB,
          idempotencyKey: `integration-${crypto.randomUUID()}`,
          shareLocation: true,
        }),
      ]);
      assert.equal(claims.filter((result) => result.kind === 'claimed').length, 1);
      assert.equal(claims.filter((result) => result.kind === 'conflict').length, 1);

      const winnerId = claims[0].kind === 'claimed' ? ids.riderA : ids.riderB;
      const loserId = winnerId === ids.riderA ? ids.riderB : ids.riderA;
      const secondClaim = await riderService.claimDeliveryJob({
        jobId: ids.jobs[1],
        riderId: loserId,
        idempotencyKey: `integration-${crypto.randomUUID()}`,
        shareLocation: true,
      });
      assert.equal(secondClaim.kind, 'claimed');

      const thirdClaim = await riderService.claimDeliveryJob({
        jobId: ids.jobs[2],
        riderId: winnerId,
        idempotencyKey: `integration-${crypto.randomUUID()}`,
        shareLocation: true,
      });
      assert.equal(thirdClaim.kind, 'active_delivery');
      assert.equal(
        (await riderService.setAvailability(winnerId, false)).kind,
        'active_delivery',
      );

      assert.deepEqual(
        await riderService.recordLocation(ids.jobs[0], winnerId, {
          latitude: 6.5244,
          longitude: 3.3792,
          accuracy: 10,
        }),
        { kind: 'recorded' },
      );
      assert.deepEqual(
        await riderService.recordLocation(ids.jobs[0], winnerId, {
          latitude: 6.5245,
          longitude: 3.3793,
          accuracy: 10,
        }),
        { kind: 'rate_limited' },
      );

      const ownerTracking = await orderModel.findTrackingForOrder(
        ids.orders[0],
        ids.student,
      );
      assert.equal(ownerTracking.tracking.location.latitude, 6.5244);
      assert.equal(
        await orderModel.findTrackingForOrder(ids.orders[0], ids.riderA),
        null,
      );

      await pool.query(
        `UPDATE delivery_locations
         SET expires_at = now() - interval '1 second'
         WHERE job_id = $1`,
        [ids.jobs[0]],
      );
      assert.equal(await riderModel.cleanupExpiredLocations(), 1);
      const expiredTracking = await orderModel.findTrackingForOrder(
        ids.orders[0],
        ids.student,
      );
      assert.equal(expiredTracking.tracking.location, null);

      await riderService.updateLocationConsent(ids.jobs[0], winnerId, false);
      assert.equal(
        (
          await riderService.recordLocation(ids.jobs[0], winnerId, {
            latitude: 6.5245,
            longitude: 3.3793,
          })
        ).kind,
        'not_consented',
      );
      const revokedTracking = await orderModel.findTrackingForOrder(
        ids.orders[0],
        ids.student,
      );
      assert.equal(revokedTracking.tracking.location, null);

      const order = await orderService.getOrderForUser(
        ids.orders[0],
        ids.student,
      );
      assert.ok(order.delivery_ticket?.token);
      assert.equal(
        (
          await riderService.validateDeliveryTicket(
            ids.jobs[0],
            winnerId,
            order.delivery_ticket.token,
          )
        ).kind,
        'validated',
      );
      assert.equal(
        (
          await riderService.completeDelivery(
            ids.jobs[0],
            winnerId,
            order.delivery_code,
          )
        ).kind,
        'completed',
      );
      assert.equal(
        (
          await riderService.completeDelivery(
            ids.jobs[0],
            winnerId,
            order.delivery_code,
          )
        ).kind,
        'inactive',
      );
      assert.deepEqual(await riderModel.getEarnings(winnerId), {
        balance_kobo: '1500',
        earned_kobo: '1500',
        paid_kobo: '0',
        completed_jobs: 1,
      });

      const payoutReferences = [
        `rider-test-payout-${crypto.randomUUID()}`,
        `rider-test-payout-${crypto.randomUUID()}`,
      ];
      const payouts = await Promise.all(
        payoutReferences.map((reference) =>
          riderService.recordPayout({
            riderId: winnerId,
            staffId: ids.staff,
            amountKobo: '1000',
            reference,
          }),
        ),
      );
      assert.equal(payouts.filter((result) => result.kind === 'recorded').length, 1);
      assert.equal(
        payouts.filter((result) => result.kind === 'insufficient_balance').length,
        1,
      );
      const duplicateReference = `rider-test-payout-${crypto.randomUUID()}`;
      const duplicatePayouts = await Promise.all([
        riderService.recordPayout({
          riderId: winnerId,
          staffId: ids.staff,
          amountKobo: '100',
          reference: duplicateReference,
        }),
        riderService.recordPayout({
          riderId: winnerId,
          staffId: ids.staff,
          amountKobo: '100',
          reference: duplicateReference,
        }),
      ]);
      assert.equal(
        duplicatePayouts.filter((result) => result.kind === 'recorded').length,
        1,
      );
      assert.equal(
        duplicatePayouts.filter((result) => result.kind === 'duplicate_reference').length,
        1,
      );
      assert.equal(
        (await riderService.setAvailability(winnerId, false)).kind,
        'updated',
      );
    } finally {
      const cleanup = await pool.connect();
      try {
        await cleanup.query('BEGIN');
        await cleanup.query(
          'DELETE FROM rider_ledger_entries WHERE rider_user_id = ANY($1::uuid[])',
          [allUserIds],
        );
        await cleanup.query('DELETE FROM shop_ledger_entries WHERE shop_id = $1', [
          ids.shop,
        ]);
        await cleanup.query('DELETE FROM order_status_events WHERE order_id = ANY($1::uuid[])', [
          ids.orders,
        ]);
        await cleanup.query('DELETE FROM delivery_jobs WHERE id = ANY($1::uuid[])', [
          ids.jobs,
        ]);
        await cleanup.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [
          ids.orders,
        ]);
        await cleanup.query('DELETE FROM quotes WHERE id = ANY($1::uuid[])', [
          ids.quotes,
        ]);
        await cleanup.query('DELETE FROM uploads WHERE id = $1', [ids.upload]);
        await cleanup.query('DELETE FROM shops WHERE id = $1', [ids.shop]);
        await cleanup.query(
          'DELETE FROM rider_ledger_accounts WHERE rider_user_id = ANY($1::uuid[])',
          [allUserIds],
        );
        await cleanup.query(
          'DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])',
          [allUserIds],
        );
        await cleanup.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [
          allUserIds,
        ]);
        await cleanup.query('COMMIT');
      } catch (error) {
        await cleanup.query('ROLLBACK');
        throw error;
      } finally {
        cleanup.release();
      }
    }
  },
);
