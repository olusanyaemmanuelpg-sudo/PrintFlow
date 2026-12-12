const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateQuote } = require('../../src/services/quoteService');

test('calculates print, binding, and delivery totals from kobo prices', () => {
  const amounts = calculateQuote(
    {
      black_white_per_page_kobo: '2000',
      colour_per_page_kobo: '12000',
      spiral_per_copy_kobo: '40000',
      hardcover_per_copy_kobo: '200000',
    },
    {
      print_type: 'black_white',
      paper_size: 'A5',
      page_count: 24,
      copies: 2,
      binding: 'spiral',
      fulfillment_mode: 'delivery',
      destination: 'Angola Hall',
    },
  );

  assert.deepEqual(amounts, {
    printing_kobo: '57600',
    binding_kobo: '80000',
    subtotal_kobo: '137600',
    delivery_fee_kobo: '30000',
    total_kobo: '167600',
  });
});
