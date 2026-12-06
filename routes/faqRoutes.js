const express = require('express');
const faqController = require('../controllers/faqController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', faqController.getFaqs);
router.post('/', verifyToken, authorizeRoles('admin'), faqController.createFaq);
router.delete('/:id', verifyToken, authorizeRoles('admin'), faqController.deleteFaq);

module.exports = router;
