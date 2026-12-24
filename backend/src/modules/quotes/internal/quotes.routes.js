const { Router } = require('express');
const { createQuote } = require('./quotes.controller');

/**
 * Builds the HTTP router for the quotes domain with injected auth middleware.
 */
function createQuotesRoutes({ authenticate }) {
  const router = Router();
  router.post('/quotes', authenticate, createQuote);
  return router;
}

module.exports = { createQuotesRoutes };
