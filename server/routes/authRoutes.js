const express = require('express');
const {
  getVerificationConfig,
  register,
  login,
  logout,
  getMe,
} = require('../controllers/authController');
const authMiddleware = require('../middleware/authMiddleware');
const { authenticateAllowUnverified } = authMiddleware;
const { authLimiter } = require('../middleware/rateLimiters');
const {
  validateRegisterInput,
  validateLoginInput,
} = require('../middleware/validateAuth');

const router = express.Router();

router.get('/verification-config', getVerificationConfig);
router.post('/register', authLimiter, validateRegisterInput, register);
router.post('/login', authLimiter, validateLoginInput, login);
router.post('/logout', authenticateAllowUnverified, logout);
router.get('/me', authMiddleware, getMe);
router.put('/change-password', authLimiter, authMiddleware, changePassword);

module.exports = router;