const User = require('../models/User');
const { verifyJwtToken } = require('../utils/jwt');

function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

async function verifyToken(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Missing Bearer token.',
      });
    }

    const decoded = verifyJwtToken(token);
    const user = await User.findById(decoded.sub);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User associated with this token no longer exists.',
      });
    }

    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication token.',
    });
  }
}

async function optionalAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (token) {
      const decoded = verifyJwtToken(token);
      const user = await User.findById(decoded.sub);
      if (user) {
        req.user = user;
      }
    }
  } catch (_err) {
    // Ignore invalid optional tokens so public endpoints remain accessible
  }
  return next();
}

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }
    return next();
  };
}

/**
 * Reusable ownership guard middleware.
 * @param {(req: import('express').Request) => Promise<string | string[] | null>} resolveOwnerIds
 * @param {{ allowAdmin?: boolean }} options
 */
function requireOwnership(resolveOwnerIds, options = { allowAdmin: true }) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required.',
        });
      }

      if (options.allowAdmin && req.user.role === 'admin') {
        return next();
      }

      const ownerResult = await resolveOwnerIds(req);
      if (!ownerResult) {
        return res.status(404).json({
          success: false,
          message: 'Requested resource was not found.',
        });
      }

      const ownerIds = Array.isArray(ownerResult)
        ? ownerResult.map((id) => id.toString())
        : [ownerResult.toString()];

      if (!ownerIds.includes(req.user._id.toString())) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden. You do not have permission to access this resource.',
        });
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  verifyToken,
  optionalAuth,
  authorizeRoles,
  requireOwnership,
};
