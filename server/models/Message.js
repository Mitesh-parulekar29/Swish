const mongoose = require('mongoose');

const MAX_MESSAGE_TEXT = 2000;

const messageSchema = new mongoose.Schema(
  {
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, default: '', trim: true, maxlength: MAX_MESSAGE_TEXT },
    // Image attachment (Cloudinary). Empty when the message is text-only.
    attachment: {
      url: { type: String, default: '', maxlength: 2048 },
      publicId: { type: String, default: '', maxlength: 255 },
      width: { type: Number, default: 0 },
      height: { type: Number, default: 0 },
      bytes: { type: Number, default: 0 },
      format: { type: String, default: '' },
      mimeType: { type: String, default: '' },
    },
    readAt: { type: Date, default: null },
    // Set when the sender edits the text; drives the "Edited" label in the thread.
    editedAt: { type: Date, default: null },
    // Participants who chose "Delete for me". The message stays for the other side until both hide it.
    deletedFor: { type: [mongoose.Schema.Types.ObjectId], ref: 'User', default: [] },
  },
  { timestamps: true }
);

messageSchema.index({ conversation: 1, createdAt: -1, _id: -1 });
messageSchema.index({ recipient: 1, readAt: 1 });
messageSchema.index({ conversation: 1, deletedFor: 1 });

const Message = mongoose.model('Message', messageSchema);
Message.MAX_MESSAGE_TEXT = MAX_MESSAGE_TEXT;

module.exports = Message;
