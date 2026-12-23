const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const { uploadImageBuffer, deleteImageByPublicId, isCloudinaryConfigured } = require('../services/cloudinaryService');
const { createNotificationSafe } = require('../utils/notificationService');
const { hasId, sameId } = require('../utils/relationshipService');

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 50;

const pairKeyFor = (a, b) => [String(a), String(b)].sort().join(':');
const mapGet = (map, key) => (map && typeof map.get === 'function' ? map.get(String(key)) : undefined);
// Tells both participants' open tabs that a conversation changed. The payload is only ids:
// clients re-fetch through the normal authorised REST endpoints, so no message content leaks via sockets.
const emitMessageEvent = (req, event, conversation, messageId) => {
  const io = req.app.get('io');
  if (!io) return;
  const payload = { conversationId: String(conversation._id), messageId: String(messageId) };
  for (const participant of conversation.participants || []) {
    io.to(`user:${String(participant)}`).emit(event, payload);
  }
};

const previewFor = (message) => (message.text ? message.text.slice(0, 140) : '📷 Photo');

function serializeAttachment(att) {
  if (!att || !att.url) return null;
  return {
    url: att.url,
    width: att.width || 0,
    height: att.height || 0,
    bytes: att.bytes || 0,
    mimeType: att.mimeType || '',
  };
}

function serializeMessage(msg, viewerId) {
  return {
    id: msg._id,
    conversationId: msg.conversation,
    text: msg.text || '',
    attachment: serializeAttachment(msg.attachment),
    isMine: sameId(msg.sender, viewerId),
    readAt: msg.readAt || null,
    editedAt: msg.editedAt || null,
    createdAt: msg.createdAt,
  };
}

/** Loads a conversation only if the viewer is one of its two participants. */
async function loadParticipantConversation(conversationId, viewerId) {
  if (!mongoose.isValidObjectId(conversationId)) return null;
  const conversation = await Conversation.findById(conversationId);
  if (!conversation) return null;
  if (!hasId(conversation.participants, viewerId)) return null;
  return conversation;
}

/** The other participant of a conversation. */
const otherParticipant = (conversation, viewerId) =>
  conversation.participants.find((p) => !sameId(p, viewerId));

/**
 * A message is hidden from a viewer when they chose "Delete for me" on it, or when it was
 * sent before they deleted the conversation.
 */
function isHiddenFrom(message, conversation, viewerId) {
  if (hasId(message.deletedFor, viewerId)) return true;
  const clearedAt = mapGet(conversation.clearedAt, viewerId);
  return Boolean(clearedAt) && new Date(message.createdAt) <= new Date(clearedAt);
}

/**
 * Messaging eligibility: the recipient must be verified and active, and the pair must not
 * be blocked in either direction. Participant checks are enforced separately per request.
 */
async function assertCanMessage(sender, recipient) {
  if (!recipient || recipient.isSuspended || recipient.isDeactivated || !recipient.isVerified) {
    return { status: 404, message: 'User not found' };
  }
  if (hasId(sender.blockedUsers, recipient._id) || hasId(recipient.blockedUsers, sender._id)) {
    return { status: 403, message: 'You cannot message this user' };
  }
  return null;
}

/**
 * Removes messages that no participant can see any more, plus their Cloudinary images:
 *  - messages both participants chose "Delete for me" on, and
 *  - once both participants have deleted the conversation, every message sent before the
 *    earlier of the two deletion times.
 * When both have deleted and nothing remains, the conversation document itself is removed.
 */
async function purgeFullyHiddenMessages(conversationId) {
  const conversation = await Conversation.findById(conversationId).select('participants clearedAt');
  if (!conversation) return;

  const participants = conversation.participants;
  const clearedTimes = participants.map((p) => mapGet(conversation.clearedAt, p));
  const allCleared = clearedTimes.every(Boolean);

  const doomedClauses = [{ deletedFor: { $all: participants } }];
  if (allCleared) {
    const earliest = new Date(Math.min(...clearedTimes.map((d) => new Date(d).getTime())));
    doomedClauses.push({ createdAt: { $lte: earliest } });
  }

  const doomed = await Message.find({ conversation: conversationId, $or: doomedClauses }).select('attachment.publicId');
  if (doomed.length) {
    await Promise.all(
      doomed
        .filter((m) => m.attachment?.publicId)
        .map((m) => deleteImageByPublicId(m.attachment.publicId))
    );
    await Message.deleteMany({ _id: { $in: doomed.map((m) => m._id) } });
  }

  if (allCleared && (await Message.countDocuments({ conversation: conversationId })) === 0) {
    await Conversation.deleteOne({ _id: conversationId });
  }
}

