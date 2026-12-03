
const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');

const {
  uploadChatAttachment,
} = require('../middleware/chatUploadMiddleware');

const {
  getConversations,
  createConversation,
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  markMessagesAsRead,
  getUnreadCount,
} = require('../controllers/messageController');

const router = express.Router();

const handleChatUpload = (req, res, next) => {
  if (req.is('multipart/form-data')) {
    return uploadChatAttachment(req, res, next);
  }

  next();
};

// All message routes require authentication.
router.use(authMiddleware);

// Conversations
router.get('/', getConversations);
router.post('/conversations', createConversation);

// Unread messages
router.get('/unread-count', getUnreadCount);

// Individual conversation messages
router.get('/conversations/:id', getMessages);
router.post('/conversations/:id', handleChatUpload, sendMessage);
router.put('/conversations/:id/read', markMessagesAsRead);

// Edit and delete messages
router.put(
  '/:conversationId/:messageId',
  editMessage
);

router.delete(
  '/:conversationId/:messageId',
  deleteMessage
);

module.exports = router;
