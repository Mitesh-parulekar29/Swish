const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const Post = require('../models/Post');
const FollowRequest = require('../models/FollowRequest');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function parsePositiveInt(raw, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (raw === undefined || raw === null || raw === '') {
    return { value: fallback };
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    return { error: 'Pagination parameters must be positive integers' };
  }
  const parsed = Number.parseInt(str, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    return { error: `Pagination parameters must be between 1 and ${max}` };
  }
  return { value: parsed };
}

function serializeNotification(doc) {
  const actor = doc.actor && doc.actor._id
    ? {
        _id: doc.actor._id,
        name: doc.actor.name,
        username: doc.actor.username,
        profileImage: doc.actor.profileImage || '',
        role: doc.actor.role,
      }
    : null;

  const post = doc.post && doc.post._id
    ? {
        _id: doc.post._id,
        caption: doc.post.caption || '',
        image: doc.post.image || '',
      }
    : null;

  return {
    _id: doc._id,
    type: doc.type,
    isRead: Boolean(doc.isRead),
    readAt: doc.readAt || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    commentId: doc.commentId || null,
    commentExcerpt: doc.type === 'comment' ? (doc.commentExcerpt || '') : '',
    actor,
    post,
  };
}

/**
 * Builds a MongoDB filter scoped to the authenticated user's notifications while
 * excluding actors that are suspended, unverified, or mutually blocked, as well
 * as notifications referencing deleted posts.
 */
async function buildEligibleNotificationFilter(currentUser) {
  const blockedIds = Array.isArray(currentUser.blockedUsers) ? currentUser.blockedUsers : [];

  const [distinctActorIds, distinctPostIds] = await Promise.all([
    Notification.distinct('actor', { recipient: currentUser._id }),
    Notification.distinct('post', { recipient: currentUser._id, post: { $ne: null } }),
  ]);

  // A follow_request notification is only actionable while its request is still pending.
  // Requests that were accepted, rejected or cancelled drop out of the feed and the badge.
  const pendingRequesterIds = await FollowRequest.find({
    target: currentUser._id,
    status: 'pending',
  }).distinct('requester');

  const [eligibleActors, existingPosts] = await Promise.all([
    distinctActorIds.length > 0
      ? User.find({
          _id: { $in: distinctActorIds, $nin: blockedIds },
          isSuspended: { $ne: true },
          isDeactivated: { $ne: true },
          isVerified: true,
          blockedUsers: { $ne: currentUser._id },
        })
          .select('_id')
          .lean()
      : [],
    distinctPostIds.length > 0
      ? Post.find({ _id: { $in: distinctPostIds } }).select('_id').lean()
      : [],
  ]);

  const eligibleActorIds = eligibleActors.map((a) => a._id);
  const existingPostIds = existingPosts.map((p) => p._id);

  return {
    recipient: currentUser._id,
    actor: { $in: eligibleActorIds },
    $or: [
      { type: { $in: ['follow', 'follow_request_accepted'] } },
      { type: 'follow_request', actor: { $in: pendingRequesterIds } },
      { type: { $in: ['like', 'comment'] }, post: { $in: existingPostIds } },
    ],
  };
}

/**
 * Adds the pending FollowRequest id to each follow_request notification so the client can
 * accept or reject it directly from the feed.
 */
async function attachFollowRequestIds(items, viewerId) {
  const requesterIds = items
    .filter((n) => n.type === 'follow_request' && n.actor)
    .map((n) => n.actor._id);
  if (requesterIds.length === 0) return items;

  const pending = await FollowRequest.find({
    target: viewerId,
    requester: { $in: requesterIds },
    status: 'pending',
  })
    .select('_id requester')
    .lean();
  const requestByRequester = new Map(pending.map((r) => [String(r.requester), String(r._id)]));

  return items.map((n) =>
    n.type === 'follow_request'
      ? { ...n, followRequestId: requestByRequester.get(String(n.actor?._id)) || null }
      : n
  );
}

/**
 * @route GET /api/notifications
 * @access Verified & active authenticated users
 */
const listNotifications = async (req, res) => {
  try {
    const pageCheck = parsePositiveInt(req.query.page, DEFAULT_PAGE);
    if (pageCheck.error) {
      return res.status(400).json({ success: false, message: pageCheck.error });
    }
    const limitCheck = parsePositiveInt(req.query.limit, DEFAULT_LIMIT, MAX_LIMIT);
    if (limitCheck.error) {
      return res.status(400).json({ success: false, message: limitCheck.error });
    }

    let unreadOnly = false;
    if (req.query.unreadOnly !== undefined) {
      if (req.query.unreadOnly === 'true') {
        unreadOnly = true;
      } else if (req.query.unreadOnly === 'false') {
        unreadOnly = false;
      } else {
        return res.status(400).json({
          success: false,
          message: 'unreadOnly query parameter must be "true" or "false"',
        });
      }
    }

    const page = pageCheck.value;
    const limit = limitCheck.value;
    const skip = (page - 1) * limit;

    const baseFilter = await buildEligibleNotificationFilter(req.user);
    const listFilter = unreadOnly ? { ...baseFilter, isRead: false } : baseFilter;

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(listFilter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate('actor', 'name username profileImage role')
        .populate('post', 'caption image'),
      Notification.countDocuments(listFilter),
      Notification.countDocuments({ ...baseFilter, isRead: false }),
    ]);

    const serialized = await attachFollowRequestIds(notifications.map(serializeNotification), req.user._id);

    return res.json({
      success: true,
      data: {
        notifications: serialized,
        unreadCount,
        pagination: {
          page,
          limit,
          total,
          hasMore: skip + notifications.length < total,
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load notifications' });
  }
};

/**
 * @route GET /api/notifications/unread-count
 * @access Verified & active authenticated users
 */
const getUnreadCount = async (req, res) => {
  try {
    const baseFilter = await buildEligibleNotificationFilter(req.user);
    const unreadCount = await Notification.countDocuments({ ...baseFilter, isRead: false });

    return res.json({
      success: true,
      data: { unreadCount },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load unread count' });
  }
};

/**
 * @route PATCH /api/notifications/:id/read
 * @access Verified & active authenticated users (owner only)
 */
const markNotificationRead = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID' });
    }

    const existing = await Notification.findById(req.params.id)
      .populate('actor', 'name username profileImage role')
      .populate('post', 'caption image');

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    if (!existing.recipient.equals(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to modify this notification',
      });
    }

    const updated = existing.isRead
      ? existing
      : await Notification.findOneAndUpdate(
          { _id: existing._id, recipient: req.user._id },
          { $set: { isRead: true, readAt: new Date() } },
          { returnDocument: 'after' }
        )
          .populate('actor', 'name username profileImage role')
          .populate('post', 'caption image');

    const baseFilter = await buildEligibleNotificationFilter(req.user);
    const unreadCount = await Notification.countDocuments({ ...baseFilter, isRead: false });

    return res.json({
      success: true,
      data: {
        notification: serializeNotification(updated),
        unreadCount,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to mark notification as read' });
  }
};

/**
 * @route PATCH /api/notifications/read-all
 * @access Verified & active authenticated users
 */
const markAllNotificationsRead = async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );

    const baseFilter = await buildEligibleNotificationFilter(req.user);
    const unreadCount = await Notification.countDocuments({ ...baseFilter, isRead: false });

    return res.json({
      success: true,
      data: {
        modifiedCount: result.modifiedCount || 0,
        unreadCount,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to mark all notifications as read' });
  }
};

module.exports = {
  listNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
};
