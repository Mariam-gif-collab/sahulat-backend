const express = require('express');
const bookingController = require('../controllers/bookingController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

// Public limited-info tracking endpoint (must appear before /:id)
router.get('/track/:trackingNumber', bookingController.trackBookingPublic);

router.post('/', verifyToken, authorizeRoles('customer'), bookingController.createBooking);
router.get('/', verifyToken, bookingController.getBookings);
router.get('/:id', verifyToken, bookingController.getBookingById);
router.patch('/:id/status', verifyToken, bookingController.updateBookingStatus);

module.exports = router;
