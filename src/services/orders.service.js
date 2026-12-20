const db = require('../db');
const { AppError } = require('../middleware/errorHandler');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_STATUSES = ['DRAFT', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];

const ALLOWED_TRANSITIONS = {
  DRAFT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

function assertValidUuid(id, label = 'ID') {
  if (!id || typeof id !== 'string' || !UUID_REGEX.test(id)) {
    throw new AppError(`Invalid ${label} format`, 400);
  }
}

/**
 * Converts a non-negative monetary amount (up to 2 decimal places) to integer cents
 * to avoid IEEE-754 floating-point precision errors.
 */
function toCents(amount, fieldName = 'unitPrice') {
  if (typeof amount !== 'number' && typeof amount !== 'string') {
    throw new AppError(`${fieldName} must be a valid non-negative number`, 400);
  }
  const str = String(amount).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new AppError(
      `${fieldName} must be a non-negative number with at most 2 decimal places`,
      400
    );
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) {
    throw new AppError(`${fieldName} must be a non-negative number`, 400);
  }
  return Math.round(num * 100);
}

function formatCents(cents) {
  return (cents / 100).toFixed(2);
}

function validateItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError('Order must contain at least one item', 400);
  }

  return items.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(`Item at index ${index} must be an object`, 400);
    }

    const { productName, quantity, unitPrice } = item;

    if (!productName || typeof productName !== 'string' || productName.trim() === '') {
      throw new AppError(`Item at index ${index} requires a non-empty productName`, 400);
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new AppError(`Item at index ${index} requires a positive integer quantity`, 400);
    }

    const unitPriceCents = toCents(unitPrice, `items[${index}].unitPrice`);
    const lineTotalCents = quantity * unitPriceCents;

    return {
      productName: productName.trim(),
      quantity,
      unitPrice: formatCents(unitPriceCents),
      lineTotal: formatCents(lineTotalCents),
      lineTotalCents,
    };
  });
}

/**
 * Create an order and its line items atomically in a PostgreSQL transaction.
 */
