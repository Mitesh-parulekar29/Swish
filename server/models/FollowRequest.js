const mongoose = require('mongoose');

const FOLLOW_REQUEST_STATUSES = Object.freeze(['pending', 'accepted', 'rejected']);

const followRequestSchema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    target: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: FOLLOW_REQUEST_STATUSES, default: 'pending', required: true },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// One request record per (requester, target) pair; re-requesting reuses the record.
followRequestSchema.index({ requester: 1, target: 1 }, { unique: true });
// Lists of incoming requests for a private target.
followRequestSchema.index({ target: 1, status: 1, createdAt: -1 });

const FollowRequest = mongoose.model('FollowRequest', followRequestSchema);
FollowRequest.FOLLOW_REQUEST_STATUSES = FOLLOW_REQUEST_STATUSES;

module.exports = FollowRequest;
