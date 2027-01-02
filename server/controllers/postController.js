const mongoose = require('mongoose');
const Post = require('../models/Post');
const { MAX_CAPTION_LENGTH, MAX_IMAGE_URL_LENGTH } = require('../models/Post');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { uploadImageBuffer, isCloudinaryConfigured } = require('../services/cloudinaryService');
const { deletePostWithCleanup } = require('../utils/postCleanup');
const { createNotificationSafe } = require('../utils/notificationService');
const { getRelationship, hasId, sameId, decorateRelationUsers } = require('../utils/relationshipService');

const CONTROL_CHARS_MULTILINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const DEFAULT_EXPLORE_WINDOW_DAYS = 30;
const EXPLORE_CANDIDATE_CAP = 200;

function parsePositiveIntParam(raw, fallback) {
  if (raw === undefined) return { value: fallback };
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) return { error: true };
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < 1) return { error: true };
  return { value: parsed };
}

function parsePaginationParams(query, { defaultLimit = 50, maxLimit = 50 } = {}) {
  const pageParsed = parsePositiveIntParam(query?.page, 1);
  if (pageParsed.error) return { error: 'Invalid pagination parameters' };

  const limitParsed = parsePositiveIntParam(query?.limit, defaultLimit);
  if (limitParsed.error) return { error: 'Invalid pagination parameters' };

  return {
    page: pageParsed.value,
    limit: Math.min(maxLimit, limitParsed.value),
  };
}

function isValidExternalImageUrl(value) {
  if (!value || value.length > MAX_IMAGE_URL_LENGTH) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const isVisibleComment = (comment) =>
  !comment.user || (!comment.user.isSuspended && !comment.user.isDeactivated && comment.user.isVerified !== false);

const serializeComment = (comment) => {
  const author = comment.user;
  const hasPopulatedAuthor = author && typeof author === 'object' && author.username;
  return {
    id: comment._id,
    text: comment.text || '',
    createdAt: comment.createdAt || null,
    user: hasPopulatedAuthor
      ? {
          id: author._id,
          name: author.name,
          username: author.username,
          profileImage: author.profileImage || '',
        }
      : null,
  };
};

async function checkPostAccess(postId, currentUser) {
  const post = await Post.findById(postId).select('user');
  if (!post) {
    return { errorStatus: 404, errorMessage: 'Post not found' };
  }

  const author = await User.findById(post.user).select('+blockedUsers isSuspended isDeactivated isVerified isPrivate followers');
  if (!author || author.isSuspended || author.isDeactivated || !author.isVerified) {
    return { errorStatus: 404, errorMessage: 'Post not found' };
  }

  const me = await User.findById(currentUser._id).select('+blockedUsers');
  const relationship = await getRelationship(me, author);
  if (relationship.isBlocked || relationship.blockedByTarget) {
    return { errorStatus: 404, errorMessage: 'Post not found' };
  }
  if (!relationship.canViewContent) {
    return { errorStatus: 403, errorMessage: 'This account is private. Follow it to see its posts.' };
  }

  return { post, author };
}

const serializePost = (post) => ({
  id: post._id,
  image: post.image || '',
  caption: post.caption || '',
  likesCount: post.likes?.length || 0,
  commentsCount: post.comments?.length || 0,
  isLiked: false,
  createdAt: post.createdAt,
  user: post.user && {
    id: post.user._id,
    name: post.user.name,
    username: post.user.username,
    profileImage: post.user.profileImage,
  },
});

const createPost = async (req, res) => {
  
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { caption = '', image = '' } = body;

    if (typeof caption !== 'string' || typeof image !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid post data' });
    }

    const trimmedCaption = caption.trim();
    const trimmedImage = image.trim();

    if (trimmedCaption.length > MAX_CAPTION_LENGTH || CONTROL_CHARS_MULTILINE.test(trimmedCaption)) {
      return res.status(400).json({
        success: false,
        message: `Caption must be ${MAX_CAPTION_LENGTH} valid characters or fewer`,
      });
    }

    const hasUploadedFile = Boolean(req.file);
    const hasImageString = Boolean(trimmedImage);
    const hasCaption = Boolean(trimmedCaption);

    if (!hasCaption && !hasUploadedFile && !hasImageString) {
      return res.status(400).json({ success: false, message: 'Add an image or caption' });
    }

    if (!hasUploadedFile && hasImageString && !isValidExternalImageUrl(trimmedImage)) {
      return res.status(400).json({
        success: false,
        message: 'Image URL must be a valid HTTP or HTTPS URL',
      });
    }

    let uploaded = null;
    if (hasUploadedFile) {
      if (!isCloudinaryConfigured()) {
        return res.status(503).json({ success: false, message: 'Image uploads are temporarily unavailable' });
      }
      uploaded = await uploadImageBuffer(req.file.buffer, {
        category: 'posts',
        ownerId: String(req.user._id),
        mimetype: req.file.mimetype,
      });
    }

    const post = await Post.create({
      user: req.user._id,
      caption: trimmedCaption,
      image: uploaded ? uploaded.url : trimmedImage,
      imagePublicId: uploaded ? uploaded.publicId : '',
      imageMeta: uploaded
        ? {
            width: uploaded.width,
            height: uploaded.height,
            bytes: uploaded.bytes,
            format: uploaded.format,
            mimeType: uploaded.mimeType,
          }
        : undefined,
    });

    await User.findByIdAndUpdate(req.user._id, { $inc: { postsCount: 1 } });
    await post.populate('user', 'name username profileImage');

    return res.status(201).json({ success: true, data: { post: serializePost(post) } });
  } catch (error) {
    console.error('CREATE POST ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Something went wrong while creating the post' });
  }
};

