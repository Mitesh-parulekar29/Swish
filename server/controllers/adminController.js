const mongoose = require('mongoose');
const User = require('../models/User');
const { ROLES } = require('../models/User');
const CampusMember = require('../models/CampusMember');
const { ROSTER_ROLES } = require('../models/CampusMember');
const Post = require('../models/Post');
const Report = require('../models/Report');
const { REPORT_REASONS, REPORT_STATUSES } = require('../models/Report');
const generateUsername = require('../utils/generateUsername');
const { deletePostWithCleanup } = require('../utils/postCleanup');
const {
  EMAIL_REGEX,
  isPlainObject,
  validateNameAndEmail,
  validatePasswordStrength,
} = require('../middleware/validateAuth');

const CONTROL_CHARS_MULTILINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function toAdminUserJSON(user) {
  return {
    ...user.toPublicJSON({ includeEmail: true }),
    suspendedReason: user.suspendedReason || '',
    lastActiveAt: user.lastActiveAt || null,
  };
}

function serializeAdminReport(report, pendingCountsByPost = new Map()) {
  const postObj = report.post && typeof report.post === 'object' && report.post._id ? report.post : null;
  const authorObj =
    report.postAuthor && typeof report.postAuthor === 'object' && report.postAuthor._id
      ? report.postAuthor
      : null;
  const reporterObj =
    report.reporter && typeof report.reporter === 'object' && report.reporter._id ? report.reporter : null;
  const reviewerObj =
    report.reviewedBy && typeof report.reviewedBy === 'object' && report.reviewedBy._id
      ? report.reviewedBy
      : null;

  const postId = postObj ? String(postObj._id) : report.post ? String(report.post) : '';
  return {
    id: report._id,
    postId,
    reason: report.reason,
    description: report.description || '',
    status: report.status,
    moderationAction: report.moderationAction,
    moderationNotes: report.moderationNotes || '',
    reviewedAt: report.reviewedAt,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    pendingReportsForPost: pendingCountsByPost.get(postId) ?? (report.status === 'pending' ? 1 : 0),
    postExists: Boolean(postObj),
    post: {
      id: postId,
      caption: postObj ? postObj.caption || '' : report.postSnapshot?.caption || '',
      image: postObj ? postObj.image || '' : report.postSnapshot?.image || '',
      likesCount: postObj?.likes?.length || 0,
      commentsCount: postObj?.comments?.length || 0,
      createdAt: postObj?.createdAt || null,
    },
    postAuthor: authorObj
      ? {
          id: authorObj._id,
          name: authorObj.name,
          username: authorObj.username,
          profileImage: authorObj.profileImage || '',
          isSuspended: Boolean(authorObj.isSuspended),
        }
      : {
          id: report.postAuthor,
          name: '',
          username: report.postSnapshot?.authorUsername || 'unknown',
          profileImage: '',
          isSuspended: false,
        },
    reporter: reporterObj
      ? {
          id: reporterObj._id,
          name: reporterObj.name,
          username: reporterObj.username,
          email: reporterObj.email,
        }
      : null,
    reviewedBy: reviewerObj
      ? {
          id: reviewerObj._id,
          name: reviewerObj.name,
          username: reviewerObj.username,
        }
      : null,
  };
}

// GET /api/admin/users
const listUsers = async (req, res) => {
  try {
    const filter = {};
    if (typeof req.query.status === 'string') {
      if (req.query.status === 'suspended') {
        filter.isSuspended = true;
      } else if (['pending', 'verified', 'rejected'].includes(req.query.status)) {
        if (req.query.status === 'verified') {
          filter.isVerified = true;
        } else {
          filter.isVerified = false;
          filter.verificationStatus = req.query.status;
        }
      }
    }
    if (typeof req.query.role === 'string' && ROLES.includes(req.query.role)) {
      filter.role = req.query.role;
    }

    const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '50', 10) || 50));
    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        users: users.map(toAdminUserJSON),
        pagination: { page, limit, total },
      },
    });
  } catch (error) {
    console.error('ADMIN LIST USERS ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to retrieve users' });
  }
};

