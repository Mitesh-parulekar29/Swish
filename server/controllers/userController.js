const mongoose = require('mongoose');
const User = require('../models/User');
const { isPlainObject } = require('../middleware/validateAuth');
const { AVATARS_UPLOAD_DIR, removeLocalFileIfSafe } = require('../middleware/uploadMiddleware');
const { uploadImageBuffer, deleteImageByPublicId, isCloudinaryConfigured } = require('../services/cloudinaryService');
const { createNotificationSafe, removeNotificationSafe } = require('../utils/notificationService');
const FollowRequest = require('../models/FollowRequest');
const {
  getRelationship,
  severRelationship,
  isBlockedBetween,
  hasId,
  sameId,
  decorateRelationUsers,
} = require('../utils/relationshipService');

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
  'isDeactivated',
  'deactivatedAt',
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
      if (key === 'isPrivate') continue;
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

    if (req.body.isPrivate !== undefined) {
      if (typeof req.body.isPrivate !== 'boolean') {
        return res.status(400).json({ success: false, message: 'isPrivate must be true or false' });
      }
      updates.isPrivate = req.body.isPrivate;
    }

    const hasAnyEditable = EDITABLE_PROFILE_FIELDS.some((field) => updates[field] !== undefined) || updates.isPrivate !== undefined;
    if (!hasAnyEditable) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one profile field to update',
      });
    }

    const wasPrivate = Boolean(req.user.isPrivate);
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Switching public -> private: existing followers stay; pending requests are unaffected.
    // Switching private -> public: every pending request is auto-accepted-or-dismissed so no
    // stale request lingers on a public account (requests are no longer needed).
    if (updates.isPrivate === false && wasPrivate) {
      await resolvePendingRequestsOnPublic(updatedUser);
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
  if (!isCloudinaryConfigured()) {
    return res.status(503).json({ success: false, message: 'Image uploads are temporarily unavailable' });
  }

  try {
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      category: 'avatars',
      ownerId: String(req.user._id),
      mimetype: req.file.mimetype,
    });

    const previousPublicId = req.user.profileImageId;
    const previousImage = req.user.profileImage;

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          profileImage: uploaded.url,
          profileImageId: uploaded.publicId,
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedUser) {
      await deleteImageByPublicId(uploaded.publicId);
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Clean up the replaced asset (Cloudinary or legacy local file).
    if (previousPublicId && previousPublicId !== uploaded.publicId) {
      await deleteImageByPublicId(previousPublicId);
    }
    if (previousImage && previousImage.startsWith('/uploads/avatars/')) {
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
    console.error('UPLOAD AVATAR ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to update profile photo' });
  }
};

