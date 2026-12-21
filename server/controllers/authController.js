const User = require('../models/User');
const CampusMember = require('../models/CampusMember');
const generateToken = require('../utils/generateToken');
const generateUsername = require('../utils/generateUsername');
const {
  hashToken,
  issueVerificationToken,
  sendVerificationEmail,
} = require('../utils/emailVerification');
const { hasAnotherActiveAdmin, purgeUserAccount } = require('../utils/accountDeletion');
const {
  getAllowedDomains,
  getVerificationMode,
  isEmailDomainAllowed,
  getPublicCampusConfig,
} = require('../config/campusConfig');

// GET /api/auth/verification-config
const getVerificationConfig = (req, res) => {
  return res.status(200).json({
    success: true,
    data: getPublicCampusConfig(),
  });
};

// POST /api/auth/register
// Creates a new unverified campus user. Never grants admin role and never issues a JWT.
const register = async (req, res) => {
  try {
    const { name, email, password, requestedRole, department, course, batch } = req.validatedBody;

    const existingUser = await User.findOne({ email }).select(
      '+emailVerificationToken +emailVerificationExpires'
    );
    // An earlier signup that never confirmed its email (and was never approved) may retry below.
    if (existingUser && (existingUser.emailVerified !== false || existingUser.isVerified)) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      });
    }

    const mode = getVerificationMode();
    const domainAllowed = isEmailDomainAllowed(email);
    const rosterMember = await CampusMember.findOne({ email, isActive: true });
    const rosterAllowed = Boolean(rosterMember);

    let eligible = false;
    if (mode === 'domain') {
      eligible = domainAllowed;
    } else if (mode === 'roster') {
      eligible = rosterAllowed;
    } else if (mode === 'domain_or_roster') {
      eligible = domainAllowed || rosterAllowed;
    } else if (mode === 'domain_and_roster') {
      eligible = domainAllowed && rosterAllowed;
    } else if (mode === 'admin_approval') {
      eligible = true;
    }

    if (!eligible) {
      const domainsConfigured = getAllowedDomains().length > 0;
      const reason =
        mode === 'domain' && !domainsConfigured
          ? 'Campus registration requires institutional email domains to be configured by an administrator.'
          : 'Registration is restricted to verified campus members. Use an approved institutional email or request campus roster approval.';
      return res.status(403).json({
        success: false,
        code: 'CAMPUS_ELIGIBILITY_REQUIRED',
        message: reason,
      });
    }

    if (rosterMember) {
      if (rosterMember.claimedBy) {
        return res.status(409).json({
          success: false,
          message: 'This campus roster entry has already been registered',
        });
      }
      if (requestedRole && requestedRole !== rosterMember.role) {
        return res.status(403).json({
          success: false,
          code: 'ROLE_MISMATCH',
          message: 'Requested role does not match your campus roster designation',
        });
      }
    }

    const assignedRole = rosterMember ? rosterMember.role : requestedRole || 'student';
    const verificationMethod =
      mode === 'admin_approval' && !domainAllowed && !rosterAllowed
        ? 'admin_approval'
        : rosterAllowed
          ? 'campus_roster'
          : 'domain_email';

    const username = await generateUsername(email);

    const fields = {
      name,
      password,
      role: assignedRole,
      department: department ?? rosterMember?.department ?? '',
      course: course ?? '',
      batch: batch ?? '',
      isVerified: false,
      verificationStatus: 'pending',
      verificationMethod,
      emailVerified: false,
    };

    let user;
    if (existingUser) {
      user = existingUser;
      Object.assign(user, fields);
    } else {
      user = new User({ ...fields, email, username });
    }

    const rawToken = issueVerificationToken(user);
    await user.save();

    let emailSent = true;
    try {
      await sendVerificationEmail(user, rawToken);
    } catch (mailError) {
      emailSent = false;
      console.error('VERIFICATION EMAIL ERROR:', mailError.message);
    }

    return res.status(201).json({
      success: true,
      message: emailSent
        ? 'Registration submitted. Verify your email using the link we sent, then wait for an administrator to approve your campus account.'
        : 'Registration submitted, but the verification email could not be sent. Use "Resend link" on the sign-in page.',
      data: {
        user: user.toPublicJSON({ includeEmail: true }),
        verificationRequired: true,
        verificationMethod,
        emailVerificationRequired: true,
        emailSent,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      });
    }
    console.error('REGISTER ERROR:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Something went wrong during registration',
    });
  }
};