// POST /api/admin/users/admin
const provisionAdmin = async (req, res) => {
  try {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ success: false, message: 'Invalid request payload' });
    }

    const { name, email, password, department } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Name, email and password are required',
      });
    }

    const identity = validateNameAndEmail({ name, email });
    if (identity.error) {
      return res.status(400).json({ success: false, message: identity.error });
    }

    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError });
    }

    const existing = await User.findOne({ email: identity.email });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists',
      });
    }

    const username = await generateUsername(identity.email);
    const adminUser = await User.create({
      name: identity.name,
      email: identity.email,
      password,
      role: 'admin',
      username,
      department: typeof department === 'string' ? department.trim().slice(0, 80) : '',
      isVerified: true,
      verificationStatus: 'verified',
      verificationMethod: 'admin_provisioned',
      verifiedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: 'Administrator account provisioned successfully',
      data: {
        user: toAdminUserJSON(adminUser),
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists' });
    }
    console.error('PROVISION ADMIN ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to provision administrator account' });
  }
};

// PATCH /api/admin/users/:id/verify
const verifyUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const approved = req.body?.approved !== false;
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (approved) {
      user.isVerified = true;
      user.verificationStatus = 'verified';
      user.verificationMethod = user.verificationMethod || 'admin_approval';
      user.verifiedAt = new Date();
      await user.save();

      await CampusMember.updateOne(
        { email: user.email, isActive: true, claimedBy: null },
        { $set: { claimedBy: user._id, claimedAt: new Date() } }
      );
    } else {
      user.isVerified = false;
      user.verificationStatus = 'rejected';
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();
    }

    return res.status(200).json({
      success: true,
      message: approved ? 'User verified successfully' : 'User verification rejected',
      data: { user: toAdminUserJSON(user) },
    });
  } catch (error) {
    console.error('ADMIN VERIFY USER ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update verification status' });
  }
};

// PATCH /api/admin/users/:id/role
const updateUserRole = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }

    const role = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : '';
    if (!ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Role must be student, faculty, or admin',
      });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (req.user._id.equals(user._id) && role !== 'admin') {
      return res.status(400).json({
        success: false,
        message: 'You cannot demote your own administrator account',
      });
    }

    if (user.role === 'admin' && role !== 'admin') {
      const activeAdmins = await User.countDocuments({
        role: 'admin',
        isSuspended: false,
        isVerified: true,
      });
      if (activeAdmins <= 1) {
        return res.status(400).json({
          success: false,
          message: 'Cannot remove or demote the last active administrator',
        });
      }
    }

    user.role = role;
    // Revoke existing tokens so role changes take effect immediately on next login.
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'User role updated successfully',
      data: { user: toAdminUserJSON(user) },
    });
  } catch (error) {
    console.error('ADMIN UPDATE ROLE ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update user role' });
  }
};

// PATCH /api/admin/users/:id/suspend
const suspendUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    if (req.body !== undefined && !isPlainObject(req.body)) {
      return res.status(400).json({ success: false, message: 'Invalid request payload' });
    }

    const suspended = req.body?.suspended !== false;
    let reason = '';
    if (req.body?.reason !== undefined) {
      if (typeof req.body.reason !== 'string') {
        return res.status(400).json({ success: false, message: 'Suspension reason must be a string' });
      }
      reason = req.body.reason.trim();
      if (reason.length > 300 || CONTROL_CHARS_MULTILINE.test(reason)) {
        return res.status(400).json({
          success: false,
          message: 'Suspension reason must be 300 valid characters or fewer',
        });
      }
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (req.user._id.equals(user._id) && suspended) {
      return res.status(400).json({
        success: false,
        message: 'You cannot suspend your own administrator account',
      });
    }

    if (user.role === 'admin' && suspended) {
      const activeAdmins = await User.countDocuments({
        role: 'admin',
        isSuspended: false,
        isVerified: true,
      });
      if (activeAdmins <= 1) {
        return res.status(400).json({
          success: false,
          message: 'Cannot suspend the last active administrator',
        });
      }
    }

    user.isSuspended = suspended;
    user.suspendedReason = suspended ? reason : '';
    if (suspended) {
      // Invalidate any issued JWTs for the suspended user immediately.
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }
    await user.save();

    return res.status(200).json({
      success: true,
      message: suspended ? 'User account suspended' : 'User account reinstated',
      data: { user: toAdminUserJSON(user) },
    });
  } catch (error) {
    console.error('ADMIN SUSPEND USER ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update account status' });
  }
};

