const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { uploadDmImage } = require('../middleware/uploadMiddleware');
const {
  listConversations,
  getUnreadMessageCount,
  getOrCreateConversation,
  listMessages,
  sendMessage,
  markConversationRead,
  getAttachmentRedirect,
  getConversationHeader,
  deleteConversation,
  editMessage,
  deleteMessage,
} = require('../controllers/messageController');

const router = express.Router();
router.use(authMiddleware);

router.get('/conversations', listConversations);
router.post('/conversations', getOrCreateConversation);
router.get('/unread-count', getUnreadMessageCount);
router.get('/attachments/:messageId', getAttachmentRedirect);
router.get('/conversations/:id/messages', listMessages);
router.post('/conversations/:id/messages', uploadDmImage, sendMessage);
router.post('/conversations/:id/read', markConversationRead);
router.get('/conversations/:id', getConversationHeader);
router.delete('/conversations/:id', deleteConversation);
router.patch('/messages/:messageId', editMessage);
router.delete('/messages/:messageId', deleteMessage);

module.exports = router;
