const { Router } = require('express');
const { getMe } = require('../controllers/userController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();

router.get('/me', authenticate, getMe);

module.exports = router;