// GET /api/admin/reports
const listReports = async (req, res) => {
  try {
    const filter = {};
    if (typeof req.query.status === 'string' && REPORT_STATUSES.includes(req.query.status)) {
      filter.status = req.query.status;
    }
    if (typeof req.query.reason === 'string' && REPORT_REASONS.includes(req.query.reason)) {
      filter.reason = req.query.reason;
    }

    const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit || '20', 10) || 20));
    const skip = (page - 1) * limit;

    const [reports, total] = await Promise.all([
      Report.find(filter)
        .populate('post', 'image caption createdAt likes comments')
        .populate('postAuthor', 'name username profileImage isSuspended')
        .populate('reporter', 'name username email')
        .populate('reviewedBy', 'name username')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit),
      Report.countDocuments(filter),
    ]);

    const postIds = [
      ...new Set(
        reports
          .map((r) => (r.post && r.post._id ? String(r.post._id) : r.post ? String(r.post) : ''))
          .filter((id) => mongoose.isValidObjectId(id))
      ),
    ];
    const pendingCountsByPost = new Map();
    if (postIds.length > 0) {
      const pendingDocs = await Report.find({
        post: { $in: postIds },
        status: 'pending',
      }).select('post');
      for (const doc of pendingDocs) {
        const key = String(doc.post);
        pendingCountsByPost.set(key, (pendingCountsByPost.get(key) || 0) + 1);
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        reports: reports.map((r) => serializeAdminReport(r, pendingCountsByPost)),
        pagination: { page, limit, total },
      },
    });
  } catch (error) {
    console.error('ADMIN LIST REPORTS ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to retrieve reports' });
  }
};

