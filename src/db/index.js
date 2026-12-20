const pool = require('./pool');

/**
 * Execute a parameterized SQL query against the pool.
 */
function query(text, params) {
  return pool.query(text, params);
}

/**
 * Acquire a dedicated client from the pool (e.g., for transactions).
 */
function getClient() {
  return pool.connect();
}

/**
 * Verify PostgreSQL connectivity.
 */
async function testConnection() {
  const result = await pool.query('SELECT NOW() AS now');
  return result.rows[0];
}

/**
 * Gracefully close all pool connections.
 */
async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  getClient,
  testConnection,
  closePool,
};
