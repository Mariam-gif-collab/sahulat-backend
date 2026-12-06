const express = require('express');
const providerController = require('../controllers/providerController');
const { verifyToken, optionalAuth, authorizeRoles } = require('../middleware/authMiddleware');
const { uploadProviderDocs } = require('../middleware/uploadMiddleware');

const router = express.Router();

router.get('/', optionalAuth, providerController.getProviders);
router.post(
  '/onboard',
  verifyToken,
  authorizeRoles('provider'),
  uploadProviderDocs.array('documents', 5),
  providerController.onboardProvider
);
router.put(
  '/availability',
  verifyToken,
  authorizeRoles('provider'),
  providerController.updateAvailability
);
router.patch(
  '/:id/verify',
  verifyToken,
  authorizeRoles('admin'),
  providerController.verifyProvider
);
router.get('/:id', optionalAuth, providerController.getProviderById);

module.exports = router;
