const express = require('express');
const adminController = require('../controllers/adminController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/overview', verifyToken, authorizeRoles('admin'), adminController.getAdminOverview);

module.exports = router;
