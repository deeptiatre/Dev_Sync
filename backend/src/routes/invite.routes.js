const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const { createRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
    acceptProjectInvite,
    acceptProjectInviteByProject
} = require('../controllers/notification.controller');

const inviteAcceptLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Too many invite attempts. Please wait a few minutes.'
});

router.post('/accept', authMiddleware, inviteAcceptLimiter, acceptProjectInvite);
router.post('/accept-project', authMiddleware, inviteAcceptLimiter, acceptProjectInviteByProject);

module.exports = router;