// DELETE /api/users/me/avatar
const deleteMyAvatar = async (req, res) => {
  try {
    const previousPublicId = req.user.profileImageId;
    const previousImage = req.user.profileImage;

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: '', profileImageId: '' } },
      { returnDocument: 'after' }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (previousPublicId) await deleteImageByPublicId(previousPublicId);
    if (previousImage && previousImage.startsWith('/uploads/avatars/')) {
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
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ success: true, data: { users: [] } });
    const safePattern = escapeRegex(q.slice(0, 64));

    const me = await User.findById(req.user._id).select('blockedUsers');
    const excludedIds = [req.user._id, ...(me?.blockedUsers || [])];

    const users = await User.find({
      _id: { $nin: excludedIds },
      blockedUsers: { $ne: req.user._id },
      isSuspended: false,
      isDeactivated: { $ne: true },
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
      isDeactivated: { $ne: true },
      isVerified: true,
    })
      .sort({ createdAt: -1 })
      .limit(5);
    return res.json({ success: true, data: { users: users.map(publicUser) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load suggestions' });
  }
};

// Presents a user document to a viewer, including privacy-aware relationship fields.
function buildProfileView(target, viewer, relationship) {
  const isMe = relationship.isSelf;
  const restricted = !relationship.canViewContent;
  const base = publicUser(target, { includeEmail: isMe });
  return {
    ...base,
    // Counts/bio are hidden from non-followers of private accounts (they are still shown to the owner).
    bio: restricted ? '' : base.bio,
    department: restricted ? '' : base.department,
    course: restricted ? '' : base.course,
    batch: restricted ? '' : base.batch,
    followersCount: restricted ? null : base.followersCount,
    // The Following total is public on every account, private ones included (the list itself is gated).
    followingCount: base.followingCount,
    postsCount: restricted ? null : base.postsCount,
    isFollowing: relationship.isFollowing,
    isMe,
    isRestricted: restricted,
    followRequestStatus: relationship.followRequestStatus,
    isBlocked: relationship.isBlocked,
    blockedByTarget: relationship.blockedByTarget,
  };
}

// When an account flips to public, pending incoming requests become moot: they are removed.
async function resolvePendingRequestsOnPublic(account) {
  const pending = await FollowRequest.find({ target: account._id, status: 'pending' }).select('requester');
  if (pending.length === 0) return;
  await FollowRequest.deleteMany({ target: account._id, status: 'pending' });
  // Pending requests were never followers, so no counter adjustments are needed.
  await Promise.all(
    pending.map((r) =>
      removeNotificationSafe({ recipientId: account._id, actorId: r.requester, type: 'follow_request' })
    )
  );
}

// GET /api/users/:username
const getUserByUsername = async (req, res) => {
  try {
    const user = await User.findOne({
      username: req.params.username.toLowerCase(),
      isSuspended: false,
      isDeactivated: { $ne: true },
      isVerified: true,
    }).select('+blockedUsers');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const me = await User.findById(req.user._id).select('+blockedUsers');
    const relationship = await getRelationship(me, user);

    // Blocked relationships hide the profile entirely (both directions).
    if (relationship.isBlocked || relationship.blockedByTarget) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.json({
      success: true,
      data: { user: buildProfileView(user, me, relationship) },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load profile' });
  }
};

// POST /api/users/:id/follow
// Public target: follows immediately. Private target: creates or reuses a pending request.
const followUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    if (sameId(req.user._id, req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot follow yourself' });
    }

    const [me, target] = await Promise.all([
      User.findById(req.user._id).select('+blockedUsers'),
      User.findById(req.params.id).select('+blockedUsers'),
    ]);
    if (!target || target.isSuspended || target.isDeactivated || !target.isVerified) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (isBlockedBetween(me, target)) {
      return res.status(403).json({ success: false, message: 'Cannot follow this user due to block restrictions' });
    }

    // Already following: idempotent success.
    if (hasId(target.followers, me._id)) {
      const updatedTarget = await User.findById(target._id);
      return res.json({
        success: true,
        data: {
          user: publicUser(updatedTarget),
          isFollowing: true,
          followRequestStatus: 'accepted',
          currentUserFollowingCount: me.following.length,
        },
      });
    }

    if (target.isPrivate) {
      // Create a pending request (idempotent: unique index per requester/target pair).
      const existing = await FollowRequest.findOne({ requester: me._id, target: target._id });
      if (existing && existing.status === 'pending') {
        return res.json({
          success: true,
          message: 'Follow request already sent',
          data: { isFollowing: false, followRequestStatus: 'pending' },
        });
      }
      await FollowRequest.findOneAndUpdate(
        { requester: me._id, target: target._id },
        { $set: { status: 'pending', respondedAt: null } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      );
      await createNotificationSafe({
        recipientId: target._id,
        actorId: me._id,
        type: 'follow_request',
      });
      return res.status(201).json({
        success: true,
        message: 'Follow request sent',
        data: { isFollowing: false, followRequestStatus: 'pending' },
      });
    }

    // Public account: atomic follow. $addToSet prevents duplicate relationships; the
    // counters are derived from the arrays so they stay accurate.
    const [updatedMe, updatedTarget] = await Promise.all([
      User.findByIdAndUpdate(me._id, { $addToSet: { following: target._id } }, { returnDocument: 'after' }),
      User.findByIdAndUpdate(target._id, { $addToSet: { followers: me._id } }, { returnDocument: 'after' }),
    ]);
    await FollowRequest.deleteMany({ requester: me._id, target: target._id });

    await createNotificationSafe({ recipientId: target._id, actorId: me._id, type: 'follow' });

    return res.json({
      success: true,
      data: {
        user: publicUser(updatedTarget),
        isFollowing: true,
        followRequestStatus: 'accepted',
        currentUserFollowingCount: updatedMe?.following?.length || 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to follow user' });
  }
};

// DELETE /api/users/:id/follow
// Unfollows if following; otherwise cancels a pending request sent to the target.
const unfollowUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    if (sameId(req.user._id, req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot unfollow yourself' });
    }

    const target = await User.findById(req.params.id).select('followers');
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    const wasFollowing = hasId(target.followers, req.user._id);
    const cancelled = await FollowRequest.findOneAndDelete({
      requester: req.user._id,
      target: target._id,
      status: 'pending',
    });

    if (wasFollowing) {
      const [updatedMe, updatedTarget] = await Promise.all([
        User.findByIdAndUpdate(req.user._id, { $pull: { following: target._id } }, { returnDocument: 'after' }),
        User.findByIdAndUpdate(target._id, { $pull: { followers: req.user._id } }, { returnDocument: 'after' }),
      ]);
      return res.json({
        success: true,
        data: {
          user: publicUser(updatedTarget),
          isFollowing: false,
          followRequestStatus: 'none',
          currentUserFollowingCount: updatedMe?.following?.length || 0,
        },
      });
    }

    if (cancelled) {
      await removeNotificationSafe({
        recipientId: target._id,
        actorId: req.user._id,
        type: 'follow_request',
      });
    }

    const updatedTarget = await User.findById(target._id);
    const me = await User.findById(req.user._id).select('following');
    return res.json({
      success: true,
      message: cancelled ? 'Follow request cancelled' : undefined,
      data: {
        user: publicUser(updatedTarget),
        isFollowing: false,
        followRequestStatus: 'none',
        currentUserFollowingCount: me?.following?.length || 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to unfollow user' });
  }
};

// GET /api/users/requests/incoming — pending requests sent to the current (private) account.
const listIncomingFollowRequests = async (req, res) => {
  try {
    const requests = await FollowRequest.find({ target: req.user._id, status: 'pending' })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('requester', 'name username profileImage isSuspended isDeactivated isVerified blockedUsers');

    const visible = requests
      .filter((r) => r.requester && !r.requester.isSuspended && !r.requester.isDeactivated && r.requester.isVerified)
      .filter((r) => !isBlockedBetween(req.user, r.requester))
      .map((r) => ({
        id: r._id,
        createdAt: r.createdAt,
        user: {
          id: r.requester._id,
          name: r.requester.name,
          username: r.requester.username,
          profileImage: r.requester.profileImage || '',
        },
      }));

    return res.json({ success: true, data: { requests: visible } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load follow requests' });
  }
};

// POST /api/users/requests/:id/accept — only the target can accept, and only pending requests.
const acceptFollowRequest = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid request ID' });
    }
    const request = await FollowRequest.findOneAndUpdate(
      { _id: req.params.id, target: req.user._id, status: 'pending' },
      { $set: { status: 'accepted', respondedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!request) {
      return res.status(404).json({ success: false, message: 'Follow request not found' });
    }

    await Promise.all([
      User.updateOne({ _id: request.requester }, { $addToSet: { following: req.user._id } }),
      User.updateOne({ _id: req.user._id }, { $addToSet: { followers: request.requester } }),
    ]);

    await removeNotificationSafe({ recipientId: req.user._id, actorId: request.requester, type: 'follow_request' });
    await createNotificationSafe({
      recipientId: request.requester,
      actorId: req.user._id,
      type: 'follow_request_accepted',
    });

    return res.json({ success: true, message: 'Follow request accepted' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to accept request' });
  }
};

// POST /api/users/requests/:id/reject — target declines; requester sees no follow.
const rejectFollowRequest = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid request ID' });
    }
    const request = await FollowRequest.findOneAndUpdate(
      { _id: req.params.id, target: req.user._id, status: 'pending' },
      { $set: { status: 'rejected', respondedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!request) {
      return res.status(404).json({ success: false, message: 'Follow request not found' });
    }
    await removeNotificationSafe({ recipientId: req.user._id, actorId: request.requester, type: 'follow_request' });
    return res.json({ success: true, message: 'Follow request rejected' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to reject request' });
  }
};

// Shared lookup for followers/following popups. Applies privacy and block rules, then
// decorates each row with the viewer's follow state.
async function loadRelationList(req, res, field) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid user ID' });
  }
  // `followers` must be selected too: the relationship check needs it to know who is an accepted follower.
  const user = await User.findById(req.params.id).select(`followers ${field} isPrivate isSuspended isDeactivated isVerified blockedUsers`);
  if (!user || user.isSuspended || user.isDeactivated || !user.isVerified) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  const viewer = await User.findById(req.user._id).select('following followers blockedUsers');
  const relationship = await getRelationship(viewer, user);
  if (relationship.isBlocked || relationship.blockedByTarget) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  if (!relationship.canViewContent) {
    // Following lists of private accounts are visible only to the owner and accepted followers.
    // Pending requesters are non-followers, and the message reveals nothing about the list itself.
    if (field === 'following') {
      return res.status(403).json({
        success: false,
        code: 'FOLLOWING_LIST_PRIVATE',
        message: 'Only followers can see who this account follows.',
      });
    }
    return res.status(403).json({ success: false, code: 'PRIVATE_ACCOUNT', message: 'This account is private' });
  }

  const populated = await User.findById(req.params.id).populate({
    path: field,
    match: { isSuspended: false, isDeactivated: { $ne: true }, isVerified: true },
    select: 'name username profileImage isPrivate blockedUsers',
  });
  const visible = (populated[field] || [])
    .filter(Boolean)
    .filter((u) => !isBlockedBetween(viewer, u));

  const users = await decorateRelationUsers(visible, req.user._id, viewer.following);
  return res.json({ success: true, data: { users } });
}

// GET /api/users/:id/followers
const getFollowers = async (req, res) => {
  try {
    return await loadRelationList(req, res, 'followers');
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load followers' });
  }
};

// GET /api/users/:id/following
const getFollowing = async (req, res) => {
  try {
    return await loadRelationList(req, res, 'following');
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load following' });
  }
};

// POST /api/users/:id/block
const blockUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    if (sameId(req.user._id, req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot block yourself' });
    }
    const target = await User.findById(req.params.id).select('_id');
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    await User.updateOne({ _id: req.user._id }, { $addToSet: { blockedUsers: target._id } });
    await severRelationship(req.user._id, target._id);

    return res.json({ success: true, message: 'User blocked', data: { isBlocked: true } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to block user' });
  }
};

// DELETE /api/users/:id/block
const unblockUser = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID' });
    }
    await User.updateOne({ _id: req.user._id }, { $pull: { blockedUsers: req.params.id } });
    return res.json({ success: true, message: 'User unblocked', data: { isBlocked: false } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
};

// GET /api/users/me/blocked
const listBlockedUsers = async (req, res) => {
  try {
    const me = await User.findById(req.user._id).select('blockedUsers').populate({
      path: 'blockedUsers',
      select: 'name username profileImage isSuspended isDeactivated',
    });
    const users = (me?.blockedUsers || []).filter(Boolean).map((u) => ({
      id: u._id,
      name: u.name,
      username: u.username,
      profileImage: u.profileImage || '',
    }));
    return res.json({ success: true, data: { users } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load blocked accounts' });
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
  listIncomingFollowRequests,
  acceptFollowRequest,
  rejectFollowRequest,
  blockUser,
  unblockUser,
  listBlockedUsers,
};
