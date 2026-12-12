const { Router } = require('express');
const { createUpload, completeUpload, downloadUpload } = require('../controllers/uploadController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();

router.post('/uploads', authenticate, createUpload);

router.post('/uploads/:uploadId/complete', authenticate, completeUpload);

router.get('/uploads/:uploadId/download', authenticate, downloadUpload);

module.exports = router;