// POST /api/auth/login
// Authenticates an existing verified user and returns a JWT + user profile.
const login = async (req, res) => {
  try {
    const { email, password } = req.validatedBody;

    // password has `select: false` on the schema, so it must be explicitly requested.
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
    }

    if (user.isSuspended) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account has been suspended',
      });
    }

    if (user.emailVerified === false) {
      return res.status(403).json({
        success: false,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email using the link we sent before signing in',
      });
    }

    if (!user.isVerified) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_UNVERIFIED',
        message: 'Your campus account must be approved by an administrator before logging in',
      });
    }

    // Signing in is how a self-deactivated account comes back.
    const reactivated = Boolean(user.isDeactivated);
    if (reactivated) {
      user.isDeactivated = false;
      user.deactivatedAt = null;
    }

    user.lastActiveAt = new Date();
    await user.save();

    const token = generateToken(user);

    return res.status(200).json({
      success: true,
      message: reactivated ? 'Welcome back! Your account has been reactivated' : 'Login successful',
      data: {
        token,
        reactivated,
        user: user.toPublicJSON({ includeEmail: true }),
      },
    });
  } catch (error) {
    console.error('LOGIN ERROR:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Something went wrong during login',
    });
  }
};

// POST /api/auth/logout
// Revokes all previously issued JWTs for the current user by bumping tokenVersion.
const logout = async (req, res) => {
  try {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();
    return res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    console.error('LOGOUT ERROR:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to log out',
    });
  }
};

// GET /api/auth/me
// Returns the currently authenticated verified user.
const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    message: 'Authenticated user retrieved successfully',
    data: {
      user: req.user.toPublicJSON({ includeEmail: true }),
    },
  });
};

// POST /api/auth/verify-email   { token }
const verifyEmail = async (req, res) => {
  try {
    const token = req.body?.token;
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) {
      return res.status(400).json({ success: false, message: 'Invalid verification link' });
    }

    const user = await User.findOne({
      emailVerificationToken: hashToken(token),
      emailVerificationExpires: { $gt: new Date() },
    }).select('+emailVerificationToken +emailVerificationExpires');

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'This verification link is invalid or has expired',
      });
    }

    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save();

    return res.status(200).json({
      success: true,
      message: user.isVerified
        ? 'Email verified. You can now sign in.'
        : 'Email verified. An administrator still needs to approve your campus account before you can sign in.',
      data: { approved: Boolean(user.isVerified) },
    });
  } catch (error) {
    console.error('VERIFY EMAIL ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Something went wrong while verifying' });
  }
};

// POST /api/auth/resend-verification   { email }
// Answers identically for every input so it cannot be used to discover registered emails.
const resendVerification = async (req, res) => {
  const generic = {
    success: true,
    message: 'If that account exists and still needs verification, a new link has been sent.',
  };
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    if (!email || email.length > 254) return res.status(200).json(generic);

    const user = await User.findOne({ email }).select(
      '+emailVerificationToken +emailVerificationExpires'
    );
    if (!user || user.emailVerified !== false || user.isSuspended) {
      return res.status(200).json(generic);
    }

    const rawToken = issueVerificationToken(user);
    await user.save();
    await sendVerificationEmail(user, rawToken);

    return res.status(200).json(generic);
  } catch (error) {
    console.error('RESEND VERIFICATION ERROR:', error.message);
    return res.status(200).json(generic);
  }
};

// POST /api/auth/change-password   { currentPassword, newPassword }
// Revokes every older session (tokenVersion bump) and returns a fresh token for this one.
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.validatedBody;

    const user = await User.findById(req.user._id).select('+password');
    if (!user || !(await user.comparePassword(currentPassword))) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect',
      });
    }

    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Password updated',
      data: { token: generateToken(user) },
    });
  } catch (error) {
    console.error('CHANGE PASSWORD ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update password' });
  }
};

// Re-checks the password and the last-admin rule shared by deactivate + delete.
const confirmAccountAction = async (req, res) => {
  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(req.validatedBody.password))) {
    res.status(401).json({
      success: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Password is incorrect',
    });
    return null;
  }
  if (user.role === 'admin' && !(await hasAnotherActiveAdmin(user._id))) {
    res.status(409).json({
      success: false,
      code: 'LAST_ADMIN',
      message: 'You are the only active administrator. Make another admin before leaving.',
    });
    return null;
  }
  return user;
};

// Signs the user out on every device, including live socket connections.
const endAllSessions = (req, userId) => {
  req.app.get('io')?.in(`user:${String(userId)}`).disconnectSockets(true);
};

// POST /api/auth/deactivate   { password }
const deactivateAccount = async (req, res) => {
  try {
    const user = await confirmAccountAction(req, res);
    if (!user) return undefined;

    user.isDeactivated = true;
    user.deactivatedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    endAllSessions(req, user._id);

    return res.status(200).json({
      success: true,
      message: 'Account deactivated. Sign in any time to reactivate it.',
    });
  } catch (error) {
    console.error('DEACTIVATE ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to deactivate account' });
  }
};

// POST /api/auth/delete-account   { password, confirmation: 'DELETE' }
const deleteAccount = async (req, res) => {
  try {
    const user = await confirmAccountAction(req, res);
    if (!user) return undefined;

    await purgeUserAccount(user);
    endAllSessions(req, user._id);

    return res.status(200).json({ success: true, message: 'Your account has been permanently deleted.' });
  } catch (error) {
    console.error('DELETE ACCOUNT ERROR:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete account completely. Please try again.',
    });
  }
};

module.exports = {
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
};
