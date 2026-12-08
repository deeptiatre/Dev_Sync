const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const {
    getSharedFileContent,
    deleteSharedFile
} = require('../controllers/fileShare.controller');

// Feature 7: Authenticated Shared Asset Streaming & Deletion
router.get('/:fileId/content', authMiddleware, getSharedFileContent);
router.delete('/:fileId', authMiddleware, deleteSharedFile);

module.exports = router;
