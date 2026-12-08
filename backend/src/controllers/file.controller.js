const mongoose = require('mongoose');
const File = require('../models/editor/file.model');
const ProjectModal = require('../models/dashboard/Project.modal');
const { checkProjectAccess } = require('../utils/projectAccess');
const { detectLanguage, getDefaultBoilerplate } = require('../utils/languageDetector');
const { destroyFileDoc } = require('../sockets/collaboration');
const { buildLaneFileFilter, ensureMainLane, findProjectLane } = require('./lane.controller');

const MAX_FILE_SIZE = 500 * 1024; // 500 KB limit for source code text
const MAX_FILENAME_LENGTH = 100;

// Whitelist of valid filename characters: letters, numbers, dot, dash, underscore, space
const VALID_FILENAME_REGEX = /^[a-zA-Z0-9_\-\. ]+$/;

// Windows device reserved names that cause OS or Node crashes
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Validate and sanitize filename
 * Returns error message string if invalid, or null if valid
 */
const validateFileName = (name) => {
    if (!name || typeof name !== 'string') return "File name is required";
    const trimmed = name.trim();
    if (trimmed.length === 0) return "File name cannot be empty";
    if (trimmed.length > MAX_FILENAME_LENGTH) {
        return `File name cannot exceed ${MAX_FILENAME_LENGTH} characters`;
    }
    // Block path traversal and path delimiters
    if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
        return "Invalid file name. Special path characters ('..', '/', '\\') are not allowed";
    }
    // Block control characters and null bytes
    if (!VALID_FILENAME_REGEX.test(trimmed)) {
        return "File name contains invalid characters. Only letters, numbers, underscores, hyphens, and dots are allowed";
    }
    if (trimmed === '.' || trimmed === '..') {
        return "Invalid file name";
    }
    if (trimmed.startsWith('.') && trimmed.split('.').length === 2 && trimmed.length === 1) {
        return "Invalid file name";
    }
    if (WINDOWS_RESERVED_NAMES.test(trimmed)) {
        return `"${trimmed}" is a reserved system name. Please choose a different name`;
    }
    return null;
};

// 1. GET /api/projects/:id/files — Get all files for a project (scoped by lane)
const getProjectFiles = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;
        const requestedLane = typeof req.query.lane === 'string' ? req.query.lane.trim() : 'main';

        const access = await checkProjectAccess(projectId, userId);
        if (access.invalidId || access.notFound) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied. You are not a member of this project." });
        }

        const project = await ensureMainLane(access.project);
        const targetLane = findProjectLane(project, requestedLane);
        if (!targetLane) {
            return res.status(404).json({ success: false, message: "Feature lane not found" });
        }

        const laneFilter = buildLaneFileFilter(projectId, targetLane.key);
        let files = await File.find(laneFilter).sort({ createdAt: 1 });

        // If default Main lane has 0 files, generate starter index.js
        if (files.length === 0 && targetLane.key === 'main') {
            try {
                await File.ensureLaneIndexes();
                const starterName = "index.js";
                const starterLang = detectLanguage(starterName);
                const starterFile = await File.create({
                    project: projectId,
                    lane: 'main',
                    name: starterName,
                    path: `/${starterName}`,
                    language: starterLang,
                    content: getDefaultBoilerplate(starterName, starterLang),
                    uploadedBy: userId
                });
                files = [starterFile];
            } catch (createErr) {
                files = await File.find(laneFilter).sort({ createdAt: 1 });
            }
        }

        return res.status(200).json({
            success: true,
            lane: targetLane.key,
            files
        });
    } catch (error) {
        console.error("Error in getProjectFiles:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve project files"
        });
    }
};

// 2. POST /api/projects/:id/files — Create a new file in the active lane
const createFile = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;
        let { name, content, path: filePath, lane: rawLane } = req.body;
        const requestedLane = typeof rawLane === 'string' && rawLane.trim() ? rawLane.trim() : 'main';

        const validationErr = validateFileName(name);
        if (validationErr) {
            return res.status(400).json({ success: false, message: validationErr });
        }

        name = name.trim();

        if (content && typeof content === 'string' && Buffer.byteLength(content, 'utf8') > MAX_FILE_SIZE) {
            return res.status(400).json({ success: false, message: "File content exceeds 500 KB limit" });
        }

        const access = await checkProjectAccess(projectId, userId);
        if (access.invalidId || access.notFound) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied" });
        }

        const project = await ensureMainLane(access.project);
        const targetLane = findProjectLane(project, requestedLane);
        if (!targetLane) {
            return res.status(404).json({ success: false, message: "Feature lane not found" });
        }

        await File.ensureLaneIndexes();

        const normalizedPath = filePath ? `/${filePath.trim().replace(/^[\/\\]+/, '')}` : `/${name}`;

        // Check if file already exists within this lane
        const existing = await File.findOne({
            ...buildLaneFileFilter(projectId, targetLane.key),
            path: normalizedPath
        });
        if (existing) {
            return res.status(409).json({
                success: false,
                message: `File "${name}" already exists in lane "${targetLane.name}"`
            });
        }

        const language = detectLanguage(name);
        const fileContent = content !== undefined ? content : getDefaultBoilerplate(name, language);

        const newFile = await File.create({
            project: projectId,
            lane: targetLane.key,
            name,
            path: normalizedPath,
            language,
            content: fileContent,
            uploadedBy: userId
        });

        // Update project lastActivity
        await ProjectModal.findByIdAndUpdate(projectId, { lastActivity: Date.now() });

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('file_created', {
                file: newFile,
                lane: targetLane.key
            });
        }

        return res.status(201).json({
            success: true,
            message: "File created successfully",
            file: newFile
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A file with this name already exists in this lane"
            });
        }

        console.error("Error in createFile:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create file"
        });
    }
};

