const shopsModule = require('../../shops');
const uploadsModule = require('../../uploads');
const quotesRepository = require('./quotes.repository');

const PAPER_SIZE_FACTOR = {
  A5: { numerator: 3, denominator: 5 },
  A4: { numerator: 1, denominator: 1 },
  A3: { numerator: 2, denominator: 1 },
};

const DELIVERY_FEES_KOBO = {
  'Angola Hall': 30_000,
  'Mozambique Hall': 30_000,
  'Moremi Hall': 30_000,
  'Awolowo Hall': 40_000,
  'Fajuyi Hall': 40_000,
  'Off campus, Ile-Ife': 80_000,
};

function calculateQuote(prices, input) {
  const rate = BigInt(
    input.print_type === 'colour'
      ? prices.colour_per_page_kobo
      : prices.black_white_per_page_kobo,
  );
  const factor = PAPER_SIZE_FACTOR[input.paper_size];
  const copies = BigInt(input.copies);
  const printNumerator =
    rate * BigInt(input.page_count) * copies * BigInt(factor.numerator);
  const printingKobo =
    (printNumerator + BigInt(Math.floor(factor.denominator / 2))) /
    BigInt(factor.denominator);
  const bindingRate =
    input.binding === 'spiral'
      ? BigInt(prices.spiral_per_copy_kobo)
      : input.binding === 'hardcover'
        ? BigInt(prices.hardcover_per_copy_kobo)
        : 0n;
  const bindingKobo = bindingRate * copies;
  const deliveryFeeKobo = BigInt(
    input.fulfillment_mode === 'delivery'
      ? DELIVERY_FEES_KOBO[input.destination]
      : 0,
  );

  return {
    printing_kobo: String(printingKobo),
    binding_kobo: String(bindingKobo),
    subtotal_kobo: String(printingKobo + bindingKobo),
    delivery_fee_kobo: String(deliveryFeeKobo),
    total_kobo: String(printingKobo + bindingKobo + deliveryFeeKobo),
  };
}

async function createQuote(userId, input) {
  const [prices, upload] = await Promise.all([
    shopsModule.findApprovedOnlineShopWithPrices(input.shop_id),
    uploadsModule.findCleanUploadForQuote(userId, input.upload_id),
  ]);
  if (!prices) return { kind: 'shop_unavailable' };
  if (!upload) return { kind: 'upload_unavailable' };

  const amounts = calculateQuote(prices, input);
  const specs = {
    upload_id: input.upload_id,
    print_type: input.print_type,
    paper_size: input.paper_size,
    page_count: input.page_count,
    copies: input.copies,
    binding: input.binding,
    fulfillment_mode: input.fulfillment_mode,
    destination:
      input.fulfillment_mode === 'delivery' ? input.destination : null,
    line_items: {
      printing_kobo: amounts.printing_kobo,
      binding_kobo: amounts.binding_kobo,
    },
  };
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const quote = await quotesRepository.insertQuote({
    userId,
    shopId: prices.shop_id,
    priceVersion: prices.version,
    specs,
    subtotalKobo: amounts.subtotal_kobo,
    deliveryFeeKobo: amounts.delivery_fee_kobo,
    totalKobo: amounts.total_kobo,
    expiresAt,
  });
  return {
    kind: 'created',
    quote: {
      ...quote,
      shop_name: prices.shop_name,
      line_items: {
        printing_kobo: amounts.printing_kobo,
        binding_kobo: amounts.binding_kobo,
        delivery_fee_kobo: amounts.delivery_fee_kobo,
        total_kobo: amounts.total_kobo,
      },
    },
  };
}

function findQuoteForOrder(client, quoteId, userId) {
  return quotesRepository.findQuoteForOrder(client, quoteId, userId);
}

module.exports = {
  DELIVERY_FEES_KOBO,
  PAPER_SIZE_FACTOR,
  calculateQuote,
  createQuote,
  findQuoteForOrder,
};
