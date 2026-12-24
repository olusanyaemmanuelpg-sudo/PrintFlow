const { createQuotesRoutes } = require('./internal/quotes.routes');
const quotesService = require('./internal/quotes.service');
const quotesController = require('./internal/quotes.controller');

/**
 * Public entrypoint for the quotes module.
 */
module.exports = {
  createRoutes: createQuotesRoutes,
  DELIVERY_FEES_KOBO: quotesService.DELIVERY_FEES_KOBO,
  PAPER_SIZE_FACTOR: quotesService.PAPER_SIZE_FACTOR,
  calculateQuote: quotesService.calculateQuote,
  createQuote: quotesService.createQuote,
  findQuoteForOrder: quotesService.findQuoteForOrder,
  validateQuoteInput: quotesController.validateQuoteInput,
};
