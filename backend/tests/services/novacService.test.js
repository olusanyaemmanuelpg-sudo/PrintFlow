process.env.NOVAC_TEST_PUBLIC_KEY = 'nc_testpk_unit-test';
process.env.NOVAC_TEST_SECRET_KEY = 'nc_testsk_unit-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const paymentsModule = require('../../src/modules/payments');

const transactionReference = `PF-${'a'.repeat(36)}`;

test('initiates hosted checkout with the server amount and test public key', async (context) => {
  let request;
  context.mock.method(global, 'fetch', async (url, options) => {
    request = { url, options };
    return new Response(
      JSON.stringify({
        status: true,
        data: {
          transactionReference,
          amount: 12.34,
          paymentRedirectUrl: `https://www.app.novacpayment.com/pay/payments?reference=${transactionReference}`,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });

  const checkout = await paymentsModule.createNovacCheckout({
    amountKobo: '1234',
    currency: 'NGN',
    transactionReference,
    redirectUrl: 'https://printflow.example/#ticket?orderId=order-id',
    customer: {
      email: 'student@example.edu',
      firstName: 'Test',
      lastName: 'Student',
    },
    orderNumber: 'PF-1001',
    orderId: '00000000-0000-4000-8000-000000000001',
  });

  assert.equal(request.url, 'https://api.novacpayment.com/api/v1/initiate');
  assert.equal(request.options.headers.Authorization, 'Bearer nc_testpk_unit-test');
  const body = JSON.parse(request.options.body);
  assert.equal(body.amount, 12.34);
  assert.equal(body.transactionReference, transactionReference);
  assert.equal(body.currency, 'NGN');
  assert.equal(typeof body.metaData, 'string');
  assert.equal(checkout.transactionReference, transactionReference);
  assert.match(checkout.checkoutUrl, /^https:\/\/www\.app\.novacpayment\.com\//);
});

test('verifies transactions with the test secret key', async (context) => {
  let request;
  context.mock.method(global, 'fetch', async (url, options) => {
    request = { url, options };
    return new Response(
      JSON.stringify({
        status: true,
        data: {
          transactionReference,
          amount: 12.34,
          currency: 'NGN',
          domain: 'test',
          status: 'successful',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });

  const transaction =
    await paymentsModule.verifyNovacTransaction(transactionReference);

  assert.equal(
    request.url,
    `https://api.novacpayment.com/api/v1/checkout/${transactionReference}/verify`,
  );
  assert.equal(request.options.headers.Authorization, 'Bearer nc_testsk_unit-test');
  assert.equal(transaction.status, 'successful');
});

test('rejects unsafe checkout redirects and handles kobo conversion', async (context) => {
  context.mock.method(global, 'fetch', async () => new Response(
    JSON.stringify({
      status: true,
      data: {
        transactionReference,
        amount: 12.34,
        paymentRedirectUrl: 'https://attacker.example/pay',
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  ));

  await assert.rejects(
    paymentsModule.createNovacCheckout({
      amountKobo: '1234',
      currency: 'NGN',
      transactionReference,
      redirectUrl: 'https://printflow.example',
      customer: {
        email: 'student@example.edu',
        firstName: 'Test',
        lastName: 'Student',
      },
      orderNumber: 'PF-1001',
      orderId: '00000000-0000-4000-8000-000000000001',
    }),
    { code: 'NOVAC_INVALID_RESPONSE' },
  );
  assert.equal(paymentsModule.koboToMajorUnits('1234'), 12.34);
  assert.equal(paymentsModule.majorUnitsToKobo('12.34'), 1234);
  assert.equal(paymentsModule.majorUnitsToKobo('12.345'), null);
});
