const express = require('express');
const config = require('../config/env');

const router = express.Router();

/**
 * GET /health
 * Lightweight liveness check verifying the Express process is up and responsive.
 */
router.get('/', (req, res) => {
  res.status(200).json({
    status: 'ok',
    environment: config.nodeEnv,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
