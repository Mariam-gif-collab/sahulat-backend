const express = require('express');
const serviceController = require('../controllers/serviceController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', serviceController.getServices);
router.get('/:id', serviceController.getServiceById);
router.post('/', verifyToken, authorizeRoles('provider'), serviceController.createService);
router.put('/:id', verifyToken, authorizeRoles('provider', 'admin'), serviceController.updateService);
router.delete('/:id', verifyToken, authorizeRoles('provider', 'admin'), serviceController.deleteService);

module.exports = router;
