const mongoose = require('mongoose');
const Post = require('../models/Post');
const { MAX_CAPTION_LENGTH, MAX_IMAGE_URL_LENGTH } = require('../models/Post');
const User = require('../models/User');
const { safeUnlink } = require('../middleware/uploadMiddleware');
const { deletePostWithCleanup } = require('../utils/postCleanup');
const { createNotificationSafe } = require('../utils/notificationService');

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

  const author = await User.findById(post.user).select('isSuspended isVerified blockedUsers');
  if (!author || author.isSuspended || !author.isVerified) {
    return { errorStatus: 404, errorMessage: 'Post not found' };
  }

  const currentBlockedAuthor = (currentUser.blockedUsers || []).some((id) => id.equals(author._id));
  const authorBlockedCurrent = (author.blockedUsers || []).some((id) => id.equals(currentUser._id));
  if (currentBlockedAuthor || authorBlockedCurrent) {
    return { errorStatus: 403, errorMessage: 'You cannot interact with this post' };
  }

  return { post, author };
}

const serializePost = (post) => ({
  id: post._id,
  image: post.image || '',
  caption: post.caption || '',
  likesCount: post.likes?.length || 0,
  commentsCount: post.comments?.filter((c) => !c.parentId).length || 0,
  isLiked: false,
  createdAt: post.createdAt,
  user: post.user && {
    id: post.user._id,
    name: post.user.name,
    username: post.user.username,
    profileImage: post.user.profileImage,
  },
});

const serializeComment = (c, currentUserId) => ({
  _id: c._id,
  text: c.text,
  parentId: c.parentId || null,
  createdAt: c.createdAt,
  likesCount: c.likes?.length || 0,
  isLiked: currentUserId ? c.likes?.some((id) => id.equals(currentUserId)) : false,
  user: c.user && typeof c.user === 'object' && c.user.username
    ? {
        id: c.user._id,
        _id: c.user._id,
        name: c.user.name,
        username: c.user.username,
        profileImage: c.user.profileImage,
      }
    : null,
});

const createPost = async (req, res) => {
  const uploadedPath = req.file?.path;

  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { caption = '', image = '' } = body;

    if (typeof caption !== 'string' || typeof image !== 'string') {
      safeUnlink(uploadedPath);
      return res.status(400).json({ success: false, message: 'Invalid post data' });
    }
    if (caption.length > MAX_CAPTION) {
      return res.status(400).json({ success: false, message: `Caption must be ${MAX_CAPTION} characters or fewer` });
    }
    // Remote image URLs must be plain http(s) - blocks javascript:/data: URLs.
    if (image.trim() && !/^https?:\/\/\S+$/i.test(image.trim())) {
      return res.status(400).json({ success: false, message: 'Image must be a valid http(s) URL' });
    }

    const trimmedCaption = caption.trim();
    const trimmedImage = image.trim();

    if (trimmedCaption.length > MAX_CAPTION_LENGTH || CONTROL_CHARS_MULTILINE.test(trimmedCaption)) {
      safeUnlink(uploadedPath);
      return res.status(400).json({
        success: false,
        message: `Caption must be ${MAX_CAPTION_LENGTH} valid characters or fewer`,
      });
    }

    const hasUploadedFile = Boolean(req.file);
    const hasImageString = Boolean(trimmedImage);
    const hasCaption = Boolean(trimmedCaption);

    if (!hasCaption && !hasUploadedFile && !hasImageString) {
      safeUnlink(uploadedPath);
      return res.status(400).json({ success: false, message: 'Add an image or caption' });
    }

    if (!hasUploadedFile && hasImageString && !isValidExternalImageUrl(trimmedImage)) {
      return res.status(400).json({
        success: false,
        message: 'Image URL must be a valid HTTP or HTTPS URL',
      });
    }

    const post = await Post.create({
      user: req.user._id,
      caption: trimmedCaption,
      image: hasUploadedFile ? `/uploads/posts/${req.file.filename}` : trimmedImage,
    });

    await User.findByIdAndUpdate(req.user._id, { $inc: { postsCount: 1 } });
    await post.populate('user', 'name username profileImage');

    return res.status(201).json({ success: true, data: { post: serializePost(post) } });
  } catch (error) {
    safeUnlink(uploadedPath);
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

    const blockedSet = new Set((user.blockedUsers || []).map((id) => String(id)));
    const candidateIds = [req.user._id, ...(user.following || [])].filter(
      (id) => !blockedSet.has(String(id))
    );
    const activeAuthors = await User.find({
      _id: { $in: candidateIds },
      isSuspended: false,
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
      User.findById(req.user._id).select('blockedUsers'),
      User.find({ blockedUsers: req.user._id }).distinct('_id'),
    ]);
    if (!me) {
      return res.status(401).json({ success: false, message: 'Not authorized, user no longer exists' });
    }

    const excludedAuthors = [...(me.blockedUsers || []), ...usersBlockingMe];
    const eligibleAuthors = await User.find({
      isSuspended: false,
      isVerified: true,
      _id: { $nin: excludedAuthors },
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
      isVerified: true,
    });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const isMe = user._id.equals(req.user._id);

    // This user has blocked the viewer -> show no posts at all
    if (!isMe && includesId(user.blockedUsers, req.user._id)) {
      return res.json({ success: true, data: { posts: [], isPrivate: false, isBlockedByUser: true } });
    }

    const isFollowing = user.followers.some((id) => id.equals(req.user._id));
    if (user.isPrivate && !isMe && !isFollowing) {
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
      .populate('comments.user', 'name username profileImage isSuspended isVerified');
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

    const visibleComments = (post.comments || [])
      .filter((c) => !c.user || (!c.user.isSuspended && c.user.isVerified !== false))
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
    ).populate('comments.user', 'name username profileImage');

    if (!updatedPost) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    const addedComment = updatedPost.comments[updatedPost.comments.length - 1];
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
        commentsCount: updatedPost.comments.length,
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

module.exports = {
  createPost,
  getFeed,
  getExplorePosts,
  getUserPosts,
  getPost,
  likePost,
  addComment,
  deletePost,
};
