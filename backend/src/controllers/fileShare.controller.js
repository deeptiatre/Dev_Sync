const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { v2: cloudinary } = require('cloudinary');
const SharedFile = require('../models/files/sharedFile.model');
const ProjectModal = require('../models/dashboard/Project.modal');
const { checkProjectAccess } = require('../utils/projectAccess');
const { publishActivityEvent } = require('../kafka/producer');

const LOCAL_UPLOAD_DIR = path.resolve(__dirname, '../../uploads/shared');

const isCloudinaryConfigured = () => Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
);

const configureCloudinary = () => {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });
};

const ensureLocalUploadDir = () => {
    if (!fs.existsSync(LOCAL_UPLOAD_DIR)) {
        fs.mkdirSync(LOCAL_UPLOAD_DIR, { recursive: true });
    }
};

// Verify magic bytes for binary formats so executable payloads cannot spoof image/pdf/zip extensions
const verifyMagicBytes = (ext, buffer) => {
    if (!buffer) return false;
    switch (ext) {
        case '.png':
            return buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47;
        case '.jpg':
        case '.jpeg':
            return buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
        case '.gif':
            return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'GIF8';
        case '.webp':
            return buffer.length >= 12 &&
                buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buffer.subarray(8, 12).toString('ascii') === 'WEBP';
        case '.pdf':
            return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
        case '.zip':
            return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4B;
        default:
            // Text/doc formats (.txt, .md, .json, .csv) may be 0-3 bytes; block binary null bytes
            return !buffer.includes(0x00);
    }
};

const getSafeContentType = (ext, fallbackMime) => {
    switch (ext) {
        case '.png': return 'image/png';
        case '.jpg':
        case '.jpeg': return 'image/jpeg';
        case '.gif': return 'image/gif';
        case '.webp': return 'image/webp';
        case '.pdf': return 'application/pdf';
        case '.zip': return 'application/zip';
        case '.json': return 'application/json; charset=utf-8';
        case '.csv': return 'text/csv; charset=utf-8';
        case '.md':
        case '.txt': return 'text/plain; charset=utf-8';
        default: return fallbackMime || 'application/octet-stream';
    }
};

const detectCategory = (ext) => {
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) return 'image';
    if (ext === '.pdf') return 'pdf';
    if (ext === '.zip') return 'archive';
    return 'document';
};

const sanitizeDisplayName = (rawName = 'file') => {
    const base = path.basename(rawName).replace(/[\0<>:"/\\|?*]/g, '_').trim();
    return (base || 'shared-file').slice(0, 160);
};

const uploadBufferToCloudinary = (buffer, category, projectId) => {
    configureCloudinary();
    return new Promise((resolve, reject) => {
        const resourceType = category === 'image' ? 'image' : 'raw';
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: `devsync/projects/${projectId}`,
                resource_type: resourceType
            },
            (err, result) => {
                if (err) return reject(err);
                resolve(result);
            }
        );
        stream.end(buffer);
    });
};

const removeStoredAsset = async (sharedFile) => {
    try {
        if (sharedFile.storageProvider === 'cloudinary' && sharedFile.cloudinaryPublicId && isCloudinaryConfigured()) {
            configureCloudinary();
            const resourceType = sharedFile.category === 'image' ? 'image' : 'raw';
            await cloudinary.uploader.destroy(sharedFile.cloudinaryPublicId, { resource_type: resourceType });
        } else if (sharedFile.storageProvider === 'local' && sharedFile.localFileName) {
            const safeBase = path.basename(sharedFile.localFileName);
            const fullPath = path.join(LOCAL_UPLOAD_DIR, safeBase);
            if (fs.existsSync(fullPath)) {
                fs.unlinkSync(fullPath);
            }
        }
    } catch (err) {
        console.warn('Warning cleaning stored file asset:', err.message);
    }
};

const cleanupProjectSharedFiles = async (projectId) => {
    try {
        const assets = await SharedFile.find({ project: projectId });
        await Promise.all(assets.map((asset) => removeStoredAsset(asset)));
        await SharedFile.deleteMany({ project: projectId });
    } catch (err) {
        console.warn('Error cleaning project shared files:', err.message);
    }
};

// 1. GET /api/projects/:id/shared-files — List shared assets in project
const getSharedFiles = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const files = await SharedFile.find({ project: projectId })
            .sort({ createdAt: -1 })
            .populate({ path: 'uploadedBy', select: '_id name avatar' });

        return res.status(200).json({
            success: true,
            files
        });
    } catch (error) {
        console.error('Error in getSharedFiles:', error);
        return res.status(500).json({ success: false, message: 'Failed to retrieve shared files' });
    }
};

