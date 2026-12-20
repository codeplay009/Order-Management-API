const ordersService = require('../services/orders.service');

async function createOrder(req, res, next) {
  try {
    const order = await ordersService.createOrder(
      req.user.organisationId,
      req.user.userId,
      req.body
    );
    return res.status(201).json({ order });
  } catch (err) {
    return next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const { page, limit, status } = req.query;
    const result = await ordersService.listOrders(req.user.organisationId, {
      page,
      limit,
      status,
    });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function getOrderById(req, res, next) {
  try {
    const order = await ordersService.getOrderById(
      req.user.organisationId,
      req.params.id
    );
    return res.status(200).json({ order });
  } catch (err) {
    return next(err);
  }
}

async function updateOrder(req, res, next) {
  try {
    const order = await ordersService.updateOrder(
      req.user.organisationId,
      req.params.id,
      req.body
    );
    return res.status(200).json({ order });
  } catch (err) {
    return next(err);
  }
}

async function updateOrderStatus(req, res, next) {
  try {
    const order = await ordersService.updateOrderStatus(
      req.user.organisationId,
      req.params.id,
      req.body && req.body.status
    );
    return res.status(200).json({ order });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createOrder,
  listOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
};
