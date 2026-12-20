const customersService = require('../services/customers.service');

async function createCustomer(req, res, next) {
  try {
    const customer = await customersService.createCustomer(
      req.user.organisationId,
      req.body
    );
    return res.status(201).json({ customer });
  } catch (err) {
    return next(err);
  }
}

async function listCustomers(req, res, next) {
  try {
    const { page, limit } = req.query;
    const result = await customersService.listCustomers(
      req.user.organisationId,
      { page, limit }
    );
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function getCustomerById(req, res, next) {
  try {
    const customer = await customersService.getCustomerById(
      req.user.organisationId,
      req.params.id
    );
    return res.status(200).json({ customer });
  } catch (err) {
    return next(err);
  }
}

async function updateCustomer(req, res, next) {
  try {
    const customer = await customersService.updateCustomer(
      req.user.organisationId,
      req.params.id,
      req.body
    );
    return res.status(200).json({ customer });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createCustomer,
  listCustomers,
  getCustomerById,
  updateCustomer,
};
