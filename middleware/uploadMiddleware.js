const multer = require('multer');
const { MIME_TO_EXT } = require('../config/cloudinary');

const storage = multer.memoryStorage();

const fileFilter = (_req, file, cb) => {
  if (!MIME_TO_EXT[file.mimetype]) {
    const err = new Error(
      'Unsupported file type. Only JPEG, PNG, WebP images and PDF documents are allowed.'
    );
    err.statusCode = 400;
    return cb(err, false);
  }
  return cb(null, true);
};

const uploadProviderDocs = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB per file
    files: 5,
  },
});

module.exports = {
  uploadProviderDocs,
};
