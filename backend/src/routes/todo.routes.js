const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const { createRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
    updateTodo,
    deleteTodo
} = require('../controllers/todo.controller');

const todoMutationLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many task updates. Please slow down.'
});

// Feature 8: Todo Item Operations
router.put('/:id', authMiddleware, todoMutationLimiter, updateTodo);
router.delete('/:id', authMiddleware, todoMutationLimiter, deleteTodo);

module.exports = router;