// 3. GET /api/files/:id — Get single file content
const getFile = async (req, res) => {
    try {
        const fileId = req.params.id;
        const userId = req.user._id || req.user.id;

        if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) {
            return res.status(400).json({ success: false, message: "Invalid file ID" });
        }

        const file = await File.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: "File not found" });
        }

        const access = await checkProjectAccess(file.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied" });
        }

        return res.status(200).json({
            success: true,
            file
        });
    } catch (error) {
        console.error("Error in getFile:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve file"
        });
    }
};

// 4. PUT /api/files/:id — Update/Save file content
const updateFileContent = async (req, res) => {
    try {
        const fileId = req.params.id;
        const userId = req.user._id || req.user.id;
        const { content } = req.body;

        if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) {
            return res.status(400).json({ success: false, message: "Invalid file ID" });
        }

        if (content === undefined || typeof content !== 'string') {
            return res.status(400).json({ success: false, message: "Content must be a string" });
        }

        if (Buffer.byteLength(content, 'utf8') > MAX_FILE_SIZE) {
            return res.status(400).json({ success: false, message: "File content exceeds 500 KB limit" });
        }

        const file = await File.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: "File not found" });
        }

        const access = await checkProjectAccess(file.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied" });
        }

        file.content = content;
        file.uploadedBy = userId;
        await file.save();

        await ProjectModal.findByIdAndUpdate(file.project, { lastActivity: Date.now() });

        return res.status(200).json({
            success: true,
            message: "File saved successfully",
            file
        });
    } catch (error) {
        console.error("Error in updateFileContent:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update file"
        });
    }
};

// 5. PUT /api/files/:id/rename — Rename a file
const renameFile = async (req, res) => {
    try {
        const fileId = req.params.id;
        const userId = req.user._id || req.user.id;
        let { newName } = req.body;

        if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) {
            return res.status(400).json({ success: false, message: "Invalid file ID" });
        }

        const validationErr = validateFileName(newName);
        if (validationErr) {
            return res.status(400).json({ success: false, message: validationErr });
        }

        newName = newName.trim();

        const file = await File.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: "File not found" });
        }

        const access = await checkProjectAccess(file.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied" });
        }

        const fileLane = file.lane || 'main';
        const newPath = `/${newName}`;
        const conflict = await File.findOne({
            ...buildLaneFileFilter(file.project, fileLane),
            path: newPath,
            _id: { $ne: fileId }
        });
        if (conflict) {
            return res.status(409).json({ success: false, message: `A file named "${newName}" already exists in this lane` });
        }

        file.name = newName;
        file.path = newPath;
        file.lane = fileLane;
        file.language = detectLanguage(newName);
        await file.save();

        await ProjectModal.findByIdAndUpdate(file.project, { lastActivity: Date.now() });

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${file.project.toString()}`).emit('file_renamed', {
                file,
                lane: fileLane
            });
        }

        return res.status(200).json({
            success: true,
            message: "File renamed successfully",
            file
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: `A file named "${newName}" already exists in this project`
            });
        }

        console.error("Error in renameFile:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to rename file"
        });
    }
};

// 6. DELETE /api/files/:id — Delete a file
const deleteFile = async (req, res) => {
    try {
        const fileId = req.params.id;
        const userId = req.user._id || req.user.id;

        if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) {
            return res.status(400).json({ success: false, message: "Invalid file ID" });
        }

        const file = await File.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: "File not found" });
        }

        const access = await checkProjectAccess(file.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied" });
        }

        const fileLane = file.lane || 'main';
        await File.findByIdAndDelete(fileId);
        destroyFileDoc(fileId);
        await ProjectModal.findByIdAndUpdate(file.project, { lastActivity: Date.now() });

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${file.project.toString()}`).emit('file_deleted', {
                fileId,
                lane: fileLane
            });
        }

        return res.status(200).json({
            success: true,
            message: "File deleted successfully",
            fileId
        });
    } catch (error) {
        console.error("Error in deleteFile:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete file"
        });
    }
};

module.exports = {
    validateFileName,
    getProjectFiles,
    createFile,
    getFile,
    updateFileContent,
    renameFile,
    deleteFile
};
