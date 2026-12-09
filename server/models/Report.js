const mongoose = require('mongoose');

const REPORT_REASONS = [
  'spam',
  'harassment',
  'inappropriate_content',
  'misinformation',
  'hate_speech',
  'other',
];

const REPORT_STATUSES = ['pending', 'dismissed', 'resolved'];
const MODERATION_ACTIONS = ['none', 'dismissed', 'post_removed'];

const reportSchema = new mongoose.Schema(
  {
    post: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      required: true,
      index: true,
    },
    postAuthor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reason: {
      type: String,
      enum: REPORT_REASONS,
      required: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: REPORT_STATUSES,
      default: 'pending',
      index: true,
    },
    postSnapshot: {
      caption: { type: String, default: '' },
      image: { type: String, default: '' },
      authorUsername: { type: String, default: '' },
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    moderationAction: {
      type: String,
      enum: MODERATION_ACTIONS,
      default: 'none',
    },
    moderationNotes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

// Prevent duplicate active (pending) reports by the same user for the same post.
reportSchema.index(
  { post: 1, reporter: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ post: 1, status: 1 });

module.exports = mongoose.model('Report', reportSchema);
module.exports.REPORT_REASONS = REPORT_REASONS;
module.exports.REPORT_STATUSES = REPORT_STATUSES;
module.exports.MODERATION_ACTIONS = MODERATION_ACTIONS;
