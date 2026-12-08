const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const {
    getNotifications,
    markAllNotificationsRead,
    markNotificationRead
} = require('../controllers/notification.controller');

router.get('/', authMiddleware, getNotifications);
router.put('/read-all', authMiddleware, markAllNotificationsRead);
router.put('/:id/read', authMiddleware, markNotificationRead);

module.exports = router;
