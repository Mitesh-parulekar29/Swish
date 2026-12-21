const mongoose = require('mongoose');
const Post = require('../models/Post');
const User = require('../models/User');
const Report = require('../models/Report');
const { REPORT_REASONS } = require('../models/Report');
const { isPlainObject } = require('../middleware/validateAuth');

const CONTROL_CHARS_MULTILINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

// POST /api/posts/:id/report
const reportPost = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid post ID' });
    }

    if (!isPlainObject(req.body)) {
      return res.status(400).json({ success: false, message: 'Invalid report payload' });
    }

    const rawReason = typeof req.body.reason === 'string' ? req.body.reason.trim().toLowerCase() : '';
    if (!REPORT_REASONS.includes(rawReason)) {
      return res.status(400).json({
        success: false,
        message: `Reason must be one of: ${REPORT_REASONS.join(', ')}`,
      });
    }

    let description = '';
    if (req.body.description !== undefined) {
      if (typeof req.body.description !== 'string') {
        return res.status(400).json({ success: false, message: 'Description must be a string' });
      }
      description = req.body.description.trim();
      if (description.length > 500 || CONTROL_CHARS_MULTILINE.test(description)) {
        return res.status(400).json({
          success: false,
          message: 'Description must be 500 valid characters or fewer',
        });
      }
    }

    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    if (post.user.equals(req.user._id)) {
      return res.status(400).json({
        success: false,
        code: 'SELF_REPORT_FORBIDDEN',
        message: 'You cannot report your own post',
      });
    }

    const author = await User.findById(post.user).select('username isSuspended isDeactivated isVerified blockedUsers');
    if (!author || author.isSuspended || author.isDeactivated || !author.isVerified) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    const existingPending = await Report.exists({
      post: post._id,
      reporter: req.user._id,
      status: 'pending',
    });
    if (existingPending) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_ACTIVE_REPORT',
        message: 'You already have an active report for this post',
      });
    }

    const report = await Report.create({
      post: post._id,
      postAuthor: author._id,
      reporter: req.user._id,
      reason: rawReason,
      description,
      postSnapshot: {
        caption: post.caption || '',
        image: post.image || '',
        authorUsername: author.username || '',
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Report submitted for administrator review',
      data: {
        report: {
          id: report._id,
          postId: report.post,
          reason: report.reason,
          status: report.status,
          createdAt: report.createdAt,
        },
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_ACTIVE_REPORT',
        message: 'You already have an active report for this post',
      });
    }
    console.error('REPORT POST ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to submit report' });
  }
};

module.exports = { reportPost };