async function createOrder(organisationId, userId, payload) {
  const { customerId, items } = payload || {};
  assertValidUuid(customerId, 'customerId');
  const validatedItems = validateItems(items);

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    // Verify customer belongs to the authenticated user's organisation
    const customerRes = await client.query(
      'SELECT id FROM customers WHERE id = $1 AND organisation_id = $2',
      [customerId, organisationId]
    );
    if (!customerRes.rows[0]) {
      throw new AppError('Customer not found', 404);
    }

    // 1. Insert order shell
    const orderInsertRes = await client.query(
      `INSERT INTO orders (organisation_id, customer_id, created_by, status, total_amount)
       VALUES ($1, $2, $3, 'DRAFT', 0.00)
       RETURNING id, organisation_id, customer_id, created_by, status, total_amount, created_at, updated_at`,
      [organisationId, customerId, userId]
    );
    const order = orderInsertRes.rows[0];

    // 2. Insert all line items and accumulate server-side total
    const insertedItems = [];
    let totalCents = 0;

    for (const item of validatedItems) {
      const itemRes = await client.query(
        `INSERT INTO order_items (organisation_id, order_id, product_name, quantity, unit_price, line_total)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, organisation_id, order_id, product_name, quantity, unit_price, line_total, created_at`,
        [
          organisationId,
          order.id,
          item.productName,
          item.quantity,
          item.unitPrice,
          item.lineTotal,
        ]
      );
      insertedItems.push(itemRes.rows[0]);
      totalCents += item.lineTotalCents;
    }

    // 3. Store final server-calculated total on the order
    const updatedOrderRes = await client.query(
      `UPDATE orders
       SET total_amount = $1, updated_at = NOW()
       WHERE id = $2 AND organisation_id = $3
       RETURNING id, organisation_id, customer_id, created_by, status, total_amount, created_at, updated_at`,
      [formatCents(totalCents), order.id, organisationId]
    );

    await client.query('COMMIT');

    return {
      ...updatedOrderRes.rows[0],
      items: insertedItems,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * List orders for the authenticated user's organisation with pagination and optional status filter.
 */
async function listOrders(organisationId, { page = 1, limit = 20, status } = {}) {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);

  if (!Number.isInteger(parsedPage) || parsedPage < 1) {
    throw new AppError('page must be a positive integer', 400);
  }
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
    throw new AppError('limit must be an integer between 1 and 100', 400);
  }

  const conditions = ['o.organisation_id = $1'];
  const params = [organisationId];

  if (status !== undefined && status !== '') {
    const normalizedStatus = String(status).trim().toUpperCase();
    if (!VALID_STATUSES.includes(normalizedStatus)) {
      throw new AppError(
        `Invalid status filter. Allowed values: ${VALID_STATUSES.join(', ')}`,
        400
      );
    }
    params.push(normalizedStatus);
    conditions.push(`o.status = $${params.length}`);
  }

  const whereClause = conditions.join(' AND ');
  const offset = (parsedPage - 1) * parsedLimit;

  const countQuery = `SELECT COUNT(*)::int AS total FROM orders o WHERE ${whereClause}`;
  const dataQuery = `
    SELECT o.id, o.organisation_id, o.customer_id, o.created_by, o.status, o.total_amount,
           o.created_at, o.updated_at,
           c.name AS customer_name, c.email AS customer_email
    FROM orders o
    JOIN customers c ON c.id = o.customer_id AND c.organisation_id = o.organisation_id
    WHERE ${whereClause}
    ORDER BY o.created_at DESC, o.id ASC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `;

  const [countRes, dataRes] = await Promise.all([
    db.query(countQuery, params),
    db.query(dataQuery, [...params, parsedLimit, offset]),
  ]);

  const total = countRes.rows[0].total;
  const totalPages = Math.ceil(total / parsedLimit) || 1;

  return {
    orders: dataRes.rows,
    pagination: {
      page: parsedPage,
      limit: parsedLimit,
      total,
      totalPages,
    },
  };
}

/**
 * Get full order details (including customer and items) scoped to the user's organisation.
 */
async function getOrderById(organisationId, orderId) {
  assertValidUuid(orderId, 'order ID');

  const orderRes = await db.query(
    `SELECT o.id, o.organisation_id, o.customer_id, o.created_by, o.status, o.total_amount,
            o.created_at, o.updated_at,
            c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
     FROM orders o
     JOIN customers c ON c.id = o.customer_id AND c.organisation_id = o.organisation_id
     WHERE o.id = $1 AND o.organisation_id = $2`,
    [orderId, organisationId]
  );

  const row = orderRes.rows[0];
  if (!row) {
    throw new AppError('Order not found', 404);
  }

  const itemsRes = await db.query(
    `SELECT id, organisation_id, order_id, product_name, quantity, unit_price, line_total, created_at
     FROM order_items
     WHERE order_id = $1 AND organisation_id = $2
     ORDER BY created_at ASC, id ASC`,
    [orderId, organisationId]
  );

  return {
    id: row.id,
    organisation_id: row.organisation_id,
    customer_id: row.customer_id,
    created_by: row.created_by,
    status: row.status,
    total_amount: row.total_amount,
    created_at: row.created_at,
    updated_at: row.updated_at,
    customer: {
      id: row.customer_id,
      name: row.customer_name,
      email: row.customer_email,
      phone: row.customer_phone,
    },
    items: itemsRes.rows,
  };
}

/**
 * Update a DRAFT order's customerId and/or items, recalculating totals server-side.
 */
