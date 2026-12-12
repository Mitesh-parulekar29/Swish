
const mongoose = require('mongoose');

const participantReadStateSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    lastReadAt: {
      type: Date,
      default: () => new Date(0),
    },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    participants: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
          required: true,
        },
      ],
      required: true,
      validate: {
        validator: function (participants) {
          return (
            participants.length === 2 &&
            new Set(participants.map(String)).size === 2
          );
        },
        message: 'A conversation must have exactly two different users.',
      },
    },

    // Sorted participant IDs provide a stable identifier
    // regardless of who starts the conversation.
    participantKey: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
    },

    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },

    lastMessageAt: {
      type: Date,
      default: null,
    },

    // Each participant has an independent read position.
    participantReadStates: {
      type: [participantReadStateSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// Generate a consistent key for both users.
conversationSchema.pre('validate', function () {
  if (this.participants?.length === 2) {
    this.participantKey = this.participants
      .map((id) => id.toString())
      .sort()
      .join(':');
  }

  if (this.isNew && this.participants?.length === 2) {
    this.participantReadStates = this.participants.map((user) => ({
      user,
      lastReadAt: new Date(0),
    }));
  }
});

conversationSchema.index({ participants: 1 });
conversationSchema.index({ lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
