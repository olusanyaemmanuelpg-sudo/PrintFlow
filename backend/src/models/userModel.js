/**
 * Temporary legacy forwarding shim during modular-monolith migration.
 * Preserves existing test mocks on `userModel` until caller tests migrate to `modules/users`.
 * New application code must import from `src/modules/users` instead.
 */
module.exports = require('../modules/users/internal/users.repository');