async function refreshConversationPreview(conversationId) {
  const latest = await Message.findOne({ conversation: conversationId }).sort({ createdAt: -1, _id: -1 });
  if (!latest) {
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { lastMessageAt: null, lastMessagePreview: '', lastMessageSender: null } }
    );
    return;
  }
  await Conversation.updateOne(
    { _id: conversationId },
    {
      $set: {
        lastMessageAt: latest.createdAt,
        lastMessagePreview: previewFor(latest),
        lastMessageSender: latest.sender,
      },
    }
  );
}

// GET /api/messages/conversations
const listConversations = async (req, res) => {
  try {
    const conversations = await Conversation.find({ participants: req.user._id })
      .sort({ lastMessageAt: -1, _id: -1 })
      .limit(100)
      .populate('participants', 'name username profileImage isSuspended isDeactivated isVerified blockedUsers');

    const myId = String(req.user._id);
    const me = await User.findById(req.user._id).select('blockedUsers');
    const usersBlockingMe = await User.find({ blockedUsers: req.user._id }).distinct('_id');
    const hiddenIds = new Set([...(me.blockedUsers || []), ...usersBlockingMe].map(String));

    const items = [];
    for (const c of conversations) {
      const other = c.participants.find((p) => String(p._id) !== myId);
      if (!other || other.isSuspended || other.isDeactivated || !other.isVerified || hiddenIds.has(String(other._id))) continue;

      // The preview comes from the newest message this viewer can still see, so content
      // they deleted never shows up in their inbox.
      const clearedAt = mapGet(c.clearedAt, req.user._id);
      const visibleFilter = { conversation: c._id, deletedFor: { $ne: req.user._id } };
      if (clearedAt) visibleFilter.createdAt = { $gt: clearedAt };
      const latest = await Message.findOne(visibleFilter).sort({ createdAt: -1, _id: -1 }).select('text attachment sender createdAt');

      // A deleted conversation stays out of the inbox until something new arrives in it.
      if (!latest && clearedAt) continue;

      items.push({
        id: c._id,
        otherUser: {
          id: other._id,
          name: other.name,
          username: other.username,
          profileImage: other.profileImage || '',
        },
        lastMessageAt: latest ? latest.createdAt : null,
        lastMessagePreview: latest ? previewFor(latest) : '',
        lastMessageFromMe: latest ? sameId(latest.sender, req.user._id) : false,
        unreadCount: Number(mapGet(c.unread, req.user._id) || 0),
      });
    }

    return res.json({ success: true, data: { conversations: items } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load conversations' });
  }
};

// GET /api/messages/unread-count
const getUnreadMessageCount = async (req, res) => {
  try {
    const conversations = await Conversation.find({ participants: req.user._id }).select('unread');
    const unreadCount = conversations.reduce((sum, c) => sum + Number(mapGet(c.unread, req.user._id) || 0), 0);
    return res.json({ success: true, data: { unreadCount } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load unread count' });
  }
};

/**
 * Returns the conversation for a pair, creating it if needed. Two requests can race to create
 * the same pair (e.g. a double click); the loser gets a duplicate-key error from the unique
 * pairKey index. The conversation exists by then, so one retry finds it.
 */
async function findOrInsertConversation(pairKey, members) {
  const update = {
    $setOnInsert: {
      participants: [...members].sort((a, b) => String(a).localeCompare(String(b))),
      pairKey,
      lastMessageAt: null,
      lastMessagePreview: '',
    },
  };
  const options = { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true };
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await Conversation.findOneAndUpdate({ pairKey }, update, options);
    } catch (error) {
      if (error?.code !== 11000 || attempt >= 2) throw error;
    }
  }
}

// POST /api/messages/conversations  { recipientId }  (idempotent: returns the existing pair)
const getOrCreateConversation = async (req, res) => {
  try {
    const recipientId = req.body?.recipientId;
    if (!mongoose.isValidObjectId(recipientId)) {
      return res.status(400).json({ success: false, message: 'A valid recipient is required' });
    }
    if (sameId(recipientId, req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot message yourself' });
    }

    const [me, recipient] = await Promise.all([
      User.findById(req.user._id).select('+blockedUsers'),
      User.findById(recipientId).select('+blockedUsers'),
    ]);
    const denied = await assertCanMessage(me, recipient);
    if (denied) return res.status(denied.status).json({ success: false, message: denied.message });

    const pairKey = pairKeyFor(me._id, recipient._id);
    const conversation = await findOrInsertConversation(pairKey, [me._id, recipient._id]);

    return res.status(200).json({
      success: true,
      data: { conversationId: conversation._id },
    });
  } catch (error) {
    if (error && error.code === 11000) {
      // A conflict on the pairKey index means the pair genuinely exists (the retry above already
      // ran). Any other unique index is a stale database index, not a duplicate pair.
      const onPairKey = Object.prototype.hasOwnProperty.call(error.keyPattern || {}, 'pairKey');
      if (onPairKey) {
        return res.status(409).json({ success: false, message: 'Conversation already exists, please retry' });
      }
      console.error(
        'OPEN CONVERSATION: unique index conflict on',
        JSON.stringify(error.keyPattern),
        '- drop the stale index from the conversations collection'
      );
      return res.status(500).json({ success: false, message: 'Failed to open conversation (database index conflict)' });
    }
    return res.status(500).json({ success: false, message: 'Failed to open conversation' });
  }
};

// GET /api/messages/conversations/:id — header details for the other participant.
const getConversationHeader = async (req, res) => {
  try {
    const conversation = await loadParticipantConversation(req.params.id, req.user._id);
    if (!conversation) return res.status(404).json({ success: false, message: 'Conversation not found' });

    const otherId = otherParticipant(conversation, req.user._id);
    const [me, otherUser] = await Promise.all([
      User.findById(req.user._id).select('+blockedUsers'),
      User.findById(otherId).select('+blockedUsers isSuspended isDeactivated isVerified name username profileImage'),
    ]);
    const denied = await assertCanMessage(me, otherUser);
    if (denied) return res.status(404).json({ success: false, message: 'Conversation not found' });

    return res.json({
      success: true,
      data: {
        conversationId: conversation._id,
        otherUser: {
          id: otherUser._id,
          name: otherUser.name,
          username: otherUser.username,
          profileImage: otherUser.profileImage || '',
        },
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load conversation' });
  }
};

// GET /api/messages/conversations/:id/messages?before=<messageId>&limit=
const listMessages = async (req, res) => {
  try {
    const conversation = await loadParticipantConversation(req.params.id, req.user._id);
    if (!conversation) return res.status(404).json({ success: false, message: 'Conversation not found' });

    const other = otherParticipant(conversation, req.user._id);
    // Listing plain fields makes this an inclusion projection, so the display fields must be listed too.
    const otherUser = await User.findById(other).select('+blockedUsers isSuspended isDeactivated isVerified name username profileImage');
    const me = await User.findById(req.user._id).select('+blockedUsers');
    const denied = await assertCanMessage(me, otherUser);
    if (denied) return res.status(denied.status).json({ success: false, message: 'Conversation not found' });

    const limitRaw = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;

    const filter = { conversation: conversation._id, deletedFor: { $ne: req.user._id } };
    const clearedAt = mapGet(conversation.clearedAt, req.user._id);
    if (clearedAt) filter.createdAt = { $gt: clearedAt };
    if (req.query.before && mongoose.isValidObjectId(req.query.before)) {
      const cursor = await Message.findById(req.query.before).select('createdAt');
      if (cursor) {
        filter.$or = [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ];
      }
    }

    const messages = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1);
    const hasMore = messages.length > limit;
    const page = messages.slice(0, limit).reverse();

    // Opening the thread marks the other side's messages as read.
    const unreadIds = page.filter((m) => sameId(m.recipient, req.user._id) && !m.readAt).map((m) => m._id);
    if (unreadIds.length) {
      await Message.updateMany({ _id: { $in: unreadIds } }, { $set: { readAt: new Date() } });
    }

    return res.json({
      success: true,
      data: {
        messages: page.map((m) => serializeMessage(m, req.user._id)),
        hasMore,
        otherUser: {
          id: otherUser._id,
          name: otherUser.name,
          username: otherUser.username,
          profileImage: otherUser.profileImage || '',
        },
        otherLastReadAt: await lastReadAtFor(conversation._id, other),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load messages' });
  }
};

async function lastReadAtFor(conversationId, otherUserId) {
  const latest = await Message.findOne({
    conversation: conversationId,
    sender: otherUserId,
    readAt: { $ne: null },
  })
    .sort({ readAt: -1 })
    .select('readAt');
  return latest ? latest.readAt : null;
}

// POST /api/messages/conversations/:id/messages  (multipart "image" optional, JSON or form "text")
const sendMessage = async (req, res) => {
  const hasFile = Boolean(req.file);
  try {
    const conversation = await loadParticipantConversation(req.params.id, req.user._id);
    if (!conversation) return res.status(404).json({ success: false, message: 'Conversation not found' });

    const rawText = req.body?.text ?? '';
    if (typeof rawText !== 'string') {
      return res.status(400).json({ success: false, message: 'Message text must be a string' });
    }
    const text = rawText.trim();
    if (text.length > Message.MAX_MESSAGE_TEXT || CONTROL_CHARS.test(text)) {
      return res.status(400).json({
        success: false,
        message: `Message must be ${Message.MAX_MESSAGE_TEXT} valid characters or fewer`,
      });
    }
    if (!text && !hasFile) {
      return res.status(400).json({ success: false, message: 'Write a message or attach an image' });
    }

    const recipientId = otherParticipant(conversation, req.user._id);
    const [me, recipient] = await Promise.all([
      User.findById(req.user._id).select('+blockedUsers'),
      User.findById(recipientId).select('+blockedUsers isSuspended isDeactivated isVerified'),
    ]);
    const denied = await assertCanMessage(me, recipient);
    if (denied) return res.status(denied.status).json({ success: false, message: 'You cannot message this user' });

    let attachment = null;
    if (hasFile) {
      if (!isCloudinaryConfigured()) {
        return res.status(503).json({ success: false, message: 'Image uploads are temporarily unavailable' });
      }
      const uploaded = await uploadImageBuffer(req.file.buffer, {
        category: 'dm',
        ownerId: String(conversation._id),
        mimetype: req.file.mimetype,
      });
      attachment = {
        url: uploaded.url,
        publicId: uploaded.publicId,
        width: uploaded.width,
        height: uploaded.height,
        bytes: uploaded.bytes,
        format: uploaded.format,
        mimeType: uploaded.mimeType,
      };
    }

    let message;
    try {
      message = await Message.create({
        conversation: conversation._id,
        sender: req.user._id,
        recipient: recipient._id,
        text,
        attachment: attachment || undefined,
      });
    } catch (createError) {
      if (attachment) await deleteImageByPublicId(attachment.publicId);
      throw createError;
    }

    const preview = text ? text.slice(0, 140) : '📷 Photo';
    // Deleted conversations are NOT re-opened for the recipient by clearing clearedAt: that
    // would expose their old messages again. The inbox filters by visible content instead.
    await Conversation.updateOne(
      { _id: conversation._id },
      {
        $set: {
          lastMessageAt: message.createdAt,
          lastMessagePreview: preview,
          lastMessageSender: req.user._id,
        },
        $inc: { [`unread.${String(recipient._id)}`]: 1 },
      }
    );

    await createNotificationSafe({
      recipientId: recipient._id,
      actorId: req.user._id,
      type: 'message',
      commentExcerpt: preview,
    });

    emitMessageEvent(req, 'message:new', conversation, message._id);

    return res.status(201).json({
      success: true,
      data: { message: serializeMessage(message, req.user._id) },
    });
  } catch (error) {
    console.error('SEND MESSAGE ERROR:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to send message' });
  }
};

// POST /api/messages/conversations/:id/read — marks everything from the other side as read.
const markConversationRead = async (req, res) => {
  try {
    const conversation = await loadParticipantConversation(req.params.id, req.user._id);
    if (!conversation) return res.status(404).json({ success: false, message: 'Conversation not found' });

    await Message.updateMany(
      { conversation: conversation._id, recipient: req.user._id, readAt: null },
      { $set: { readAt: new Date() } }
    );
    await Conversation.updateOne(
      { _id: conversation._id },
      { $unset: { [`unread.${String(req.user._id)}`]: '' } }
    );
    return res.json({ success: true, data: { unreadCount: 0 } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to mark messages as read' });
  }
};

// GET /api/messages/attachments/:messageId — participant-only, and not for hidden messages.
const getAttachmentRedirect = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.messageId)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID' });
    }
    const message = await Message.findById(req.params.messageId).select('conversation attachment deletedFor createdAt');
    if (!message || !message.attachment?.url) {
      return res.status(404).json({ success: false, message: 'Attachment not found' });
    }
    const conversation = await loadParticipantConversation(message.conversation, req.user._id);
    if (!conversation || isHiddenFrom(message, conversation, req.user._id)) {
      return res.status(404).json({ success: false, message: 'Attachment not found' });
    }
    return res.redirect(302, message.attachment.url);
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load attachment' });
  }
};

// DELETE /api/messages/conversations/:id
// Per-user permanent delete: the viewer's history is erased and their inbox entry removed.
// The other participant keeps their copy. Nothing is restored for this viewer unless someone
// sends them a new message, and then only that new message is visible.
const deleteConversation = async (req, res) => {
  try {
    const conversation = await loadParticipantConversation(req.params.id, req.user._id);
    if (!conversation) return res.status(404).json({ success: false, message: 'Conversation not found' });

    await Conversation.updateOne(
      { _id: conversation._id },
      { $set: { [`clearedAt.${String(req.user._id)}`]: new Date() }, $unset: { [`unread.${String(req.user._id)}`]: '' } }
    );
    await purgeFullyHiddenMessages(conversation._id);

    return res.json({ success: true, message: 'Conversation deleted' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete conversation' });
  }
};

// PATCH /api/messages/messages/:messageId  { text } — sender only, text messages and captions.
const editMessage = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.messageId)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID' });
    }
    const message = await Message.findById(req.params.messageId);
    const conversation = message && (await loadParticipantConversation(message.conversation, req.user._id));
    if (!message || !conversation || isHiddenFrom(message, conversation, req.user._id)) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    if (!sameId(message.sender, req.user._id)) {
      return res.status(403).json({ success: false, message: 'You can only change your own messages' });
    }

    const rawText = req.body?.text;
    if (typeof rawText !== 'string') {
      return res.status(400).json({ success: false, message: 'Message text must be a string' });
    }
    const text = rawText.trim();
    if (!text && !message.attachment?.url) {
      return res.status(400).json({ success: false, message: 'Message cannot be empty' });
    }
    if (text.length > Message.MAX_MESSAGE_TEXT || CONTROL_CHARS.test(text)) {
      return res.status(400).json({
        success: false,
        message: `Message must be ${Message.MAX_MESSAGE_TEXT} valid characters or fewer`,
      });
    }

    message.text = text;
    message.editedAt = new Date();
    await message.save();
    await refreshConversationPreview(conversation._id);

    emitMessageEvent(req, 'message:updated', conversation, message._id);

    return res.json({ success: true, data: { message: serializeMessage(message, req.user._id) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to edit message' });
  }
};

// DELETE /api/messages/messages/:messageId?scope=me|everyone
//  - me (default for recipients): hides the message for the viewer only.
//  - everyone (default for senders): sender only; permanently removes it for both sides.
const deleteMessage = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.messageId)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID' });
    }
    const requested = req.query.scope;
    if (requested !== undefined && requested !== 'me' && requested !== 'everyone') {
      return res.status(400).json({ success: false, message: 'scope must be "me" or "everyone"' });
    }

    const message = await Message.findById(req.params.messageId);
    const conversation = message && (await loadParticipantConversation(message.conversation, req.user._id));
    if (!message || !conversation || isHiddenFrom(message, conversation, req.user._id)) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    const isSender = sameId(message.sender, req.user._id);
    const scope = requested || (isSender ? 'everyone' : 'me');

    if (scope === 'everyone') {
      if (!isSender) {
        return res.status(403).json({ success: false, message: 'Only the sender can delete a message for everyone' });
      }
      const recipientId = String(message.recipient);
      const wasUnread = !message.readAt;
      const publicId = message.attachment?.publicId;
      const messageId = message._id;

      await message.deleteOne();
      if (wasUnread) {
        await Conversation.updateOne(
          { _id: conversation._id, [`unread.${recipientId}`]: { $gt: 0 } },
          { $inc: { [`unread.${recipientId}`]: -1 } }
        );
      }
      if (publicId) await deleteImageByPublicId(publicId);
      await refreshConversationPreview(conversation._id);
      await purgeFullyHiddenMessages(conversation._id);

      emitMessageEvent(req, 'message:deleted', conversation, messageId);

      return res.json({ success: true, message: 'Message deleted', data: { messageId, scope } });
    }

    // Delete for me: the viewer stops seeing it; the other participant is unaffected.
    const isUnreadForMe = sameId(message.recipient, req.user._id) && !message.readAt;
    await Message.updateOne({ _id: message._id }, { $addToSet: { deletedFor: req.user._id } });
    if (isUnreadForMe) {
      await Conversation.updateOne(
        { _id: conversation._id, [`unread.${String(req.user._id)}`]: { $gt: 0 } },
        { $inc: { [`unread.${String(req.user._id)}`]: -1 } }
      );
    }
    await purgeFullyHiddenMessages(conversation._id);

    return res.json({ success: true, message: 'Message removed for you', data: { messageId: message._id, scope } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to delete message' });
  }
};

module.exports = {
  editMessage,
  deleteMessage,
  listConversations,
  getUnreadMessageCount,
  getOrCreateConversation,
  getConversationHeader,
  listMessages,
  sendMessage,
  markConversationRead,
  getAttachmentRedirect,
  deleteConversation,
};
