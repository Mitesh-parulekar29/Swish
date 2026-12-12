const fs = require('fs');
const mongoose = require('mongoose');
const User = require('../models/User');
const { isPlainObject } = require('../middleware/validateAuth');
const { AVATARS_UPLOAD_DIR, removeLocalFileIfSafe } = require('../middleware/uploadMiddleware');
const { createNotificationSafe } = require('../utils/notificationService');

const publicUser = (user, options) => user.toPublicJSON(options);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const CONTROL_CHARS_SINGLELINE = /[\u0000-\u001F\u007F]/;
const CONTROL_CHARS_MULTILINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const EDITABLE_PROFILE_FIELDS = ['name', 'bio', 'department', 'course', 'batch'];
const PRIVILEGED_FIELDS = new Set([
  'role',
  'isVerified',
  'verificationStatus',
  'verificationMethod',
  'verifiedAt',
  'verificationTokenHash',
  'verificationTokenExpires',
  'password',
  'tokenVersion',
  'isSuspended',
  'suspendedReason',
  'postsCount',
  'followers',
  'following',
  'blockedUsers',
  'email',
  'username',
  'lastActiveAt',
]);

const ensureSelfOwnership = (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  }
  if (!req.user._id.equals(req.params.id)) {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PROFILE_UPDATE',
      message: 'You can only modify your own profile',
    });
  }
  return next();
};

// GET /api/users/me
const getMyProfile = async (req, res) => {
  return res.status(200).json({
    success: true,
    data: {
      user: {
        ...publicUser(req.user, { includeEmail: true }),
        isFollowing: false,
        isMe: true,
      },
    },
  });
};

// PUT /api/users/me | PATCH /api/users/me | PUT/PATCH /api/users/:id (self only)
const updateMyProfile = async (req, res) => {
  try {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ success: false, message: 'Invalid request payload' });
    }

    for (const idKey of ['userId', 'id', '_id']) {
      if (req.body[idKey] !== undefined && String(req.body[idKey]) !== String(req.user._id)) {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN_PROFILE_UPDATE',
          message: 'You can only modify your own profile',
        });
      }
    }

    for (const key of Object.keys(req.body)) {
      if (PRIVILEGED_FIELDS.has(key)) {
        return res.status(403).json({
          success: false,
          code: 'PRIVILEGED_FIELD_FORBIDDEN',
          message: `Field '${key}' cannot be modified through profile settings`,
        });
      }
    }

    const updates = {};

    if (req.body.name !== undefined) {
      if (typeof req.body.name !== 'string') {
        return res.status(400).json({ success: false, message: 'Name must be a string' });
      }
      const trimmedName = req.body.name.trim();
      if (trimmedName.length < 2 || trimmedName.length > 80 || CONTROL_CHARS_SINGLELINE.test(trimmedName)) {
        return res.status(400).json({
          success: false,
          message: 'Name must be between 2 and 80 valid characters',
        });
      }
      updates.name = trimmedName;
    }

    if (req.body.bio !== undefined) {
      if (typeof req.body.bio !== 'string') {
        return res.status(400).json({ success: false, message: 'Biography must be a string' });
      }
      const normalizedBio = req.body.bio.trim();
      if (normalizedBio.length > 300 || CONTROL_CHARS_MULTILINE.test(normalizedBio)) {
        return res.status(400).json({
          success: false,
          message: 'Biography must be 300 characters or fewer',
        });
      }
      updates.bio = normalizedBio;
    }

    for (const [field, maxLen, label] of [
      ['department', 80, 'Department'],
      ['course', 80, 'Course'],
      ['batch', 20, 'Batch'],
    ]) {
      if (req.body[field] !== undefined) {
        if (typeof req.body[field] !== 'string') {
          return res.status(400).json({ success: false, message: `${label} must be a string` });
        }
        const trimmed = req.body[field].trim();
        if (trimmed.length > maxLen || CONTROL_CHARS_SINGLELINE.test(trimmed)) {
          return res.status(400).json({
            success: false,
            message: `${label} must be ${maxLen} valid characters or fewer`,
          });
        }
        updates[field] = trimmed;
      }
    }

    const hasAnyEditable = EDITABLE_PROFILE_FIELDS.some((field) => updates[field] !== undefined);
    if (!hasAnyEditable) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one profile field to update',
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        user: {
          ...publicUser(updatedUser, { includeEmail: true }),
          isFollowing: false,
          isMe: true,
        },
      },
    });
  } catch (error) {
    console.error('UPDATE PROFILE ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
};

// POST /api/users/me/avatar | POST /api/users/:id/avatar (self only)
const uploadMyAvatar = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: 'Please select a JPEG, PNG, or WebP image to upload',
    });
  }

  const avatarUrl = `/uploads/avatars/${req.file.filename}`;
  const previousImage = req.user.profileImage;

  try {
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          profileImage: avatarUrl,
          profileImageId: req.file.filename,
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedUser) {
      try {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      } catch {
        // Ignore cleanup failure
      }
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (previousImage && previousImage !== avatarUrl) {
      removeLocalFileIfSafe(previousImage, '/uploads/avatars/', AVATARS_UPLOAD_DIR);
    }

    return res.status(200).json({
      success: true,
      message: 'Profile photo updated successfully',
      data: {
        profileImage: updatedUser.profileImage,
        user: {
          ...publicUser(updatedUser, { includeEmail: true }),
          isFollowing: false,
          isMe: true,
        },
      },
    });
  } catch (error) {
    try {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    } catch {
      // Ignore cleanup failure
    }
    console.error('UPLOAD AVATAR ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update profile photo' });
  }
};

