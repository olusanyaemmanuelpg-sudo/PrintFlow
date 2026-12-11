const { Router } = require('express');
const {
  getMe,
  updateMe,
  verifyPhoneChange,
} = require('../controllers/userController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();

router.get('/me', authenticate, getMe);
router.patch('/me', authenticate, updateMe);
router.post('/me/phone/verify', authenticate, verifyPhoneChange);

module.exports = router;
