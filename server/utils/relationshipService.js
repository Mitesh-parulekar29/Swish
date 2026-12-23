const mongoose = require('mongoose');
const User = require('../models/User');
const FollowRequest = require('../models/FollowRequest');

const sameId = (a, b) => String(a) === String(b);
const hasId = (list, id) => (list || []).some((x) => sameId(x, id));

/** True when either account has blocked the other. */
function isBlockedBetween(a, b) {
  return hasId(a.blockedUsers, b._id) || hasId(b.blockedUsers, a._id);
}

/**
 * Computes the viewer's relationship to a target account.
 * Returns { isSelf, isFollowing, isBlocked, blockedByTarget, isPrivate,
 *           followRequestStatus ('none'|'pending'|'accepted'|'rejected'),
 *           canViewContent }.
 * canViewContent is the single source of truth for private-profile/post access.
 */
async function getRelationship(viewer, target) {
  const isSelf = sameId(viewer._id, target._id);
  const isFollowing = hasId(target.followers, viewer._id);
  const isBlocked = hasId(viewer.blockedUsers, target._id);
  const blockedByTarget = hasId(target.blockedUsers, viewer._id);

  let followRequestStatus = 'none';
  if (!isSelf && !isFollowing && !isBlocked && !blockedByTarget && target.isPrivate) {
    const req = await FollowRequest.findOne({ requester: viewer._id, target: target._id })
      .select('status')
      .lean();
    if (req) followRequestStatus = req.status;
  }

  const blockedEitherWay = isBlocked || blockedByTarget;
  const canViewContent =
    !blockedEitherWay && (isSelf || !target.isPrivate || isFollowing);

  return {
    isSelf,
    isFollowing,
    isBlocked,
    blockedByTarget,
    isPrivate: Boolean(target.isPrivate),
    followRequestStatus,
    canViewContent,
  };
}

/** Removes every follow edge and pending/accepted request between two users. */
async function severRelationship(userAId, userBId) {
  const a = new mongoose.Types.ObjectId(userAId);
  const b = new mongoose.Types.ObjectId(userBId);
  await Promise.all([
    User.updateOne({ _id: a }, { $pull: { following: b, followers: b } }),
    User.updateOne({ _id: b }, { $pull: { following: a, followers: a } }),
    FollowRequest.deleteMany({
      $or: [
        { requester: a, target: b },
        { requester: b, target: a },
      ],
    }),
  ]);
}

/** Recomputes follower/following arrays into counts used by the public API (virtuals derive counts). */
async function fetchRelationUser(id, select = '') {
  return User.findById(id).select(select);
}

/**
 * Public list-row shape for followers/following/likers popups. Adds the viewer's own
 * relationship to each row (follow state and pending request) so the UI can show the
 * correct action without extra round trips. Never exposes email or private fields.
 */
async function decorateRelationUsers(users, viewerId, viewerFollowing) {
  const ids = users.map((u) => u._id);
  const pending = await FollowRequest.find({
    requester: viewerId,
    target: { $in: ids },
    status: 'pending',
  })
    .select('target')
    .lean();
  const pendingSet = new Set(pending.map((r) => String(r.target)));

  return users.map((u) => {
    const isMe = sameId(u._id, viewerId);
    const isFollowing = !isMe && hasId(viewerFollowing, u._id);
    let followRequestStatus = 'none';
    if (isFollowing) followRequestStatus = 'accepted';
    else if (!isMe && pendingSet.has(String(u._id))) followRequestStatus = 'pending';
    return {
      id: u._id,
      name: u.name,
      username: u.username,
      profileImage: u.profileImage || '',
      isPrivate: Boolean(u.isPrivate),
      isMe,
      isFollowing,
      followRequestStatus,
    };
  });
}

module.exports = {
  decorateRelationUsers,
  sameId,
  hasId,
  isBlockedBetween,
  getRelationship,
  severRelationship,
  fetchRelationUser,
};
