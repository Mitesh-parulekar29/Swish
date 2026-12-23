const mongoose = require('mongoose');

const MAX_CAPTION_LENGTH = 2200;
const MAX_IMAGE_URL_LENGTH = 2048;

const postSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    image: {
      type: String,
      default: '',
      trim: true,
      maxlength: MAX_IMAGE_URL_LENGTH,
    },
    imagePublicId: { type: String, default: '', maxlength: 255 },
    imageMeta: {
      width: { type: Number, default: 0 },
      height: { type: Number, default: 0 },
      bytes: { type: Number, default: 0 },
      format: { type: String, default: '' },
      mimeType: { type: String, default: '' },
    },
    caption: {
      type: String,
      default: '',
      trim: true,
      maxlength: MAX_CAPTION_LENGTH,
    },
    likes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    comments: [
      {
        type: new mongoose.Schema(
          {
            user: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'User',
              required: true,
            },
            text: {
              type: String,
              required: true,
              trim: true,
              maxlength: 1000,
            },
          },
          { timestamps: true }
        ),
      },
    ],
  },
  { timestamps: true }
);

postSchema.index({ user: 1, createdAt: -1, _id: -1 });
postSchema.index({ createdAt: -1, _id: -1 });

module.exports = mongoose.model('Post', postSchema);
module.exports.MAX_CAPTION_LENGTH = MAX_CAPTION_LENGTH;
module.exports.MAX_IMAGE_URL_LENGTH = MAX_IMAGE_URL_LENGTH;
