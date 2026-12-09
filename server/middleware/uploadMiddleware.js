const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const POSTS_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'posts');
const AVATARS_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'avatars');

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const EXT_TO_ALLOWED_MIMES = {
  '.jpg': new Set(['image/jpeg', 'image/jpg']),
  '.jpeg': new Set(['image/jpeg', 'image/jpg']),
  '.png': new Set(['image/png']),
  '.webp': new Set(['image/webp']),
};

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

function hasValidImageSignature(filePath, mimetype) {
  let fd;
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size === 0) {
      return false;
    }

    const header = Buffer.alloc(12);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, header, 0, 12, 0);
    if (bytesRead < 3) {
      return false;
    }

    if (mimetype === 'image/jpeg' || mimetype === 'image/jpg') {
      return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    }

    if (mimetype === 'image/png') {
      return (
        bytesRead >= 8 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47 &&
        header[4] === 0x0d &&
        header[5] === 0x0a &&
        header[6] === 0x1a &&
        header[7] === 0x0a
      );
    }

    if (mimetype === 'image/webp') {
      return (
        bytesRead >= 12 &&
        header.toString('ascii', 0, 4) === 'RIFF' &&
        header.toString('ascii', 8, 12) === 'WEBP'
      );
    }

    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors
      }
    }
  }
}

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Best-effort cleanup
  }
}

function removeLocalFileIfSafe(publicUrl, expectedPrefix, baseDir) {
  if (typeof publicUrl !== 'string' || !publicUrl.startsWith(expectedPrefix)) {
    return;
  }
  const filename = path.basename(publicUrl.slice(expectedPrefix.length));
  if (!filename || filename === '.' || filename === '..') {
    return;
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    return;
  }
  safeUnlink(resolvedTarget);
}

function createImageUploadMiddleware({ uploadDir, fieldName, maxSizeBytes, maxSizeLabel }) {
  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      const extension = MIME_TO_EXT[file.mimetype] || '.jpg';
      const uniqueName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${extension}`;
      cb(null, uniqueName);
    },
  });

  const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeAllowed = ALLOWED_MIME_TYPES.has(file.mimetype);
    const extAllowed = ALLOWED_EXTENSIONS.has(ext) && EXT_TO_ALLOWED_MIMES[ext]?.has(file.mimetype);

    if (mimeAllowed && extAllowed) {
      cb(null, true);
      return;
    }

    cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
  };

  const upload = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxSizeBytes,
    },
  });

  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
              success: false,
              message: `Image must be ${maxSizeLabel} or smaller`,
            });
          }

          return res.status(400).json({
            success: false,
            message: 'Invalid image upload',
          });
        }

        return res.status(400).json({
          success: false,
          message: err.message || 'Invalid image upload',
        });
      }

      if (req.file && !hasValidImageSignature(req.file.path, req.file.mimetype)) {
        safeUnlink(req.file.path);
        return res.status(400).json({
          success: false,
          message: 'Uploaded file content does not match a valid JPEG, PNG, or WebP image',
        });
      }

      return next();
    });
  };
}

// multipart/form-data field name: image
const uploadPostImage = createImageUploadMiddleware({
  uploadDir: POSTS_UPLOAD_DIR,
  fieldName: 'image',
  maxSizeBytes: 5 * 1024 * 1024,
  maxSizeLabel: '5 MB',
});

// multipart/form-data field name: avatar
const uploadAvatarImage = createImageUploadMiddleware({
  uploadDir: AVATARS_UPLOAD_DIR,
  fieldName: 'avatar',
  maxSizeBytes: 5 * 1024 * 1024,
  maxSizeLabel: '5 MB',
});

module.exports = {
  uploadPostImage,
  uploadAvatarImage,
  POSTS_UPLOAD_DIR,
  AVATARS_UPLOAD_DIR,
  safeUnlink,
  removeLocalFileIfSafe,
};
