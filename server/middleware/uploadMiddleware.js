const fs = require('fs');
const multer = require('multer');
const { MAX_IMAGE_BYTES, hasValidImageSignature } = require('../services/mediaRules');

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const EXT_TO_ALLOWED_MIMES = {
  '.jpg': new Set(['image/jpeg', 'image/jpg']),
  '.jpeg': new Set(['image/jpeg', 'image/jpg']),
  '.png': new Set(['image/png']),
  '.webp': new Set(['image/webp']),
};
const path = require('path');

// Legacy local-disk storage: kept only so previously stored files are still served and cleaned up.
const POSTS_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'posts');
const AVATARS_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'avatars');
const DM_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'dm');

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Best-effort cleanup
  }
}

function removeLocalFileIfSafe(publicUrl, expectedPrefix, baseDir) {
  if (typeof publicUrl !== 'string' || !publicUrl.startsWith(expectedPrefix)) return;
  const filename = path.basename(publicUrl.slice(expectedPrefix.length));
  if (!filename || filename === '.' || filename === '..') return;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) return;
  safeUnlink(resolvedTarget);
}

/**
 * Images are kept in memory and streamed to Cloudinary by the upload service.
 * Nothing is written to the local disk.
 */
function createImageUploadMiddleware({ fieldName, maxSizeBytes = MAX_IMAGE_BYTES, maxSizeLabel = '5 MB' }) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxSizeBytes, files: 1 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const ok =
        ALLOWED_MIME_TYPES.has(file.mimetype) &&
        ALLOWED_EXTENSIONS.has(ext) &&
        EXT_TO_ALLOWED_MIMES[ext]?.has(file.mimetype);
      if (ok) return cb(null, true);
      return cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
    },
  });

  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ success: false, message: `Image must be ${maxSizeLabel} or smaller` });
        }
        return res.status(400).json({
          success: false,
          message: err instanceof multer.MulterError ? 'Invalid image upload' : err.message || 'Invalid image upload',
        });
      }
      if (req.file && !hasValidImageSignature(req.file.buffer, req.file.mimetype)) {
        return res.status(400).json({
          success: false,
          message: 'Uploaded file content does not match a valid JPEG, PNG, or WebP image',
        });
      }
      return next();
    });
  };
}

const uploadPostImage = createImageUploadMiddleware({ fieldName: 'image' });
const uploadAvatarImage = createImageUploadMiddleware({ fieldName: 'avatar' });
const uploadDmImage = createImageUploadMiddleware({ fieldName: 'image', maxSizeBytes: MAX_IMAGE_BYTES });

module.exports = {
  uploadPostImage,
  uploadAvatarImage,
  uploadDmImage,
  createImageUploadMiddleware,
  safeUnlink,
  removeLocalFileIfSafe,
  POSTS_UPLOAD_DIR,
  AVATARS_UPLOAD_DIR,
  DM_UPLOAD_DIR,
};
