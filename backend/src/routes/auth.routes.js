const express = require('express');
const router = express.Router();

const { register, login, logout, getme, getSocketToken } = require('../controllers/auth.controller');
const authMiddleware = require('../middlewares/auth.middleware');
const { 
    loginRateLimiter, 
    registerRateLimiter, 
    generalAuthRateLimiter 
} = require('../middlewares/rateLimiter.middleware');

// Apply rate limiters to sensitive endpoints
router.post('/register', registerRateLimiter, register);
router.post('/login', loginRateLimiter, login);
router.post('/logout', logout);
router.get('/me', generalAuthRateLimiter, authMiddleware, getme);
router.get('/getme', generalAuthRateLimiter, authMiddleware, getme); // backward compatibility
router.get('/socket-token', generalAuthRateLimiter, authMiddleware, getSocketToken);

module.exports = router;
