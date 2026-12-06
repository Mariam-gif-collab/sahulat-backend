const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { v2: cloudinary } = require('cloudinary');

const UPLOADS_DIR = path.resolve(__dirname, '../uploads');

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

function ensureLocalUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

/**
 * Uploads a Multer file (memoryStorage) to Cloudinary if configured,
 * or falls back safely to local disk storage (or mock URL in read-only serverless).
 *
 * @param {Express.Multer.File} file
 * @returns {Promise<{ url: string, publicId: string, storage: string }>}
 */
async function uploadDocument(file) {
  if (!file || !file.buffer) {
    throw new Error('Invalid upload file payload.');
  }

  const ext = MIME_TO_EXT[file.mimetype] || '.bin';
  const safeName = `${Date.now()}-${crypto.randomUUID()}${ext}`;

  if (isCloudinaryConfigured()) {
    const resourceType = file.mimetype === 'application/pdf' ? 'raw' : 'image';
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'sahulat/provider-documents',
          public_id: path.parse(safeName).name,
          resource_type: resourceType,
        },
        (error, result) => {
          if (error) {
            return reject(error);
          }
          return resolve({
            url: result.secure_url,
            publicId: result.public_id,
            storage: 'cloudinary',
          });
        }
      );
      stream.end(file.buffer);
    });
  }

  // Graceful fallback for localhost vs read-only serverless (Vercel)
  if (process.env.VERCEL) {
    return {
      url: `https://mock-storage.sahulat.local/uploads/${safeName}`,
      publicId: safeName,
      storage: 'mock-serverless',
    };
  }

  ensureLocalUploadsDir();
  const resolvedDest = path.resolve(UPLOADS_DIR, safeName);
  if (!resolvedDest.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Resolved upload path escaped uploads directory.');
  }

  await fs.promises.writeFile(resolvedDest, file.buffer);
  return {
    url: `/uploads/${safeName}`,
    publicId: safeName,
    storage: 'local',
  };
}

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  uploadDocument,
  UPLOADS_DIR,
  MIME_TO_EXT,
};