async function updateOrder(organisationId, orderId, payload) {
  assertValidUuid(orderId, 'order ID');
  const { customerId, items } = payload || {};

  if (customerId === undefined && items === undefined) {
    throw new AppError('At least one updatable field (customerId, items) is required', 400);
  }

  if (customerId !== undefined) {
    assertValidUuid(customerId, 'customerId');
  }

  const validatedItems = items !== undefined ? validateItems(items) : null;

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT id, organisation_id, customer_id, created_by, status, total_amount, created_at, updated_at
       FROM orders
       WHERE id = $1 AND organisation_id = $2
       FOR UPDATE`,
      [orderId, organisationId]
    );

    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError('Order not found', 404);
    }

    if (existing.status !== 'DRAFT') {
      throw new AppError('Only DRAFT orders can be updated', 400);
    }

    let nextCustomerId = existing.customer_id;
    if (customerId !== undefined) {
      const customerRes = await client.query(
        'SELECT id FROM customers WHERE id = $1 AND organisation_id = $2',
        [customerId, organisationId]
      );
      if (!customerRes.rows[0]) {
        throw new AppError('Customer not found', 404);
      }
      nextCustomerId = customerId;
    }

    let nextTotalAmount = existing.total_amount;
    let finalItems;

    if (validatedItems !== null) {
      await client.query(
        'DELETE FROM order_items WHERE order_id = $1 AND organisation_id = $2',
        [orderId, organisationId]
      );

      finalItems = [];
      let totalCents = 0;

      for (const item of validatedItems) {
        const itemRes = await client.query(
          `INSERT INTO order_items (organisation_id, order_id, product_name, quantity, unit_price, line_total)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, organisation_id, order_id, product_name, quantity, unit_price, line_total, created_at`,
          [
            organisationId,
            orderId,
            item.productName,
            item.quantity,
            item.unitPrice,
            item.lineTotal,
          ]
        );
        finalItems.push(itemRes.rows[0]);
        totalCents += item.lineTotalCents;
      }

      nextTotalAmount = formatCents(totalCents);
    } else {
      const itemsRes = await client.query(
        `SELECT id, organisation_id, order_id, product_name, quantity, unit_price, line_total, created_at
         FROM order_items
         WHERE order_id = $1 AND organisation_id = $2
         ORDER BY created_at ASC, id ASC`,
        [orderId, organisationId]
      );
      finalItems = itemsRes.rows;
    }

    const updatedRes = await client.query(
      `UPDATE orders
       SET customer_id = $1, total_amount = $2, updated_at = NOW()
       WHERE id = $3 AND organisation_id = $4
       RETURNING id, organisation_id, customer_id, created_by, status, total_amount, created_at, updated_at`,
      [nextCustomerId, nextTotalAmount, orderId, organisationId]
    );

    await client.query('COMMIT');

    return {
      ...updatedRes.rows[0],
      items: finalItems,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Transition an order's status according to the documented workflow.
 */
async function updateOrderStatus(organisationId, orderId, nextStatusRaw) {
  assertValidUuid(orderId, 'order ID');

  if (!nextStatusRaw || typeof nextStatusRaw !== 'string') {
    throw new AppError('status is required', 400);
  }

  const nextStatus = nextStatusRaw.trim().toUpperCase();
  if (!VALID_STATUSES.includes(nextStatus)) {
    throw new AppError(
      `Invalid status. Allowed values: ${VALID_STATUSES.join(', ')}`,
      400
    );
  }

  const existingRes = await db.query(
    'SELECT id, status FROM orders WHERE id = $1 AND organisation_id = $2',
    [orderId, organisationId]
  );

  const existing = existingRes.rows[0];
  if (!existing) {
    throw new AppError('Order not found', 404);
  }

  const allowedNext = ALLOWED_TRANSITIONS[existing.status] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new AppError(
      `Invalid status transition from ${existing.status} to ${nextStatus}`,
      400
    );
  }

  const updatedRes = await db.query(
    `UPDATE orders
     SET status = $1, updated_at = NOW()
     WHERE id = $2 AND organisation_id = $3
     RETURNING id, organisation_id, customer_id, created_by, status, total_amount, created_at, updated_at`,
    [nextStatus, orderId, organisationId]
  );

  return updatedRes.rows[0];
}

module.exports = {
  VALID_STATUSES,
  ALLOWED_TRANSITIONS,
  createOrder,
  listOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
};
