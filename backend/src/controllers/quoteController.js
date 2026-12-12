const quoteService = require('../services/quoteService');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DESTINATIONS = new Set([
  'Angola Hall',
  'Mozambique Hall',
  'Moremi Hall',
  'Awolowo Hall',
  'Fajuyi Hall',
  'Off campus, Ile-Ife',
]);

function validateQuoteInput(body) {
  return (
    UUID_PATTERN.test(body?.shop_id || '') &&
    UUID_PATTERN.test(body?.upload_id || '') &&
    ['black_white', 'colour'].includes(body?.print_type) &&
    ['A5', 'A4', 'A3'].includes(body?.paper_size) &&
    Number.isInteger(body?.page_count) &&
    body.page_count >= 1 &&
    body.page_count <= 1000 &&
    Number.isInteger(body?.copies) &&
    body.copies >= 1 &&
    body.copies <= 50 &&
    ['none', 'spiral', 'hardcover'].includes(body?.binding) &&
    ['pickup', 'delivery'].includes(body?.fulfillment_mode) &&
    (body.fulfillment_mode === 'pickup' ||
      DESTINATIONS.has(body.destination))
  );
}

async function createQuote(req, res, next) {
  if (!validateQuoteInput(req.body)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_QUOTE',
        message: 'Check the shop, uploaded file, print specifications, and destination.',
      },
    });
  }
  try {
    const result = await quoteService.createQuote(
      req.authUser.id,
      req.body,
    );
    if (result.kind === 'shop_unavailable') {
      return res.status(409).json({
        error: {
          code: 'SHOP_UNAVAILABLE',
          message: 'This shop is no longer available for quotes.',
        },
      });
    }
    if (result.kind === 'upload_unavailable') {
      return res.status(409).json({
        error: {
          code: 'UPLOAD_NOT_READY',
          message: 'Upload a file that has passed the malware scan.',
        },
      });
    }
    return res.status(201).json({ quote: result.quote });
  } catch (error) {
    return next(error);
  }
}

module.exports = { createQuote, validateQuoteInput };
