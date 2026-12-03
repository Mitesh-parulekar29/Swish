
const mongoose = require('mongoose');
const path = require('path');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const { includesId } = require('../utils/blockHelpers');
const fs = require('fs');

const removeUploadedFile = (file) => {
  if (file?.path) {
    fs.unlink(file.path, (error) => {
      if (error) {
        console.error('Failed to remove uploaded file:', error);
      }
    });
  }
};

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const getOtherParticipant = (conversation, userId) => {
  return conversation.participants.find(
    (participant) => participant._id.toString() !== userId.toString()
  );
};

// Checks whether either user has blocked the other.
const checkMessagingPermission = async (userId, otherUserId) => {
  const otherUser = await User.findById(otherUserId).select(
    'blockedUsers isSuspended'
  );

  if (!otherUser || otherUser.isSuspended) {
    return { allowed: false, message: 'User not found' };
  }

  const currentUser = await User.findById(userId).select('blockedUsers');

  if (
    includesId(currentUser?.blockedUsers, otherUserId) ||
    includesId(otherUser.blockedUsers, userId)
  ) {
    return {
      allowed: false,
      message: 'You cannot message this user',
    };
  }

  return { allowed: true };
};

// GET /api/messages
// Get all conversations belonging to the logged-in user.
const getConversations = async (req, res) => {
  try {
    const conversations = await Conversation.find({
      participants: req.user._id,
    })
      .populate('participants', 'name username profileImage isVerified')
      .populate({
        path: 'lastMessage',
        select: 'sender receiver content type attachment readAt createdAt editedAt',
      })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .lean();

    const data = await Promise.all(
      conversations.map(async (conversation) => {
        const otherUser = conversation.participants.find(
          (user) => user._id.toString() !== req.user._id.toString()
        );

        const unreadCount = await Message.countDocuments({
          conversation: conversation._id,
          receiver: req.user._id,
          readAt: null,
        });

        return {
          ...conversation,
          otherUser: otherUser || null,
          unreadCount,
        };
      })
    );

    return res.json({
      success: true,
      data: { conversations: data },
    });
  } catch (error) {
    console.error('Get conversations error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load conversations',
    });
  }
};

// POST /api/messages/conversations
// Start a new conversation or retrieve an existing one.
const createConversation = async (req, res) => {
  try {
    const { recipientId } = req.body;

    if (!recipientId || !isValidId(recipientId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid recipient ID is required',
      });
    }

    if (req.user._id.toString() === recipientId.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot start a conversation with yourself',
      });
    }

    const permission = await checkMessagingPermission(
      req.user._id,
      recipientId
    );

    if (!permission.allowed) {
      return res.status(403).json({
        success: false,
        message: permission.message,
      });
    }

    const participantIds = [
      req.user._id.toString(),
      recipientId.toString(),
    ].sort();

    const participantKey = participantIds.join(':');

    let conversation = await Conversation.findOne({ participantKey });

    let created = false;

    if (!conversation) {
      try {
        conversation = await Conversation.create({
          participants: [req.user._id, recipientId],
        });
        created = true;
      } catch (error) {
        if (error.code === 11000) {
          conversation = await Conversation.findOne({ participantKey });
        } else {
          throw error;
        }
      }
    }

    if (!conversation) {
      throw new Error('Unable to create or retrieve conversation');
    }

    await conversation.populate(
      'participants',
      'name username profileImage isVerified'
    );

    return res.status(created ? 201 : 200).json({
      success: true,
      message: created
        ? 'Conversation created'
        : 'Conversation retrieved',
      data: { conversation },
    });
  } catch (error) {
    console.error('Create conversation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create conversation',
    });
  }
};

// GET /api/messages/conversations/:id
// Get messages visible to the logged-in user.
const getMessages = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      participants: req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || 50, 1),
      100
    );

    const query = {
      conversation: id,
      deletedFor: { $ne: req.user._id },
      deletedForEveryone: { $ne: true },
    };

    if (req.query.before) {
      if (!isValidId(req.query.before)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid message cursor',
        });
      }

      const cursor = await Message.findOne({
        _id: req.query.before,
        conversation: id,
      }).select('createdAt');

      if (!cursor) {
        return res.status(400).json({
          success: false,
          message: 'Message cursor not found',
        });
      }

      query.createdAt = { $lt: cursor.createdAt };
    }

    const messages = await Message.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .populate('sender', 'name username profileImage')
      .populate('receiver', 'name username profileImage')
      .lean();

    return res.json({
      success: true,
      data: {
        messages: messages.reverse(),
        hasMore: messages.length === limit,
      },
    });
  } catch (error) {
    console.error('Get messages error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to load messages',
    });
  }
};

