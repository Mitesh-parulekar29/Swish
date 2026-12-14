const cloudinary = require('cloudinary').v2;

// Backend-only credentials. Never expose these to the client.
let configured = false;

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

function ensureConfigured() {
  if (!isCloudinaryConfigured()) {
    const error = new Error('Image storage is not configured');
    error.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw error;
  }
  if (!configured) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
  return cloudinary;
}

const ROOT_FOLDER = () => (process.env.CLOUDINARY_FOLDER || 'swish').replace(/^\/+|\/+$/g, '');

/**
 * Uploads an image buffer to Cloudinary inside a scoped sub-folder.
 * Returns the metadata we persist in MongoDB.
 * @param {Buffer} buffer
 * @param {{ category: 'avatars'|'posts'|'dm', ownerId: string, mimetype: string }} opts
 */
function uploadImageBuffer(buffer, { category, ownerId, mimetype }) {
  const cld = ensureConfigured();
  const folder = `${ROOT_FOLDER()}/${category}/${ownerId}`;
  return new Promise((resolve, reject) => {
    const stream = cld.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        overwrite: false,
        unique_filename: true,
        use_filename: false,
      },
      (error, result) => {
        if (error || !result) {
          return reject(error || new Error('Cloudinary upload failed'));
        }
        return resolve({
          url: result.secure_url,
          publicId: result.public_id,
          width: result.width || 0,
          height: result.height || 0,
          bytes: result.bytes || buffer.length,
          format: result.format || '',
          mimeType: mimetype || '',
        });
      }
    );
    stream.end(buffer);
  });
}

/** Deletes an asset by public ID. Failures are logged, never thrown, so cleanup can't break requests. */
async function deleteImageByPublicId(publicId) {
  if (!publicId || typeof publicId !== 'string') return false;
  if (!isCloudinaryConfigured()) return false;
  try {
    const cld = ensureConfigured();
    const result = await cld.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
    return result?.result === 'ok' || result?.result === 'not found';
  } catch (error) {
    console.error('CLOUDINARY DELETE ERROR:', error.message);
    return false;
  }
}

module.exports = {
  isCloudinaryConfigured,
  uploadImageBuffer,
  deleteImageByPublicId,
};
