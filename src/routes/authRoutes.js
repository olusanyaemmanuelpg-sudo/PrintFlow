const { Router } = require('express');
const {
  login,
  logout,
  refresh,
  register,
  verifyEmail,
} = require('../controllers/authController');
const { authenticate } = require('../middleware/authenticate');
const { requireSameOrigin } = require('../middleware/requireSameOrigin');

const router = Router();

router.post('/register', register);
router.post('/verify-email', verifyEmail);
router.post('/login', login);
router.post('/refresh', requireSameOrigin, refresh);
router.post('/logout', authenticate, logout);

module.exports = router;