// POST /api/messages/conversations/:id
// Send a text, image or video message.
const sendMessage = async (req, res) => {
  let messageCreated = false;

  try {
    const { id } = req.params;

    const content =
      typeof req.body.content === 'string'
        ? req.body.content.trim()
        : '';

    if (!isValidId(id)) {
      removeUploadedFile(req.file);

      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      participants: req.user._id,
    });

    if (!conversation) {
      removeUploadedFile(req.file);

      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const receiverId = conversation.participants.find(
      (participant) =>
        participant.toString() !== req.user._id.toString()
    );

    const permission = await checkMessagingPermission(
      req.user._id,
      receiverId
    );

    if (!permission.allowed) {
      removeUploadedFile(req.file);

      return res.status(403).json({
        success: false,
        message: permission.message,
      });
    }

    // Determine whether this is a text, image or video message.
    let type = 'text';
    let attachment = null;

    if (req.file) {
      type = req.file.mimetype.startsWith('image/')
        ? 'image'
        : 'video';

      attachment = {
        url: `/uploads/messages/${req.file.filename}`,
        publicId: null,
        mimeType: req.file.mimetype,
        size: req.file.size,
      };
    } else {
      if (!content) {
        return res.status(400).json({
          success: false,
          message: 'Message cannot be empty',
        });
      }

      if (content.length > 5000) {
        return res.status(400).json({
          success: false,
          message: 'Message cannot exceed 5000 characters',
        });
      }
    }

    const message = await Message.create({
      conversation: conversation._id,
      sender: req.user._id,
      receiver: receiverId,
      type,
      content,
      attachment,
    });

    messageCreated = true;

    await Conversation.updateOne(
      { _id: conversation._id },
      {
        $set: {
          lastMessage: message._id,
          lastMessageAt: message.createdAt,
        },
      }
    );

    const populatedMessage = await Message.findById(message._id)
      .populate('sender', 'name username profileImage')
      .populate('receiver', 'name username profileImage');

    // Broadcast the message to both users' connected devices.
    const io = req.app.get('io');

    if (io) {
      const senderRoom = `user:${req.user._id}`;
      const receiverRoom = `user:${receiverId}`;

      io.to(senderRoom)
        .to(receiverRoom)
        .emit('message:new', populatedMessage);

      const unreadCount = await Message.countDocuments({
        receiver: receiverId,
        readAt: null,
      });

      io.to(receiverRoom).emit('unread:count', {
        unreadCount,
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Message sent successfully',
      data: { message: populatedMessage },
    });
  } catch (error) {
    console.error('Send message error:', error);

    if (!messageCreated) {
      removeUploadedFile(req.file);
    }

    return res.status(500).json({
      success: false,
      message: 'Failed to send message',
    });
  }
};

// PUT /api/messages/:conversationId/:messageId
// Edit only your own text messages.
const editMessage = async (req, res) => {
  try {
    const { conversationId, messageId } = req.params;

    const content =
      typeof req.body.content === 'string'
        ? req.body.content.trim()
        : '';

    if (!isValidId(conversationId) || !isValidId(messageId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid message or conversation ID',
      });
    }

    if (!content || content.length > 5000) {
      return res.status(400).json({
        success: false,
        message: 'Message must contain 1–5000 characters',
      });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const otherUserId = conversation.participants.find(
      (participant) =>
        participant.toString() !== req.user._id.toString()
    );

    const permission = await checkMessagingPermission(
      req.user._id,
      otherUserId
    );

    if (!permission.allowed) {
      return res.status(403).json({
        success: false,
        message: permission.message,
      });
    }

    const message = await Message.findOne({
      _id: messageId,
      conversation: conversationId,
      sender: req.user._id,
      type: 'text',
    });

    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Text message not found or you cannot edit it',
      });
    }

    message.content = content;
    message.editedAt = new Date();

    await message.save();

    const populatedMessage = await Message.findById(message._id)
      .populate('sender', 'name username profileImage')
      .populate('receiver', 'name username profileImage');

    const io = req.app.get('io');

    if (io) {
      io.to(`user:${req.user._id}`)
        .to(`user:${otherUserId}`)
        .emit('message:updated', populatedMessage);
    }

    return res.json({
      success: true,
      message: 'Message updated',
      data: { message: populatedMessage },
    });
  } catch (error) {
    console.error('Edit message error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to edit message',
    });
  }
};

// DELETE /api/messages/:conversationId/:messageId
// Delete for me: hide the message only for the current user.
// Delete for everyone: only the sender can remove it for both users.
const deleteMessage = async (req, res) => {
  try {
    const { conversationId, messageId } = req.params;
    const deleteType = req.body?.deleteType || 'me';

    if (!isValidId(conversationId) || !isValidId(messageId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid message or conversation ID',
      });
    }

    if (!['me', 'everyone'].includes(deleteType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid delete type',
      });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const message = await Message.findOne({
      _id: messageId,
      conversation: conversationId,
      deletedForEveryone: { $ne: true },
    });

    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Message not found',
      });
    }

    const isSender =
      message.sender.toString() === req.user._id.toString();

    const otherUserId = conversation.participants.find(
      (participant) =>
        participant.toString() !== req.user._id.toString()
    );

    if (deleteType === 'everyone' && !isSender) {
      return res.status(403).json({
        success: false,
        message: 'You can only delete your own messages for everyone',
      });
    }

    if (deleteType === 'me') {
      const alreadyDeleted = message.deletedFor.some(
        (userId) => userId.toString() === req.user._id.toString()
      );

      if (!alreadyDeleted) {
        message.deletedFor.push(req.user._id);
        await message.save();
      }

      const payload = {
        messageId: message._id.toString(),
        conversationId: conversationId.toString(),
        deleteType: 'me',
        deletedBy: req.user._id.toString(),
      };

      const io = req.app.get('io');

      // Notify only this user's connected devices.
      if (io) {
        io.to(`user:${req.user._id}`).emit('message:deleted', payload);
      }

      return res.json({
        success: true,
        message: 'Message deleted from your chat',
        data: payload,
      });
    }

    // Delete for everyone: only the original sender reaches this section.

