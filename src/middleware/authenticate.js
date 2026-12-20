const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { AppError } = require('../middleware/errorHandler');

/**
 * Verifies the Bearer JWT from the Authorization header and attaches
 * { userId, organisationId, role } to req.user.
 */
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('Authentication required', 401));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new AppError('Authentication required', 401));
  }

  try {
    const decoded = jwt.verify(token, config.jwt.secret);

    if (!decoded.userId || !decoded.organisationId || !decoded.role) {
      return next(new AppError('Invalid token payload', 401));
    }

    req.user = {
      userId: decoded.userId,
      organisationId: decoded.organisationId,
      role: decoded.role,
    };

    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(new AppError('Token expired', 401));
    }
    return next(new AppError('Invalid token', 401));
  }
}

module.exports = authenticate;
