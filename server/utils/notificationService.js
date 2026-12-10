const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');

const NOTIFICATION_TYPES = Notification.NOTIFICATION_TYPES;

/**
 * Persists a notification safely without ever throwing into the caller.
 * Enforces self-action exclusion, verified/active account checks, bidirectional
 * block restrictions, and idempotent deduplication.
 */
async function createNotificationSafe({
  recipientId,
  actorId,
  type,
  postId = null,
  commentId = null,
  commentExcerpt = '',
}) {
  try {
    if (!NOTIFICATION_TYPES.includes(type)) {
      return null;
    }
    if (!mongoose.isValidObjectId(recipientId) || !mongoose.isValidObjectId(actorId)) {
      return null;
    }
    if (String(recipientId) === String(actorId)) {
      return null;
    }
    if ((type === 'like' || type === 'comment') && !mongoose.isValidObjectId(postId)) {
      return null;
    }
    if (type === 'comment' && !mongoose.isValidObjectId(commentId)) {
      return null;
    }

    const [recipient, actor] = await Promise.all([
      User.findById(recipientId).select('_id isSuspended isVerified blockedUsers'),
      User.findById(actorId).select('_id isSuspended isVerified blockedUsers'),
    ]);

    if (!recipient || !actor) {
      return null;
    }
    if (
      recipient.isSuspended ||
      recipient.isVerified !== true ||
      actor.isSuspended ||
      actor.isVerified !== true
    ) {
      return null;
    }

    const recipientBlockedActor = (recipient.blockedUsers || []).some((id) =>
      id.equals(actor._id)
    );
    const actorBlockedRecipient = (actor.blockedUsers || []).some((id) =>
      id.equals(recipient._id)
    );
    if (recipientBlockedActor || actorBlockedRecipient) {
      return null;
    }

    const filter = {
      recipient: recipient._id,
      actor: actor._id,
      type,
    };
    if (type === 'like') {
      filter.post = postId;
    } else if (type === 'comment') {
      filter.post = postId;
      filter.commentId = commentId;
    }

    const excerpt =
      typeof commentExcerpt === 'string' ? commentExcerpt.trim().slice(0, 140) : '';

    try {
      return await Notification.findOneAndUpdate(
        filter,
        {
          $setOnInsert: {
            recipient: recipient._id,
            actor: actor._id,
            type,
            post: type === 'follow' ? null : postId,
            commentId: type === 'comment' ? commentId : null,
            commentExcerpt: type === 'comment' ? excerpt : '',
            isRead: false,
            readAt: null,
          },
        },
        {
          upsert: true,
          returnDocument: 'after',
          setDefaultsOnInsert: true,
        }
      );
    } catch (upsertError) {
      if (upsertError && upsertError.code === 11000) {
        return await Notification.findOne(filter);
      }
      throw upsertError;
    }
  } catch (error) {
    console.error('Notification creation error (isolated):', error.message);
    return null;
  }
}

/** Removes a pending notification (e.g. a follow request that was cancelled or answered). Never throws. */
async function removeNotificationSafe({ recipientId, actorId, type }) {
  try {
    if (!mongoose.isValidObjectId(recipientId) || !mongoose.isValidObjectId(actorId)) return null;
    await Notification.deleteMany({ recipient: recipientId, actor: actorId, type });
    return true;
  } catch (error) {
    console.error('Notification removal error (isolated):', error.message);
    return null;
  }
}

module.exports = {
  NOTIFICATION_TYPES,
  createNotificationSafe,
  removeNotificationSafe,
};
