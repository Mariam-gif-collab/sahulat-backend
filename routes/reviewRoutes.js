const express = require('express');
const reviewController = require('../controllers/reviewController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/', verifyToken, authorizeRoles('customer'), reviewController.createReview);
router.get('/provider/:providerId', reviewController.getProviderReviews);

module.exports = router;
