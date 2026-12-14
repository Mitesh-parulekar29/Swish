const mongoose = require('mongoose');

const NOTIFICATION_TYPES = Object.freeze([
  'like',
  'comment',
  'follow',
  'follow_request',
  'follow_request_accepted',
  'message',
]);

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    post: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      default: null,
    },
    commentId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    commentExcerpt: {
      type: String,
      trim: true,
      maxlength: 140,
      default: '',
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// Inbox listing and unread-count indexes
notificationSchema.index({ recipient: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

// Deduplication indexes prevent duplicate notifications across retries and toggles.
// Each index needs an explicit name: several share the same key pattern and would otherwise
// receive the same auto-generated name, and MongoDB rejects the later ones.
notificationSchema.index(
  { recipient: 1, actor: 1, type: 1, post: 1 },
  { name: 'dedupe_like', unique: true, partialFilterExpression: { type: 'like' } }
);
notificationSchema.index(
  { recipient: 1, actor: 1, type: 1 },
  { name: 'dedupe_follow', unique: true, partialFilterExpression: { type: 'follow' } }
);
notificationSchema.index(
  { recipient: 1, actor: 1, type: 1 },
  { name: 'dedupe_follow_request', unique: true, partialFilterExpression: { type: 'follow_request' } }
);
notificationSchema.index(
  { recipient: 1, actor: 1, type: 1 },
  { name: 'dedupe_follow_request_accepted', unique: true, partialFilterExpression: { type: 'follow_request_accepted' } }
);
notificationSchema.index(
  { recipient: 1, actor: 1, type: 1, commentId: 1 },
  { name: 'dedupe_comment', unique: true, partialFilterExpression: { type: 'comment' } }
);

const Notification = mongoose.model('Notification', notificationSchema);
Notification.NOTIFICATION_TYPES = NOTIFICATION_TYPES;

module.exports = Notification;