// PATCH /api/admin/reports/:id
const reviewReport = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid report ID' });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ success: false, message: 'Invalid request payload' });
    }

    const action = typeof req.body.action === 'string' ? req.body.action.trim().toLowerCase() : '';
    if (!['dismiss', 'remove_post'].includes(action)) {
      return res.status(400).json({
        success: false,
        message: 'Action must be dismiss or remove_post',
      });
    }

    let notes = '';
    if (req.body.notes !== undefined) {
      if (typeof req.body.notes !== 'string') {
        return res.status(400).json({ success: false, message: 'Moderation notes must be a string' });
      }
      notes = req.body.notes.trim();
      if (notes.length > 500 || CONTROL_CHARS_MULTILINE.test(notes)) {
        return res.status(400).json({
          success: false,
          message: 'Moderation notes must be 500 valid characters or fewer',
        });
      }
    }

    const existing = await Report.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }
    if (existing.status !== 'pending') {
      return res.status(409).json({
        success: false,
        message: 'This report has already been reviewed',
      });
    }

    let resolvedCount = 1;
    if (action === 'dismiss') {
      const updated = await Report.findOneAndUpdate(
        { _id: existing._id, status: 'pending' },
        {
          $set: {
            status: 'dismissed',
            moderationAction: 'dismissed',
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
            moderationNotes: notes,
          },
        },
        { returnDocument: 'after' }
      )
        .populate('post', 'image caption createdAt likes comments')
        .populate('postAuthor', 'name username profileImage isSuspended')
        .populate('reporter', 'name username email')
        .populate('reviewedBy', 'name username');

      if (!updated) {
        return res.status(409).json({ success: false, message: 'This report has already been reviewed' });
      }

      return res.status(200).json({
        success: true,
        message: 'Report dismissed',
        data: {
          report: serializeAdminReport(updated),
          resolvedCount: 1,
        },
      });
    }

    // action === 'remove_post': delete violating post & resolve all pending reports on that post
    const post = await Post.findById(existing.post);
    if (post) {
      resolvedCount = await deletePostWithCleanup(post, {
        reviewedBy: req.user._id,
        moderationNotes: notes || 'Post removed by administrator',
      });
    } else {
      const fallbackRes = await Report.updateMany(
        { post: existing.post, status: 'pending' },
        {
          $set: {
            status: 'resolved',
            moderationAction: 'post_removed',
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
            moderationNotes: notes || 'Post already removed',
          },
        }
      );
      resolvedCount = fallbackRes.modifiedCount || 1;
    }

    const refreshed = await Report.findById(existing._id)
      .populate('post', 'image caption createdAt likes comments')
      .populate('postAuthor', 'name username profileImage isSuspended')
      .populate('reporter', 'name username email')
      .populate('reviewedBy', 'name username');

    return res.status(200).json({
      success: true,
      message: 'Reported post removed and active reports resolved',
      data: {
        report: serializeAdminReport(refreshed),
        resolvedCount,
      },
    });
  } catch (error) {
    console.error('ADMIN REVIEW REPORT ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to process moderation action' });
  }
};

// GET /api/admin/campus-members
const listCampusMembers = async (req, res) => {
  try {
    const members = await CampusMember.find({ isActive: true }).sort({ createdAt: -1 }).limit(200);
    return res.status(200).json({
      success: true,
      data: { members: members.map((m) => m.toPublicJSON()) },
    });
  } catch (error) {
    console.error('LIST CAMPUS MEMBERS ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to load campus roster' });
  }
};

// POST /api/admin/campus-members
const addCampusMember = async (req, res) => {
  try {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ success: false, message: 'Invalid request payload' });
    }

    const email = typeof req.body.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, message: 'Valid campus email is required' });
    }

    const role = typeof req.body.role === 'string' ? req.body.role.trim().toLowerCase() : 'student';
    if (!ROSTER_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Campus roster role must be student or faculty',
      });
    }

    const member = await CampusMember.findOneAndUpdate(
      { email },
      {
        $set: {
          email,
          name: typeof req.body.name === 'string' ? req.body.name.trim().slice(0, 80) : '',
          role,
          campusId: typeof req.body.campusId === 'string' ? req.body.campusId.trim().slice(0, 64) : '',
          department: typeof req.body.department === 'string' ? req.body.department.trim().slice(0, 80) : '',
          isActive: true,
          addedBy: req.user._id,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    return res.status(201).json({
      success: true,
      message: 'Campus member added to roster',
      data: { member: member.toPublicJSON() },
    });
  } catch (error) {
    console.error('ADD CAMPUS MEMBER ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to add campus member' });
  }
};

// DELETE /api/admin/campus-members/:id
const removeCampusMember = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid campus member ID' });
    }

    const member = await CampusMember.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: false } },
      { returnDocument: 'after' }
    );
    if (!member) {
      return res.status(404).json({ success: false, message: 'Campus member not found' });
    }

    return res.status(200).json({
      success: true,
      message: 'Campus member deactivated',
    });
  } catch (error) {
    console.error('REMOVE CAMPUS MEMBER ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to remove campus member' });
  }
};

module.exports = {
  listUsers,
  provisionAdmin,
  verifyUser,
  updateUserRole,
  suspendUser,
  listReports,
  reviewReport,
  listCampusMembers,
  addCampusMember,
  removeCampusMember,
};
