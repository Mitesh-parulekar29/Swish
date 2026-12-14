const mongoose = require('mongoose');

// One-to-one direct conversation. `participants` is always two distinct user IDs, sorted,
// so a pair maps to exactly one conversation via the unique `pairKey`.
const conversationSchema = new mongoose.Schema(
  {
    participants: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      validate: [(arr) => arr.length === 2, 'A conversation needs exactly two participants'],
      required: true,
    },
    pairKey: { type: String, required: true, unique: true },
    lastMessageAt: { type: Date, default: null, index: true },
    lastMessagePreview: { type: String, default: '', maxlength: 140 },
    lastMessageSender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // Per-participant unread counters, keyed by user id string.
    unread: { type: Map, of: Number, default: {} },
    // Per-participant soft-deletion timestamps; a user only sees messages newer than this.
    clearedAt: { type: Map, of: Date, default: {} },
  },
  { timestamps: true }
);

conversationSchema.index({ participants: 1, lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
