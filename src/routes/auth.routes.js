const express = require('express');
const authController = require('../controllers/auth.controller');
const authenticate = require('../middleware/authenticate');

const router = express.Router();

router.post('/login', authController.login);
router.get('/me', authenticate, authController.getMe);

module.exports = router;
