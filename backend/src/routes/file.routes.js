const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const {
    getProjectFiles,
    createFile,
    getFile,
    updateFileContent,
    renameFile,
    deleteFile
} = require('../controllers/file.controller');

// Individual File Operations (/api/files/:id)
router.get('/:id', authMiddleware, getFile);
router.put('/:id', authMiddleware, updateFileContent);
router.put('/:id/rename', authMiddleware, renameFile);
router.delete('/:id', authMiddleware, deleteFile);

// Also expose project-level file endpoints here if called as /api/files/project/:id
router.get('/project/:id', authMiddleware, getProjectFiles);
router.post('/project/:id', authMiddleware, createFile);

module.exports = router;
