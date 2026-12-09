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
} = require('../controllers/userController');

const router = express.Router();
router.use(authMiddleware);

router.get('/me', getMyProfile);
router.put('/me', updateMyProfile);
router.patch('/me', updateMyProfile);
router.post('/me/avatar', uploadAvatarImage, uploadMyAvatar);
router.delete('/me/avatar', deleteMyAvatar);

router.get('/search', searchUsers);
router.get('/suggestions', getSuggestions);
router.get('/:username', getUserByUsername);

router.put('/:id', ensureSelfOwnership, updateMyProfile);
router.patch('/:id', ensureSelfOwnership, updateMyProfile);
router.post('/:id/avatar', ensureSelfOwnership, uploadAvatarImage, uploadMyAvatar);
router.delete('/:id/avatar', ensureSelfOwnership, deleteMyAvatar);

router.post('/:id/follow', followUser);
router.delete('/:id/follow', unfollowUser);
router.get('/:id/followers', getFollowers);
router.get('/:id/following', getFollowing);

module.exports = router;
