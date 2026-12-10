const User = require('../models/User');
const Report = require('../models/Report');
const Notification = require('../models/Notification');
const { POSTS_UPLOAD_DIR, removeLocalFileIfSafe } = require('../middleware/uploadMiddleware');
const { deleteImageByPublicId } = require('../services/cloudinaryService');

/**
 * Deletes a post document, decrements its author's postsCount safely, removes
 * any locally uploaded post image, and resolves pending reports on that post.
 */
async function deletePostWithCleanup(post, { reviewedBy = null, moderationNotes = '' } = {}) {
  const imagePath = post.image;
  const imagePublicId = post.imagePublicId;
  const authorId = post.user;
  const postId = post._id;

  await post.deleteOne();
  await User.findOneAndUpdate(
    { _id: authorId, postsCount: { $gt: 0 } },
    { $inc: { postsCount: -1 } }
  );
  removeLocalFileIfSafe(imagePath, '/uploads/posts/', POSTS_UPLOAD_DIR);
  if (imagePublicId) await deleteImageByPublicId(imagePublicId);

  const [reportUpdate] = await Promise.all([
    Report.updateMany(
      { post: postId, status: 'pending' },
      {
        $set: {
          status: 'resolved',
          moderationAction: 'post_removed',
          reviewedBy,
          reviewedAt: new Date(),
          moderationNotes,
        },
      }
    ),
    Notification.deleteMany({ post: postId }),
  ]);

  return reportUpdate.modifiedCount || 0;
}

module.exports = { deletePostWithCleanup };
