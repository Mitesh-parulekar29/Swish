const express = require('express');
const {
  getVerificationConfig,
  register,
  login,
  logout,
  getMe,
  verifyEmail,
  resendVerification,
  changePassword,
  deactivateAccount,
  deleteAccount,
} = require('../controllers/authController');
const authMiddleware = require('../middleware/authMiddleware');
const { authenticateAllowUnverified } = authMiddleware;
const { authLimiter } = require('../middleware/rateLimiters');
const {
  validateRegisterInput,
  validateLoginInput,
  validateChangePasswordInput,
  validateAccountActionInput,
} = require('../middleware/validateAuth');

const router = express.Router();

router.get('/verification-config', getVerificationConfig);
router.post('/register', authLimiter, validateRegisterInput, register);
router.post('/login', authLimiter, validateLoginInput, login);
router.post('/verify-email', authLimiter, verifyEmail);
router.post('/resend-verification', authLimiter, resendVerification);
router.post('/change-password', authLimiter, authMiddleware, validateChangePasswordInput, changePassword);
router.post('/deactivate', authLimiter, authMiddleware, validateAccountActionInput(false), deactivateAccount);
router.post('/delete-account', authLimiter, authMiddleware, validateAccountActionInput(true), deleteAccount);
router.post('/logout', authenticateAllowUnverified, logout);
router.get('/me', authMiddleware, getMe);

module.exports = router;
