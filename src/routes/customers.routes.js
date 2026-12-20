const express = require('express');
const customersController = require('../controllers/customers.controller');
const authenticate = require('../middleware/authenticate');
const requireRole = require('../middleware/requireRole');

const router = express.Router();

router.use(authenticate);

router.post('/', requireRole('ADMIN'), customersController.createCustomer);
router.get('/', requireRole('ADMIN', 'VIEWER'), customersController.listCustomers);
router.get('/:id', requireRole('ADMIN', 'VIEWER'), customersController.getCustomerById);
router.patch('/:id', requireRole('ADMIN'), customersController.updateCustomer);
router.put('/:id', requireRole('ADMIN'), customersController.updateCustomer);

module.exports = router;
