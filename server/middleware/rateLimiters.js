const rateLimit = require('express-rate-limit');

const parseLimit = (envKey, fallback) => {
  const value = Number.parseInt(process.env[envKey] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => parseLimit('API_RATE_LIMIT_MAX', 300),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many requests, please try again later',
  },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => parseLimit('AUTH_RATE_LIMIT_MAX', 25),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many authentication attempts, please try again later',
  },
});

module.exports = { apiLimiter, authLimiter };