// 2. POST /api/projects/:id/files/upload — Upload file via Multer (Cloudinary or secure local store)
const uploadSharedFile = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;

        if (!req.file) {
            return res.status(400).json({ success: false, message: 'Please select a file to upload' });
        }

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const ext = path.extname(req.file.originalname || '').toLowerCase();
        if (!verifyMagicBytes(ext, req.file.buffer)) {
            return res.status(400).json({
                success: false,
                message: 'File content does not match its file extension'
            });
        }

        const displayName = sanitizeDisplayName(req.file.originalname);
        const category = detectCategory(ext);

        let storageProvider = 'local';
        let url = '';
        let thumbnailUrl = '';
        let cloudinaryPublicId = '';
        let localFileName = '';

        const fileObjectId = new mongoose.Types.ObjectId();

        if (isCloudinaryConfigured()) {
            const uploaded = await uploadBufferToCloudinary(req.file.buffer, category, projectId);
            storageProvider = 'cloudinary';
            url = uploaded.secure_url;
            cloudinaryPublicId = uploaded.public_id;
            if (category === 'image') {
                thumbnailUrl = cloudinary.url(uploaded.public_id, {
                    width: 320,
                    height: 220,
                    crop: 'fill',
                    quality: 'auto',
                    fetch_format: 'auto',
                    secure: true
                });
            }
        } else {
            ensureLocalUploadDir();
            localFileName = `${crypto.randomUUID()}${ext}`;
            const targetPath = path.join(LOCAL_UPLOAD_DIR, localFileName);
            fs.writeFileSync(targetPath, req.file.buffer);
            url = `/api/shared-files/${fileObjectId.toString()}/content`;
            thumbnailUrl = category === 'image' ? url : '';
        }

        const doc = await SharedFile.create({
            _id: fileObjectId,
            project: projectId,
            name: displayName,
            mimeType: req.file.mimetype,
            size: req.file.size,
            category,
            storageProvider,
            url,
            thumbnailUrl,
            cloudinaryPublicId,
            localFileName,
            uploadedBy: userId
        });

        await doc.populate({ path: 'uploadedBy', select: '_id name avatar' });
        await ProjectModal.findByIdAndUpdate(projectId, { lastActivity: Date.now() });

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('shared_file_uploaded', { file: doc });
        }

        publishActivityEvent('file.uploaded', {
            projectId: projectId.toString(),
            actorId: userId.toString(),
            actorName: doc.uploadedBy?.name || 'A teammate',
            fileName: doc.name
        });

        return res.status(201).json({
            success: true,
            message: 'File uploaded successfully',
            file: doc
        });
    } catch (error) {
        console.error('Error in uploadSharedFile:', error);
        return res.status(500).json({ success: false, message: 'Failed to upload file' });
    }
};

// 3. GET /api/shared-files/:fileId/content — Authenticated preview/download stream
const getSharedFileContent = async (req, res) => {
    try {
        const { fileId } = req.params;
        const userId = req.user._id || req.user.id;
        const forceDownload = req.query.download === '1';

        if (!mongoose.Types.ObjectId.isValid(fileId)) {
            return res.status(400).json({ success: false, message: 'Invalid file ID' });
        }

        const file = await SharedFile.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: 'Shared file not found' });
        }

        const access = await checkProjectAccess(file.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        if (file.storageProvider === 'cloudinary') {
            return res.redirect(file.url);
        }

        const safeBase = path.basename(file.localFileName || '');
        const fullPath = path.join(LOCAL_UPLOAD_DIR, safeBase);
        if (!safeBase || !fs.existsSync(fullPath)) {
            return res.status(404).json({ success: false, message: 'File binary not found on server' });
        }

        const ext = path.extname(file.name || '').toLowerCase();
        const inlineAllowed = !forceDownload && (file.category === 'image' || file.category === 'pdf');
        const disposition = inlineAllowed ? 'inline' : 'attachment';
        const asciiFallbackName = (file.name || 'file').replace(/[^\x20-\x7E]|["\\]/g, '_');
        const encodedUtf8Name = encodeURIComponent(file.name || 'file');

        res.setHeader('Content-Type', getSafeContentType(ext, file.mimeType));
        res.setHeader(
            'Content-Disposition',
            `${disposition}; filename="${asciiFallbackName}"; filename*=UTF-8''${encodedUtf8Name}`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

        return res.sendFile(fullPath);
    } catch (error) {
        console.error('Error in getSharedFileContent:', error);
        return res.status(500).json({ success: false, message: 'Failed to load shared file' });
    }
};

// 4. DELETE /api/shared-files/:fileId — Delete shared file (owner, admin, or uploader)
const deleteSharedFile = async (req, res) => {
    try {
        const { fileId } = req.params;
        const userId = req.user._id || req.user.id;

        if (!mongoose.Types.ObjectId.isValid(fileId)) {
            return res.status(400).json({ success: false, message: 'Invalid file ID' });
        }

        const file = await SharedFile.findById(fileId);
        if (!file) {
            return res.status(404).json({ success: false, message: 'Shared file not found' });
        }

        const access = await checkProjectAccess(file.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const uid = userId.toString();
        const isUploader = file.uploadedBy && file.uploadedBy.toString() === uid;
        const isAdmin = access.project.members?.some(
            (m) => (m.user?._id || m.user || '').toString() === uid && m.role === 'admin'
        );

        if (!access.isOwner && !isAdmin && !isUploader) {
            return res.status(403).json({
                success: false,
                message: 'Only project owner, admin, or file uploader can delete this file'
            });
        }

        await removeStoredAsset(file);
        await SharedFile.findByIdAndDelete(fileId);

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${file.project.toString()}`).emit('shared_file_deleted', { fileId });
        }

        return res.status(200).json({
            success: true,
            message: 'Shared file deleted',
            fileId
        });
    } catch (error) {
        console.error('Error in deleteSharedFile:', error);
        return res.status(500).json({ success: false, message: 'Failed to delete shared file' });
    }
};

module.exports = {
    getSharedFiles,
    uploadSharedFile,
    getSharedFileContent,
    deleteSharedFile,
    cleanupProjectSharedFiles
};
