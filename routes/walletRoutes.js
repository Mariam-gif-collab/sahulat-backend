const express = require('express');
const walletController = require('../controllers/walletController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', verifyToken, walletController.getWallet);
router.post('/pay', verifyToken, authorizeRoles('customer'), walletController.payForBooking);
router.post('/topup', verifyToken, walletController.topUpWallet);
router.get('/receipt/:bookingId', verifyToken, walletController.getBookingReceipt);

module.exports = router;
