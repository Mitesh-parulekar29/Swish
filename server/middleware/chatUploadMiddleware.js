
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const CHAT_UPLOAD_DIR = path.join(
  __dirname,
  "..",
  "uploads",
  "messages"
);

fs.mkdirSync(CHAT_UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, CHAT_UPLOAD_DIR);
  },

  filename: (req, file, cb) => {
    const extension = ALLOWED_MIME_TYPES[file.mimetype];

    const filename = `${Date.now()}-${crypto
      .randomBytes(8)
      .toString("hex")}${extension}`;

    cb(null, filename);
  },
});

const upload = multer({
  storage,

  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 1,
  },

  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TYPES[file.mimetype]) {
      return cb(
        new Error("Only JPEG, PNG, WebP, MP4, MOV and WebM files are allowed")
      );
    }

    cb(null, true);
  },
});

const uploadChatAttachment = (req, res, next) => {
  upload.single("attachment")(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({
            success: false,
            message: "File size cannot exceed 50 MB",
          });
        }

        return res.status(400).json({
          success: false,
          message: "Invalid attachment upload",
        });
      }

      return res.status(400).json({
        success: false,
        message: err.message || "Attachment upload failed",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select an attachment",
      });
    }

    const isImage = req.file.mimetype.startsWith("image/");
    const imageLimit = 10 * 1024 * 1024;

    if (isImage && req.file.size > imageLimit) {
      fs.unlink(req.file.path, () => {});

      return res.status(400).json({
        success: false,
        message: "Images cannot exceed 10 MB",
      });
    }

    next();
  });
};

module.exports = { uploadChatAttachment };
