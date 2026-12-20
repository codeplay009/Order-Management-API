const express = require('express');
const ordersController = require('../controllers/orders.controller');
const authenticate = require('../middleware/authenticate');
const requireRole = require('../middleware/requireRole');

const router = express.Router();

router.use(authenticate);

router.post('/', requireRole('ADMIN'), ordersController.createOrder);
router.get('/', requireRole('ADMIN', 'VIEWER'), ordersController.listOrders);
router.get('/:id', requireRole('ADMIN', 'VIEWER'), ordersController.getOrderById);
router.patch('/:id', requireRole('ADMIN'), ordersController.updateOrder);
router.put('/:id', requireRole('ADMIN'), ordersController.updateOrder);
router.patch('/:id/status', requireRole('ADMIN'), ordersController.updateOrderStatus);

module.exports = router;
