const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config/env');
const { AppError } = require('../middleware/errorHandler');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Authenticates a user within a specific organisation and issues a signed JWT.
 */
async function login({ email, password, organisationId, organisationName }) {
  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    throw new AppError('Email and password are required', 400);
  }

  const hasOrgId = typeof organisationId === 'string' && organisationId.trim() !== '';
  const hasOrgName = typeof organisationName === 'string' && organisationName.trim() !== '';

  if (!hasOrgId && !hasOrgName) {
    throw new AppError('organisationId or organisationName is required', 400);
  }

  if (hasOrgId && !UUID_REGEX.test(organisationId.trim())) {
    throw new AppError('Invalid credentials', 401);
  }

  const sql = hasOrgId
    ? `SELECT u.id, u.organisation_id, u.email, u.password_hash, u.role, o.name AS organisation_name
       FROM users u
       JOIN organisations o ON o.id = u.organisation_id
       WHERE LOWER(u.email) = LOWER($1) AND o.id = $2`
    : `SELECT u.id, u.organisation_id, u.email, u.password_hash, u.role, o.name AS organisation_name
       FROM users u
       JOIN organisations o ON o.id = u.organisation_id
       WHERE LOWER(u.email) = LOWER($1) AND LOWER(o.name) = LOWER($2)`;

  const orgParam = hasOrgId ? organisationId.trim() : organisationName.trim();
  const { rows } = await db.query(sql, [email.trim(), orgParam]);
  const user = rows[0];

  if (!user) {
    throw new AppError('Invalid credentials', 401);
  }

  const passwordValid = await bcrypt.compare(password, user.password_hash);
  if (!passwordValid) {
    throw new AppError('Invalid credentials', 401);
  }

  const token = jwt.sign(
    {
      userId: user.id,
      organisationId: user.organisation_id,
      role: user.role,
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );

  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      organisation: {
        id: user.organisation_id,
        name: user.organisation_name,
      },
    },
  };
}

/**
 * Fetches the authenticated user's profile scoped strictly to their JWT organisationId.
 */
async function getCurrentUser(userId, organisationId) {
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.role, o.id AS organisation_id, o.name AS organisation_name
     FROM users u
     JOIN organisations o ON o.id = u.organisation_id
     WHERE u.id = $1 AND u.organisation_id = $2`,
    [userId, organisationId]
  );

  const user = rows[0];
  if (!user) {
    throw new AppError('Authenticated user not found', 401);
  }

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    organisation: {
      id: user.organisation_id,
      name: user.organisation_name,
    },
  };
}

module.exports = {
  login,
  getCurrentUser,
};
