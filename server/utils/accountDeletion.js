const User = require('../models/User');
const Post = require('../models/Post');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const Notification = require('../models/Notification');
const FollowRequest = require('../models/FollowRequest');
const CampusMember = require('../models/CampusMember');
const { deletePostWithCleanup } = require('./postCleanup');
const { deleteImageByPublicId } = require('../services/cloudinaryService');
const { AVATARS_UPLOAD_DIR, removeLocalFileIfSafe } = require('../middleware/uploadMiddleware');

/**
 * True when at least one OTHER admin could still run the platform.
 * Used so the last admin cannot deactivate or delete themselves and lock everyone out.
 */
async function hasAnotherActiveAdmin(userId) {
  const count = await User.countDocuments({
    _id: { $ne: userId },
    role: 'admin',
    isVerified: true,
    isSuspended: false,
    isDeactivated: { $ne: true },
  });
  return count > 0;
}

/**
 * Permanently removes a user and everything that belongs to them.
 *
 * Order matters: the user document goes LAST, so if a step fails halfway the account still
 * exists and the request can simply be retried (every step is safe to repeat).
 *
 * Kept on purpose: moderation Reports. They hold their own snapshot of the post and the
 * author's username, so admins keep their audit trail; the admin panel already handles
 * reports whose reporter/author no longer exists.
 */
async function purgeUserAccount(user) {
  const userId = user._id;

  // 1. Their posts (also removes the image, fixes counters, resolves pending reports, drops notifications).
  const ownPosts = await Post.find({ user: userId });
  for (const post of ownPosts) {
    await deletePostWithCleanup(post, { moderationNotes: 'Author deleted their account' });
  }

  // 2. Their likes and comments on other people's posts.
  await Post.updateMany({ likes: userId }, { $pull: { likes: userId } });
  await Post.updateMany({ 'comments.user': userId }, { $pull: { comments: { user: userId } } });

  // 3. Follow graph, blocks and follow requests.
  await Promise.all([
    User.updateMany({ followers: userId }, { $pull: { followers: userId } }),
    User.updateMany({ following: userId }, { $pull: { following: userId } }),
    User.updateMany({ blockedUsers: userId }, { $pull: { blockedUsers: userId } }),
    FollowRequest.deleteMany({ $or: [{ requester: userId }, { target: userId }] }),
  ]);

  // 4. Notifications they received or caused.
  await Notification.deleteMany({ $or: [{ recipient: userId }, { actor: userId }] });

  // 5. Direct messages: delete chat images, then the messages and both-sided conversations.
  const messages = await Message.find({ $or: [{ sender: userId }, { recipient: userId }] }).select(
    'attachment.publicId'
  );
  await Promise.all(
    messages
      .filter((m) => m.attachment?.publicId)
      .map((m) => deleteImageByPublicId(m.attachment.publicId))
  );
  await Message.deleteMany({ $or: [{ sender: userId }, { recipient: userId }] });
  await Conversation.deleteMany({ participants: userId });

  // 6. Profile photo.
  if (user.profileImageId) await deleteImageByPublicId(user.profileImageId);
  if (user.profileImage && user.profileImage.startsWith('/uploads/avatars/')) {
    removeLocalFileIfSafe(user.profileImage, '/uploads/avatars/', AVATARS_UPLOAD_DIR);
  }

  // 7. Free their campus roster entry so the person (or a replacement) can register again.
  await CampusMember.updateMany(
    { claimedBy: userId },
    { $set: { claimedBy: null, claimedAt: null } }
  );

  // 8. Finally the account itself.
  await User.deleteOne({ _id: userId });
}

module.exports = { hasAnotherActiveAdmin, purgeUserAccount };
