const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },

    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    type: {
      type: String,
      enum: ['text', 'image', 'video'],
      default: 'text',
      required: true,
    },

    content: {
      type: String,
      default: '',
      trim: true,
      maxlength: 5000,
    },

    attachment: {
      url: { type: String, default: '' },
      publicId: { type: String, default: '' },
      mimeType: { type: String, default: '' },
      size: { type: Number, default: 0, min: 0 },
    },

    editedAt: {
      type: Date,
      default: null,
    },

    readAt: {
      type: Date,
      default: null,
    },

    // Users who have deleted this message from their own chat.
    deletedFor: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],

    // True when the sender deletes the message for everyone.
    deletedForEveryone: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

messageSchema.pre('validate', function () {
  if (
    this.sender &&
    this.receiver &&
    this.sender.toString() === this.receiver.toString()
  ) {
    this.invalidate(
      'receiver',
      'Sender and receiver must be different.'
    );
  }

  if (this.type === 'text' && !this.content?.trim()) {
    this.invalidate('content', 'Text message cannot be empty.');
  }

  if (
    (this.type === 'image' || this.type === 'video') &&
    !this.attachment?.url
  ) {
    this.invalidate('attachment.url', 'Media attachment is required.');
  }

  if (
    this.type === 'image' &&
    this.attachment?.mimeType &&
    !this.attachment.mimeType.startsWith('image/')
  ) {
    this.invalidate(
      'attachment.mimeType',
      'Only image attachments are allowed.'
    );
  }

  if (
    this.type === 'video' &&
    this.attachment?.mimeType &&
    !this.attachment.mimeType.startsWith('video/')
  ) {
    this.invalidate(
      'attachment.mimeType',
      'Only video attachments are allowed.'
    );
  }
});

messageSchema.index({ conversation: 1, createdAt: 1 });
messageSchema.index({ receiver: 1, readAt: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);