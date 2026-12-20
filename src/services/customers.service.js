const db = require('../db');
const { AppError } = require('../middleware/errorHandler');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function assertValidUuid(id, label = 'ID') {
  if (!id || typeof id !== 'string' || !UUID_REGEX.test(id)) {
    throw new AppError(`Invalid ${label} format`, 400);
  }
}

function validateCustomerCreate(payload) {
  const { name, email, phone } = payload || {};

  if (!name || typeof name !== 'string' || name.trim() === '') {
    throw new AppError('Customer name is required', 400);
  }
  if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    throw new AppError('Valid customer email is required', 400);
  }
  if (phone !== undefined && phone !== null && typeof phone !== 'string') {
    throw new AppError('Phone must be a string', 400);
  }

  return {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone ? phone.trim() : null,
  };
}

function validateCustomerUpdate(payload) {
  const { name, email, phone } = payload || {};
  const updates = {};

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim() === '') {
      throw new AppError('Customer name must be a non-empty string', 400);
    }
    updates.name = name.trim();
  }

  if (email !== undefined) {
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      throw new AppError('Valid customer email is required', 400);
    }
    updates.email = email.trim().toLowerCase();
  }

  if (phone !== undefined) {
    if (phone !== null && typeof phone !== 'string') {
      throw new AppError('Phone must be a string or null', 400);
    }
    updates.phone = phone === null ? null : phone.trim() || null;
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('At least one updatable field (name, email, phone) is required', 400);
  }

  return updates;
}

/**
 * Create a customer scoped to the authenticated user's organisation.
 */
async function createCustomer(organisationId, payload) {
  const data = validateCustomerCreate(payload);

  try {
    const { rows } = await db.query(
      `INSERT INTO customers (organisation_id, name, email, phone)
       VALUES ($1, $2, $3, $4)
       RETURNING id, organisation_id, name, email, phone, created_at, updated_at`,
      [organisationId, data.name, data.email, data.phone]
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError('A customer with this email already exists in your organisation', 409);
    }
    throw err;
  }
}

/**
 * List customers for the authenticated user's organisation with pagination.
 */
async function listCustomers(organisationId, { page = 1, limit = 20 } = {}) {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);

  if (!Number.isInteger(parsedPage) || parsedPage < 1) {
    throw new AppError('page must be a positive integer', 400);
  }
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
    throw new AppError('limit must be an integer between 1 and 100', 400);
  }

  const offset = (parsedPage - 1) * parsedLimit;

  const [countResult, dataResult] = await Promise.all([
    db.query(
      'SELECT COUNT(*)::int AS total FROM customers WHERE organisation_id = $1',
      [organisationId]
    ),
    db.query(
      `SELECT id, organisation_id, name, email, phone, created_at, updated_at
       FROM customers
       WHERE organisation_id = $1
       ORDER BY created_at DESC, id ASC
       LIMIT $2 OFFSET $3`,
      [organisationId, parsedLimit, offset]
    ),
  ]);

  const total = countResult.rows[0].total;
  const totalPages = Math.ceil(total / parsedLimit) || 1;

  return {
    customers: dataResult.rows,
    pagination: {
      page: parsedPage,
      limit: parsedLimit,
      total,
      totalPages,
    },
  };
}

/**
 * Get a single customer by ID within the authenticated user's organisation.
 */
async function getCustomerById(organisationId, customerId) {
  assertValidUuid(customerId, 'customer ID');

  const { rows } = await db.query(
    `SELECT id, organisation_id, name, email, phone, created_at, updated_at
     FROM customers
     WHERE id = $1 AND organisation_id = $2`,
    [customerId, organisationId]
  );

  if (!rows[0]) {
    throw new AppError('Customer not found', 404);
  }

  return rows[0];
}

/**
 * Update a customer within the authenticated user's organisation.
 */
async function updateCustomer(organisationId, customerId, payload) {
  assertValidUuid(customerId, 'customer ID');
  const updates = validateCustomerUpdate(payload);

  const setClauses = [];
  const values = [];
  let paramIndex = 1;

  for (const [key, value] of Object.entries(updates)) {
    setClauses.push(`${key} = $${paramIndex}`);
    values.push(value);
    paramIndex += 1;
  }
  setClauses.push('updated_at = NOW()');

  values.push(customerId, organisationId);

  try {
    const { rows } = await db.query(
      `UPDATE customers
       SET ${setClauses.join(', ')}
       WHERE id = $${paramIndex} AND organisation_id = $${paramIndex + 1}
       RETURNING id, organisation_id, name, email, phone, created_at, updated_at`,
      values
    );

    if (!rows[0]) {
      throw new AppError('Customer not found', 404);
    }

    return rows[0];
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError('A customer with this email already exists in your organisation', 409);
    }
    throw err;
  }
}

module.exports = {
  createCustomer,
  listCustomers,
  getCustomerById,
  updateCustomer,
};
