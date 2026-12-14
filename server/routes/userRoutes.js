const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { uploadAvatarImage } = require('../middleware/uploadMiddleware');
const {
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
} = require('../controllers/userController');

const router = express.Router();
router.use(authMiddleware);

router.get('/me', getMyProfile);
router.put('/me', updateMyProfile);
router.patch('/me', updateMyProfile);
router.post('/me/avatar', uploadAvatarImage, uploadMyAvatar);
router.delete('/me/avatar', deleteMyAvatar);
router.get('/me/blocked', listBlockedUsers);

router.get('/search', searchUsers);
router.get('/suggestions', getSuggestions);

// Follow request inbox (static paths declared before the dynamic /:username route)
router.get('/requests/incoming', listIncomingFollowRequests);
router.post('/requests/:id/accept', acceptFollowRequest);
router.post('/requests/:id/reject', rejectFollowRequest);

router.put('/:id', ensureSelfOwnership, updateMyProfile);
router.patch('/:id', ensureSelfOwnership, updateMyProfile);
router.post('/:id/avatar', ensureSelfOwnership, uploadAvatarImage, uploadMyAvatar);
router.delete('/:id/avatar', ensureSelfOwnership, deleteMyAvatar);

router.post('/:id/follow', followUser);
router.delete('/:id/follow', unfollowUser);
router.get('/:id/followers', getFollowers);
router.get('/:id/following', getFollowing);
router.post('/:id/block', blockUser);
router.delete('/:id/block', unblockUser);

router.get('/:username', getUserByUsername);

module.exports = router;
