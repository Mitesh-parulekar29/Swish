const jwt = require('jsonwebtoken');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || typeof secret !== 'string' || !secret.trim()) {
    throw new Error('JWT_SECRET environment variable is not configured');
  }
  return secret;
}

// Signs a JWT containing the user's id, role, and tokenVersion for revocation support.
const generateToken = (user) => {
  const secret = getJwtSecret();
  return jwt.sign(
    {
      id: String(user._id),
      role: user.role,
      tv: user.tokenVersion ?? 0,
    },
    secret,
    {
      algorithm: 'HS256',
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    }
  );
};

module.exports = generateToken;
module.exports.getJwtSecret = getJwtSecret;