// Save the attachment URL before clearing the message.
const attachmentUrl = message.attachment?.url;

// Use updateOne instead of save() because the Message schema
// validates that text messages have content and media messages
// have an attachment URL.
const updateResult = await Message.updateOne(
  {
    _id: messageId,
    conversation: conversationId,
    sender: req.user._id,
    deletedForEveryone: { $ne: true },
  },
  {
    $set: {
      deletedForEveryone: true,
      content: '',
      attachment: {
        url: '',
        publicId: '',
        mimeType: '',
        size: 0,
      },
    },
  }
);

if (updateResult.matchedCount === 0) {
  return res.status(404).json({
    success: false,
    message: 'Message not found or already deleted',
  });
}

// Remove the attachment file, if this message had one.
if (attachmentUrl?.startsWith('/uploads/messages/')) {
  const filename = path.basename(attachmentUrl);

  const filePath = path.join(
    __dirname,
    '..',
    'uploads',
    'messages',
    filename
  );

  fs.unlink(filePath, (error) => {
    if (error && error.code !== 'ENOENT') {
      console.error('Failed to delete chat attachment:', error);
    }
  });
}

    // Find the newest message that has not been deleted for everyone.
    const latestMessage = await Message.findOne({
      conversation: conversationId,
      deletedForEveryone: { $ne: true },
    })
      .sort({ createdAt: -1, _id: -1 })
      .select('_id createdAt');

    await Conversation.updateOne(
      { _id: conversationId },
      {
        $set: {
          lastMessage: latestMessage?._id || null,
          lastMessageAt: latestMessage?.createdAt || null,
        },
      }
    );

    const payload = {
      messageId: message._id.toString(),
      conversationId: conversationId.toString(),
      deleteType: 'everyone',
      deletedBy: req.user._id.toString(),
      lastMessage: latestMessage?._id || null,
      lastMessageAt: latestMessage?.createdAt || null,
    };

    const io = req.app.get('io');

    if (io) {
      io.to(`user:${req.user._id}`)
        .to(`user:${otherUserId}`)
        .emit('message:deleted', payload);
    }

    return res.json({
      success: true,
      message: 'Message deleted for everyone',
      data: payload,
    });
  } catch (error) {
    console.error('Delete message error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to delete message',
    });
  }
};

// PUT /api/messages/conversations/:id/read
// Mark all messages received in this conversation as read.
const markMessagesAsRead = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      participants: req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const otherUserId = conversation.participants.find(
      (participant) =>
        participant.toString() !== req.user._id.toString()
    );

    const permission = await checkMessagingPermission(
      req.user._id,
      otherUserId
    );

    if (!permission.allowed) {
      return res.status(403).json({
        success: false,
        message: permission.message,
      });
    }

    const readAt = new Date();

    const result = await Message.updateMany(
      {
        conversation: conversation._id,
        receiver: req.user._id,
        readAt: null,
      },
      {
        $set: { readAt },
      }
    );

    await Conversation.updateOne(
      {
        _id: conversation._id,
        'participantReadStates.user': req.user._id,
      },
      {
        $set: {
          'participantReadStates.$.lastReadAt': readAt,
        },
      }
    );

    // Notify the sender that their messages have been read.
    const io = req.app.get('io');

    if (io) {
      io.to(`user:${otherUserId}`).emit('messages:read', {
        conversationId: id,
        readerId: req.user._id.toString(),
        readAt,
      });

      const unreadCount = await Message.countDocuments({
        receiver: req.user._id,
        readAt: null,
      });

      io.to(`user:${req.user._id}`).emit('unread:count', {
        unreadCount,
      });
    }

    return res.json({
      success: true,
      message: 'Messages marked as read',
      data: {
        readCount: result.modifiedCount,
        readAt,
      },
    });
  } catch (error) {
    console.error('Mark messages as read error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to mark messages as read',
    });
  }
};

// GET /api/messages/unread-count
const getUnreadCount = async (req, res) => {
  try {
    const unreadCount = await Message.countDocuments({
      receiver: req.user._id,
      readAt: null,
    });

    return res.json({
      success: true,
      data: { unreadCount },
    });
  } catch (error) {
    console.error('Unread count error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to get unread message count',
    });
  }
};

module.exports = {
  getConversations,
  createConversation,
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  markMessagesAsRead,
  getUnreadCount,
};
