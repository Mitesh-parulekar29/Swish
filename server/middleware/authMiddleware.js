const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getJwtSecret } = require('../utils/generateToken');

function extractBearerToken(authHeader) {
  if (typeof authHeader !== 'string' || !authHeader.trim()) {
    return null;
  }
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2) {
    return null;
  }
  const [scheme, token] = parts;
  if (scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token;
}

async function authenticateRequest(req, res, next, { allowUnverified = false } = {}) {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      return res.status(401).json({
        success: false,
        code: 'NO_TOKEN',
        message: 'Not authorized, no token provided',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          code: 'TOKEN_EXPIRED',
          message: 'Not authorized, token expired',
        });
      }
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Not authorized, invalid token',
      });
    }

    if (!decoded || !decoded.id) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Not authorized, invalid token payload',
      });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Not authorized, user no longer exists',
      });
    }

    const tokenVersion = Number.isInteger(decoded.tv) ? decoded.tv : 0;
    const currentVersion = Number.isInteger(user.tokenVersion) ? user.tokenVersion : 0;
    if (tokenVersion !== currentVersion) {
      return res.status(401).json({
        success: false,
        code: 'TOKEN_REVOKED',
        message: 'Not authorized, session is no longer valid',
      });
    }

    if (user.isSuspended) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account has been suspended',
      });
    }

    if (user.isDeactivated) {
      return res.status(401).json({
        success: false,
        code: 'ACCOUNT_DEACTIVATED',
        message: 'This account is deactivated. Sign in again to reactivate it',
      });
    }

    if (!allowUnverified && !user.isVerified) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_UNVERIFIED',
        message: 'Campus verification is required before accessing this resource',
      });
    }

    req.user = user;
    req.tokenPayload = decoded;
    return next();
  } catch (error) {
    console.error('AUTH MIDDLEWARE ERROR:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Something went wrong while authenticating',
    });
  }
}

// Protects routes by requiring a valid JWT and a verified, active user.
const authMiddleware = (req, res, next) => authenticateRequest(req, res, next);

// Allows logout or verification status checks even if verification state changed.
const authenticateAllowUnverified = (req, res, next) =>
  authenticateRequest(req, res, next, { allowUnverified: true });

// Explicit guard ensuring authenticated user has completed campus verification.
const requireVerified = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      code: 'NO_TOKEN',
      message: 'Not authorized',
    });
  }
  if (!req.user.isVerified) {
    return res.status(403).json({
      success: false,
      code: 'ACCOUNT_UNVERIFIED',
      message: 'Campus verification is required before accessing this resource',
    });
  }
  return next();
};

// Role-based access control middleware (checks DB-backed req.user.role).
const authorize = (...allowedRoles) => {
  const allowed = new Set(allowedRoles);
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: 'NO_TOKEN',
        message: 'Not authorized',
      });
    }
    if (req.user.isSuspended) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account has been suspended',
      });
    }
    if (!req.user.isVerified) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_UNVERIFIED',
        message: 'Campus verification is required before accessing this resource',
      });
    }
    if (!allowed.has(req.user.role)) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'Access denied: insufficient permissions',
      });
    }
    return next();
  };
};

module.exports = authMiddleware;
module.exports.authMiddleware = authMiddleware;
module.exports.authenticateAllowUnverified = authenticateAllowUnverified;
module.exports.requireVerified = requireVerified;
module.exports.authorize = authorize;
