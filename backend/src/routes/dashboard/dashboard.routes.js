const express = require('express');
const projectRoute = express.Router();
const authMiddleware = require('../../middlewares/auth.middleware');
const { createRateLimiter } = require('../../middlewares/rateLimiter.middleware');
const { handleSharedFileUpload } = require('../../middlewares/upload.middleware');

const {
    getAllProjectController,
    getSingleProjectController,
    createprojectController,
    deleteProjectController,
    projectLeaveController
} = require('../../controllers/DashboardProductController/DashboardProductController');

const {
    getProjectFiles,
    createFile
} = require('../../controllers/file.controller');

const {
    getProjectLanes,
    createLane,
    switchLane,
    mergeLaneToMain,
    deleteLane
} = require('../../controllers/lane.controller');

const {
    getProjectMessages,
    createMessage,
    deleteMessage
} = require('../../controllers/chat.controller');

const {
    getSharedFiles,
    uploadSharedFile
} = require('../../controllers/fileShare.controller');

const {
    getProjectTodos,
    createTodo
} = require('../../controllers/todo.controller');

const { createProjectInvite } = require('../../controllers/notification.controller');

const chatRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many chat messages. Please slow down.'
});

const uploadRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 20,
    message: 'Upload rate limit reached. Please wait a moment.'
});

const todoCreateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many task requests. Please slow down.'
});

// Project Listing & Creation
projectRoute.get('/get', authMiddleware, getAllProjectController);
projectRoute.post('/create', authMiddleware, createprojectController);

// Single Project Details
projectRoute.get('/:id', authMiddleware, getSingleProjectController);

// Project Code Files (Feature 2: Code Editor)
projectRoute.get('/:id/files', authMiddleware, getProjectFiles);
projectRoute.post('/:id/files', authMiddleware, createFile);

// Branch Isolation / Feature Lanes (Feature 5)
projectRoute.get('/:id/lanes', authMiddleware, getProjectLanes);
projectRoute.post('/:id/lanes', authMiddleware, createLane);
projectRoute.put('/:id/lanes/:laneId', authMiddleware, switchLane);
projectRoute.post('/:id/lanes/:laneId/merge', authMiddleware, mergeLaneToMain);
projectRoute.delete('/:id/lanes/:laneId', authMiddleware, deleteLane);

// Team Chat (Feature 6)
projectRoute.get('/:id/messages', authMiddleware, getProjectMessages);
projectRoute.post('/:id/messages', authMiddleware, chatRateLimiter, createMessage);
projectRoute.delete('/:id/messages/:messageId', authMiddleware, deleteMessage);

// File Sharing (Feature 7: Multer + Cloudinary / Secure Store)
projectRoute.get('/:id/shared-files', authMiddleware, getSharedFiles);
projectRoute.post('/:id/files/upload', authMiddleware, uploadRateLimiter, handleSharedFileUpload, uploadSharedFile);

// Shared Todo List (Feature 8)
projectRoute.get('/:id/todos', authMiddleware, getProjectTodos);
projectRoute.post('/:id/todos', authMiddleware, todoCreateLimiter, createTodo);

// Project Management & Team Invites (Feature 9)
projectRoute.post('/:id/invite', authMiddleware, createProjectInvite);
projectRoute.delete('/:projectId/delete', authMiddleware, deleteProjectController);
projectRoute.put('/:projectId/leave', authMiddleware, projectLeaveController);

module.exports = projectRoute;
