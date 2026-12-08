const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const { createRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { executeCode } = require('../controllers/execute.controller');

// Rate Limiter: Max 30 code executions per minute per IP to protect server CPU
const executeRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: "Execution rate limit reached. Please wait a few seconds before running code again."
});

// Code Execution Endpoint (Feature 4: Local Sandboxed Execution)
router.post('/execute', executeRateLimiter, authMiddleware, executeCode);

module.exports = router;