// DELETE /api/users/me/avatar
const deleteMyAvatar = async (req, res) => {
  try {
    const previousImage = req.user.profileImage;

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: '', profileImageId: '' } },
      { returnDocument: 'after' }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (previousImage) {
      removeLocalFileIfSafe(previousImage, '/uploads/avatars/', AVATARS_UPLOAD_DIR);
    }

    return res.status(200).json({
      success: true,
      message: 'Profile photo removed successfully',
      data: {
        user: {
          ...publicUser(updatedUser, { includeEmail: true }),
          isFollowing: false,
          isMe: true,
        },
      },
    });
  } catch (error) {
    console.error('DELETE AVATAR ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to remove profile photo' });
  }
};

// GET /api/users/search?q=
const searchUsers = async (req, res) => {
  try {
    const q = escapeRegex(String(req.query.q || '').trim().slice(0, 50));
    if (!q) return res.json({ success: true, data: { users: [] } });
    const safePattern = escapeRegex(q.slice(0, 64));

    const me = await User.findById(req.user._id).select('blockedUsers');
    const excludedIds = [req.user._id, ...(me?.blockedUsers || [])];

    const users = await User.find({
      _id: { $nin: excludedIds },
      blockedUsers: { $ne: req.user._id },
      isSuspended: false,
      isVerified: true,
      $or: [
        { username: { $regex: safePattern, $options: 'i' } },
        { name: { $regex: safePattern, $options: 'i' } },
      ],
    })
      .select('-password')
      .limit(20);

    return res.json({ success: true, data: { users: users.map(publicUser) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to search users' });
  }
};

const getSuggestions = async (req, res) => {
  try {
    const me = await User.findById(req.user._id).select('following blockedUsers');
    const excluded = [req.user._id, ...(me.following || []), ...(me.blockedUsers || [])];
    const users = await User.find({
      _id: { $nin: excluded },
      blockedUsers: { $ne: req.user._id },
      isSuspended: false,
      isVerified: true,
    })
      .sort({ createdAt: -1 })
      .limit(5);
    return res.json({ success: true, data: { users: users.map(publicUser) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load suggestions' });
  }
};

// GET /api/users/:username
const getUserByUsername = async (req, res) => {
  try {
    const user = await User.findOne({
      username: req.params.username.toLowerCase(),
      isSuspended: false,
      isVerified: true,
    });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const isMe = user._id.equals(req.user._id);
    const isFollowing = user.followers.some((id) => id.equals(req.user._id));
    return res.json({
      success: true,
      data: { user: { ...publicUser(user, { includeEmail: isMe }), isFollowing, isMe } },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load profile' });
  }
};

// POST /api/users/:id/follow
// Public account  -> follow immediately.
// Private account -> only send a follow request (the owner must accept it).
const followUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    if (req.user._id.equals(req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot follow yourself' });
    }

    const target = await User.findById(req.params.id);
    if (!target || target.isSuspended || !target.isVerified) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const currentBlockedTarget = (req.user.blockedUsers || []).some((id) => id.equals(target._id));
    const targetBlockedCurrent = (target.blockedUsers || []).some((id) => id.equals(req.user._id));
    if (currentBlockedTarget || targetBlockedCurrent) {
      return res.status(403).json({ success: false, message: 'Cannot follow this user due to block restrictions' });
    }

    const [updatedMe, updatedTarget] = await Promise.all([
      User.findByIdAndUpdate(
        req.user._id,
        { $addToSet: { following: target._id } },
        { returnDocument: 'after' }
      ),
      User.findByIdAndUpdate(
        target._id,
        { $addToSet: { followers: req.user._id } },
        { returnDocument: 'after' }
      ),
    ]);

    await createNotificationSafe({
      recipientId: target._id,
      actorId: req.user._id,
      type: 'follow',
    });

    return res.json({
      success: true,
      data: {
        user: publicUser(updatedTarget),
        isFollowing: true,
        currentUserFollowingCount: updatedMe?.following?.length || 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to follow user' });
  }
};

// DELETE /api/users/:id/follow
// Works for both: unfollowing, and cancelling a pending follow request.
const unfollowUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    if (req.user._id.equals(req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot unfollow yourself' });
    }

    const [updatedMe, updatedTarget] = await Promise.all([
      User.findByIdAndUpdate(
        req.user._id,
        { $pull: { following: req.params.id } },
        { returnDocument: 'after' }
      ),
      User.findByIdAndUpdate(
        req.params.id,
        { $pull: { followers: req.user._id } },
        { returnDocument: 'after' }
      ),
    ]);

    if (!updatedTarget) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.json({
      success: true,
      data: {
        user: publicUser(updatedTarget),
        isFollowing: false,
        currentUserFollowingCount: updatedMe?.following?.length || 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to unfollow user' });
  }
};

// ---------------------------------------------------------------------------
// FOLLOW REQUESTS (for the owner of a private account)
// ---------------------------------------------------------------------------

// GET /api/users/me/follow-requests
const getFollowRequests = async (req, res) => {
  try {
    const me = await User.findById(req.user._id).populate('followRequests', 'name username profileImage');
    const requests = (me.followRequests || []).map((u) => ({
      id: u._id,
      name: u.name,
      username: u.username,
      profileImage: u.profileImage,
    }));
    return res.json({ success: true, data: { requests } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load follow requests' });
  }
};

// POST /api/users/me/follow-requests/:id/accept
const acceptFollowRequest = async (req, res) => {
  try {
    const requesterId = req.params.id;
    if (!includesId(req.user.followRequests, requesterId)) {
      return res.status(404).json({ success: false, message: 'No follow request from this user' });
    }

    // Remove the request and make the requester a follower of me
    await User.findByIdAndUpdate(req.user._id, {
      $pull: { followRequests: requesterId },
      $addToSet: { followers: requesterId },
    });
    await User.findByIdAndUpdate(requesterId, { $addToSet: { following: req.user._id } });
    await Notification.deleteMany({ recipient: req.user._id, actor: requesterId, type: 'follow_request' });

    return res.json({ success: true, message: 'Follow request accepted' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to accept follow request' });
  }
};

// DELETE /api/users/me/follow-requests/:id
const declineFollowRequest = async (req, res) => {
  try {
    const requesterId = req.params.id;
    await User.findByIdAndUpdate(req.user._id, { $pull: { followRequests: requesterId } });
    await Notification.deleteMany({ recipient: req.user._id, actor: requesterId, type: 'follow_request' });
    return res.json({ success: true, message: 'Follow request declined' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to decline follow request' });
  }
};

// ---------------------------------------------------------------------------
// BLOCK / UNBLOCK
// ---------------------------------------------------------------------------

// POST /api/users/:id/block
const blockUser = async (req, res) => {
  try {
    if (req.user._id.equals(req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot block yourself' });
    }

    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    // 1. Add to my block list and remove every follow link / request on my side
    await User.findByIdAndUpdate(req.user._id, {
      $addToSet: { blockedUsers: target._id },
      $pull: { followers: target._id, following: target._id, followRequests: target._id },
    });

    // 2. Remove every follow link / request on their side
    await User.findByIdAndUpdate(target._id, {
      $pull: { followers: req.user._id, following: req.user._id, followRequests: req.user._id },
    });

    // 3. Clean up old follow notifications between the two users
    await Notification.deleteMany({
      type: { $in: ['follow', 'follow_request'] },
      $or: [
        { recipient: req.user._id, actor: target._id },
        { recipient: target._id, actor: req.user._id },
      ],
    });

    return res.json({ success: true, message: 'User blocked', data: { isBlocked: true } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to block user' });
  }
};

// GET /api/users/me/blocked
const getBlockedUsers = async (req, res) => {
  try {
    const me = await User.findById(req.user._id).populate('blockedUsers', 'name username profileImage');
    const users = (me.blockedUsers || []).map((u) => ({
      id: u._id,
      name: u.name,
      username: u.username,
      profileImage: u.profileImage,
    }));
    return res.json({ success: true, data: { users } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load blocked users' });
  }
};

// DELETE /api/users/:id/block
const unblockUser = async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $pull: { blockedUsers: req.params.id } });
    return res.json({ success: true, message: 'User unblocked', data: { isBlocked: false } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
};

// GET /api/users/:id/followers
const getFollowers = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    const user = await User.findById(req.params.id).populate({
      path: 'followers',
      match: { isSuspended: false, isVerified: true },
      select: 'name username profileImage bio',
    });
    if (!user || user.isSuspended || !user.isVerified) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    return res.json({ success: true, data: { users: user.followers.filter(Boolean) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load followers' });
  }
};

// GET /api/users/:id/following
const getFollowing = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    const user = await User.findById(req.params.id).populate({
      path: 'following',
      match: { isSuspended: false, isVerified: true },
      select: 'name username profileImage bio',
    });
    if (!user || user.isSuspended || !user.isVerified) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    return res.json({ success: true, data: { users: user.following.filter(Boolean) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load following' });
  }
};

module.exports = {
  ensureSelfOwnership,
  getMyProfile,
  updateMyProfile,
  uploadMyAvatar,
  deleteMyAvatar,
  searchUsers,
  getSuggestions,
  getUserByUsername,
  followUser,
  unfollowUser,
  getFollowers,
  getFollowing,
};
