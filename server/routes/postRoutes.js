const express = require('express');
const { createPost, getFeed, getExplorePosts, getUserPosts, getPost, likePost, addComment, deletePost } = require('../controllers/postController');
const { reportPost } = require('../controllers/reportController');
const authMiddleware = require('../middleware/authMiddleware');
const { uploadPostImage } = require('../middleware/uploadMiddleware');
const { writeLimiter } = require('../middleware/securityMiddleware');

const router = express.Router();
router.use(authMiddleware);

router.get('/feed', getFeed);
router.get('/explore', getExplorePosts);
router.get('/user/:username', getUserPosts);
router.get('/:id', getPost);
router.get('/:id/likes', getPostLikes);

router.post('/', writeLimiter, uploadPostImage, createPost);

router.post('/:id/like', likePost);
router.post('/:id/comments', addComment);
router.post('/:id/report', reportPost);

router.delete('/:id', deletePost);

module.exports = router;
