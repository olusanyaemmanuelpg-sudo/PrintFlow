const { Router } = require('express');
const {
  demoLogin,
  getDemoAccounts,
  login,
  logout,
  refresh,
  register,
  forgotPassword,
  resetPassword,
  resendPhoneVerification,
  verifyPhone,
} = require('../controllers/authController');
const { authenticate } = require('../middleware/authenticate');
const { requireSameOrigin } = require('../middleware/requireSameOrigin');

const router = Router();

router.post('/register', register);
router.post('/verify-phone', verifyPhone);
router.post('/verify-phone/resend', resendPhoneVerification);
router.post('/login', login);
router.get('/demo-accounts', getDemoAccounts);
router.post('/demo-login', demoLogin);
router.post('/password/forgot', forgotPassword);
router.post('/password/reset', resetPassword);
router.post('/refresh', requireSameOrigin, refresh);
router.post('/logout', authenticate, logout);

module.exports = router;
