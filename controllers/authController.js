const crypto = require('crypto');
const User = require('../models/User');
const { signToken } = require('../utils/jwt');
const { isNonEmptyString } = require('../utils/validators');
const { sendPasswordResetEmail } = require('../utils/email');

function safeTimingCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

exports.register = async (req, res, next) => {
  try {
    const { name, email, password, role, area, adminInviteCode } = req.body || {};

    if (!isNonEmptyString(name) || !isNonEmptyString(email) || !isNonEmptyString(password)) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and password are required.',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const requestedRole = isNonEmptyString(role) ? role.trim().toLowerCase() : 'customer';
    if (!['customer', 'provider', 'admin'].includes(requestedRole)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Allowed roles: customer, provider, admin.',
      });
    }

    if (requestedRole === 'admin') {
      const configuredInviteCode = process.env.ADMIN_INVITE_CODE;
      if (!isNonEmptyString(configuredInviteCode)) {
        return res.status(403).json({
          success: false,
          message: 'Admin registration is disabled until ADMIN_INVITE_CODE is configured.',
        });
      }
      if (!isNonEmptyString(adminInviteCode) || !safeTimingCompare(adminInviteCode.trim(), configuredInviteCode.trim())) {
        return res.status(403).json({
          success: false,
          message: 'Invalid admin invite code.',
        });
      }
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: requestedRole,
      area: isNonEmptyString(area) ? area.trim() : 'Gulshan-e-Iqbal',
    });

    const token = signToken(user);

    return res.status(201).json({
      success: true,
      message: 'Account registered successfully.',
      token,
      user,
    });
  } catch (err) {
    return next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (!isNonEmptyString(email) || !isNonEmptyString(password)) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
};

exports.getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user,
  });
};

exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (!isNonEmptyString(email)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your email address.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    // Return identical generic message when user does not exist to prevent account enumeration
    if (!user) {
      return res.status(200).json({
        success: true,
        message: 'If an account matches that email, password reset instructions have been sent.',
      });
    }

    const rawResetToken = user.createPasswordResetToken();
    await user.save({ validateBeforeSave: false });

    const clientOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const baseClientUrl = clientOrigins[0] || 'http://localhost:5173';
    const resetUrl = `${baseClientUrl.replace(/\/$/, '')}/reset-password/${rawResetToken}`;

    try {
      const mailResult = await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl,
      });

      return res.status(200).json({
        success: true,
        message: 'If an account matches that email, password reset instructions have been sent.',
        delivery: mailResult.delivered ? 'email' : 'console-fallback',
      });
    } catch (mailError) {
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;
      await user.save({ validateBeforeSave: false });
      return next(mailError);
    }
  } catch (err) {
    return next(err);
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const { token } = req.params;
    const { password } = req.body || {};

    if (!isNonEmptyString(token) || !isNonEmptyString(password) || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'A valid reset token and a new password (min 6 characters) are required.',
      });
    }

    const hashedToken = crypto
      .createHash('sha256')
      .update(token.trim())
      .digest('hex');

    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    }).select('+resetPasswordToken +resetPasswordExpire');

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Password reset token is invalid or has expired.',
      });
    }

    user.password = password;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    const authToken = signToken(user);

    return res.status(200).json({
      success: true,
      message: 'Password has been reset successfully.',
      token: authToken,
      user: user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
};
