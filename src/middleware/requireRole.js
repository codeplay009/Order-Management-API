const { AppError } = require('./errorHandler');

/**
 * Restricts route access to users whose verified role is in allowedRoles.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Insufficient permissions', 403));
    }

    return next();
  };
}

module.exports = requireRole;
