const User = require('../models/User');
const CampusMember = require('../models/CampusMember');
const generateToken = require('../utils/generateToken');
const generateUsername = require('../utils/generateUsername');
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

    const existingUser = await User.findOne({ email });
    if (existingUser) {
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

    const user = await User.create({
      name,
      email,
      password,
      role: assignedRole,
      username,
      department: department ?? rosterMember?.department ?? '',
      course: course ?? '',
      batch: batch ?? '',
      isVerified: false,
      verificationStatus: 'pending',
      verificationMethod,
    });

    return res.status(201).json({
      success: true,
      message: 'Registration submitted. An administrator must approve your campus account before you can sign in.',
      data: {
        user: user.toPublicJSON({ includeEmail: true }),
        verificationRequired: true,
        verificationMethod,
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

    if (!user.isVerified) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_UNVERIFIED',
        message: 'Your campus account must be approved by an administrator before logging in',
      });
    }

    user.lastActiveAt = new Date();
    await user.save();

    const token = generateToken(user);

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        token,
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

module.exports = {
  getVerificationConfig,
  register,
  login,
  logout,
  getMe,
};