const getFeed = async (req, res) => {
  try {
    const pagination = parsePaginationParams(req.query, { defaultLimit: 50, maxLimit: 50 });
    if (pagination.error) {
      return res.status(400).json({ success: false, message: pagination.error });
    }
    const { page, limit } = pagination;

    const user = await User.findById(req.user._id).select('following blockedUsers');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Not authorized, user no longer exists' });
    }

    const usersBlockingMe = await User.find({ blockedUsers: req.user._id }).distinct('_id');
    const blockedSet = new Set([...(user.blockedUsers || []), ...usersBlockingMe].map((id) => String(id)));
    const candidateIds = [req.user._id, ...(user.following || [])].filter(
      (id) => !blockedSet.has(String(id))
    );
    const activeAuthors = await User.find({
      _id: { $in: candidateIds },
      isSuspended: false,
      isDeactivated: { $ne: true },
      isVerified: true,
    }).select('_id');
    const allowedIds = activeAuthors.map((u) => u._id);

    const feedFilter = { user: { $in: allowedIds } };
    const skip = (page - 1) * limit;

    const [posts, total] = await Promise.all([
      Post.find(feedFilter)
        .populate('user', 'name username profileImage')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit),
      Post.countDocuments(feedFilter),
    ]);

    return res.json({
      success: true,
      data: {
        posts: posts.map((post) => ({
          ...serializePost(post),
          isLiked: post.likes.some((id) => id.equals(req.user._id)),
        })),
        pagination: {
          page,
          limit,
          total,
          hasMore: skip + posts.length < total,
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load feed' });
  }
};

// GET /api/posts/explore
// Returns recent verified-campus posts ranked by engagement score (likes*2 + comments*3).
const getExplorePosts = async (req, res) => {
  try {
    const pagination = parsePaginationParams(req.query, { defaultLimit: 24, maxLimit: 50 });
    if (pagination.error) {
      return res.status(400).json({ success: false, message: pagination.error });
    }

    const daysParsed = parsePositiveIntParam(req.query.days, DEFAULT_EXPLORE_WINDOW_DAYS);
    if (daysParsed.error) {
      return res.status(400).json({ success: false, message: 'Invalid time window parameter' });
    }
    const windowDays = Math.min(365, daysParsed.value);
    const windowStart = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

    const [me, usersBlockingMe] = await Promise.all([
      User.findById(req.user._id).select('blockedUsers following'),
      User.find({ blockedUsers: req.user._id }).distinct('_id'),
    ]);
    if (!me) {
      return res.status(401).json({ success: false, message: 'Not authorized, user no longer exists' });
    }

    const excludedAuthors = [...(me.blockedUsers || []), ...usersBlockingMe];
    // Private accounts' posts are only visible to their followers (and the owner).
    const eligibleAuthors = await User.find({
      isSuspended: false,
      isDeactivated: { $ne: true },
      isVerified: true,
      _id: { $nin: excludedAuthors },
      $or: [{ isPrivate: false }, { isPrivate: { $exists: false } }, { _id: { $in: me.following || [] } }, { _id: req.user._id }],
    }).select('_id');
    const eligibleAuthorIds = eligibleAuthors.map((u) => u._id);

    if (eligibleAuthorIds.length === 0) {
      return res.json({
        success: true,
        data: {
          posts: [],
          pagination: { page: pagination.page, limit: pagination.limit, total: 0, hasMore: false },
          windowDays,
        },
      });
    }

    const candidates = await Post.find({
      user: { $in: eligibleAuthorIds },
      createdAt: { $gte: windowStart },
    })
      .populate('user', 'name username profileImage')
      .sort({ createdAt: -1, _id: -1 })
      .limit(EXPLORE_CANDIDATE_CAP);

    const ranked = candidates
      .map((post) => {
        const likesCount = post.likes?.length || 0;
        const commentsCount = post.comments?.length || 0;
        const trendingScore = likesCount * 2 + commentsCount * 3;
        return {
          post,
          likesCount,
          commentsCount,
          trendingScore,
          createdMs: post.createdAt ? new Date(post.createdAt).getTime() : 0,
        };
      })
      .sort((a, b) => {
        if (b.trendingScore !== a.trendingScore) return b.trendingScore - a.trendingScore;
        const totalDiff = b.likesCount + b.commentsCount - (a.likesCount + a.commentsCount);
        if (totalDiff !== 0) return totalDiff;
        if (b.createdMs !== a.createdMs) return b.createdMs - a.createdMs;
        return String(b.post._id).localeCompare(String(a.post._id));
      });

    const { page, limit } = pagination;
    const skip = (page - 1) * limit;
    const paged = ranked.slice(skip, skip + limit);

    return res.json({
      success: true,
      data: {
        posts: paged.map(({ post, trendingScore }) => ({
          ...serializePost(post),
          isLiked: post.likes.some((id) => id.equals(req.user._id)),
          trendingScore,
        })),
        pagination: {
          page,
          limit,
          total: ranked.length,
          hasMore: skip + paged.length < ranked.length,
        },
        windowDays,
      },
    });
  } catch (error) {
    console.error('EXPLORE ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to load explore posts' });
  }
};

const getUserPosts = async (req, res) => {
  try {
    const user = await User.findOne({
      username: req.params.username.toLowerCase(),
      isSuspended: false,
      isDeactivated: { $ne: true },
      isVerified: true,
    }).select('+blockedUsers isPrivate followers');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const me = await User.findById(req.user._id).select('+blockedUsers');
    const relationship = await getRelationship(me, user);
    if (relationship.isBlocked || relationship.blockedByTarget) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!relationship.canViewContent) {
      return res.json({ success: true, data: { posts: [], isPrivate: true } });
    }

    const posts = await Post.find({ user: user._id })
      .populate('user', 'name username profileImage')
      .sort({ createdAt: -1, _id: -1 })
      .limit(100);

    return res.json({
      success: true,
      data: {
        posts: posts.map((post) => ({
          ...serializePost(post),
          isLiked: post.likes.some((id) => id.equals(req.user._id)),
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load posts' });
  }
};

const getPost = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }
    const access = await checkPostAccess(req.params.id, req.user);
    if (access.errorStatus) {
      return res.status(access.errorStatus).json({ success: false, message: access.errorMessage });
    }

    const post = await Post.findById(req.params.id)
      .populate('user', 'name username profileImage')
      .populate('comments.user', 'name username profileImage isSuspended isDeactivated isVerified');
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

    const visibleComments = (post.comments || [])
      .filter(isVisibleComment)
      .map(serializeComment);

    return res.json({
      success: true,
      data: {
        post: {
          ...serializePost(post),
          isLiked: post.likes.some((id) => id.equals(req.user._id)),
          commentsCount: visibleComments.length,
          comments: visibleComments,
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load post' });
  }
};

const likePost = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }
    const access = await checkPostAccess(req.params.id, req.user);
    if (access.errorStatus) {
      return res.status(access.errorStatus).json({ success: false, message: access.errorMessage });
    }

    // Atomic toggle prevents duplicate likes and lost updates under concurrent requests.
    const unlikedPost = await Post.findOneAndUpdate(
      { _id: req.params.id, likes: req.user._id },
      { $pull: { likes: req.user._id } },
      { returnDocument: 'after', select: 'likes' }
    );
    if (unlikedPost) {
      return res.json({
        success: true,
        data: { liked: false, likesCount: unlikedPost.likes.length },
      });
    }

    const likedPost = await Post.findOneAndUpdate(
      { _id: req.params.id, likes: { $ne: req.user._id } },
      { $addToSet: { likes: req.user._id } },
      { returnDocument: 'after', select: 'likes' }
    );
    if (likedPost) {
      await createNotificationSafe({
        recipientId: access.post.user,
        actorId: req.user._id,
        type: 'like',
        postId: access.post._id,
      });
      return res.json({
        success: true,
        data: { liked: true, likesCount: likedPost.likes.length },
      });
    }

    const current = await Post.findById(req.params.id).select('likes');
    if (!current) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }
    return res.json({
      success: true,
      data: {
        liked: current.likes.some((id) => id.equals(req.user._id)),
        likesCount: current.likes.length,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update like' });
  }
};

const addComment = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }
    const rawText = req.body?.text;
    if (typeof rawText !== 'string') {
      return res.status(400).json({ success: false, message: 'Comment cannot be empty' });
    }
    const text = rawText.trim();
    if (!text) return res.status(400).json({ success: false, message: 'Comment cannot be empty' });
    if (text.length > 1000 || CONTROL_CHARS_MULTILINE.test(text)) {
      return res.status(400).json({ success: false, message: 'Comment must be 1000 valid characters or fewer' });
    }

    const access = await checkPostAccess(req.params.id, req.user);
    if (access.errorStatus) {
      return res.status(access.errorStatus).json({ success: false, message: access.errorMessage });
    }

    const updatedPost = await Post.findByIdAndUpdate(
      req.params.id,
      { $push: { comments: { user: req.user._id, text } } },
      { returnDocument: 'after', runValidators: true }
    ).populate('comments.user', 'name username profileImage isSuspended isDeactivated isVerified');

    if (!updatedPost) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    const addedComment = updatedPost.comments[updatedPost.comments.length - 1];
    const visibleCommentsCount = updatedPost.comments.filter(isVisibleComment).length;
    await createNotificationSafe({
      recipientId: access.post.user,
      actorId: req.user._id,
      type: 'comment',
      postId: updatedPost._id,
      commentId: addedComment._id,
      commentExcerpt: text.slice(0, 140),
    });
    return res.status(201).json({
      success: true,
      data: {
        commentsCount: visibleCommentsCount,
        comment: serializeComment(addedComment),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to add comment' });
  }
};

const deletePost = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }
    const post = await Post.findOne({ _id: req.params.id, user: req.user._id });
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    await deletePostWithCleanup(post, { moderationNotes: 'Post deleted by author' });
    return res.json({ success: true, message: 'Post deleted' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete post' });
  }
};

// PATCH /api/posts/:id  { caption } — owner only.
const updatePostCaption = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof body.caption !== 'string') {
      return res.status(400).json({ success: false, message: 'Caption must be a string' });
    }
    const caption = body.caption.trim();
    if (caption.length > MAX_CAPTION_LENGTH || CONTROL_CHARS_MULTILINE.test(caption)) {
      return res.status(400).json({
        success: false,
        message: `Caption must be ${MAX_CAPTION_LENGTH} valid characters or fewer`,
      });
    }

    const post = await Post.findOne({ _id: req.params.id, user: req.user._id });
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    if (!caption && !post.image) {
      return res.status(400).json({ success: false, message: 'A post needs a caption or an image' });
    }

    post.caption = caption;
    await post.save();
    await post.populate('user', 'name username profileImage');

    return res.json({
      success: true,
      message: 'Caption updated',
      data: {
        post: {
          ...serializePost(post),
          isLiked: post.likes.some((id) => id.equals(req.user._id)),
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update caption' });
  }
};

// GET /api/posts/:id/likes — people who liked a post, respecting post visibility and blocks.
const listPostLikes = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }
    const access = await checkPostAccess(req.params.id, req.user);
    if (access.errorStatus) {
      return res.status(access.errorStatus).json({ success: false, message: access.errorMessage });
    }

    const [post, me] = await Promise.all([
      Post.findById(req.params.id).select('likes'),
      User.findById(req.user._id).select('following blockedUsers'),
    ]);
    const blockedIds = new Set((me.blockedUsers || []).map(String));

    const likers = await User.find({
      _id: { $in: post.likes },
      isSuspended: false,
      isDeactivated: { $ne: true },
      isVerified: true,
      blockedUsers: { $ne: req.user._id },
    }).select('name username profileImage isPrivate');

    const visible = likers.filter((u) => !blockedIds.has(String(u._id)));
    const users = await decorateRelationUsers(visible, req.user._id, me.following);

    return res.json({ success: true, data: { users, count: post.likes.length } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load likes' });
  }
};

// DELETE /api/posts/:id/comments/:commentId
// Allowed for the comment's author, the post owner, or an administrator.
const deleteComment = async (req, res) => {
  try {
    const { id, commentId } = req.params;
    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(commentId)) {
      return res.status(400).json({ success: false, message: 'Invalid ID' });
    }

    const post = await Post.findById(id).select('user comments');
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found' });

    const isCommentAuthor = sameId(comment.user, req.user._id);
    const isPostOwner = sameId(post.user, req.user._id);
    const isAdmin = req.user.role === 'admin';
    if (!isCommentAuthor && !isPostOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'You can only delete your own comments' });
    }

    await Post.updateOne({ _id: post._id }, { $pull: { comments: { _id: comment._id } } });
    await Notification.deleteMany({ type: 'comment', commentId: comment._id });

    const updated = await Post.findById(post._id)
      .select('comments')
      .populate('comments.user', 'isSuspended isDeactivated isVerified');
    const visibleCommentsCount = updated ? updated.comments.filter(isVisibleComment).length : 0;
    return res.json({
      success: true,
      message: 'Comment deleted',
      data: { commentId: comment._id, commentsCount: visibleCommentsCount },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete comment' });
  }
};

module.exports = {
  updatePostCaption,
  listPostLikes,
  deleteComment,
  createPost,
  getFeed,
  getExplorePosts,
  getUserPosts,
  getPost,
  likePost,
  addComment,
  deletePost,
};
