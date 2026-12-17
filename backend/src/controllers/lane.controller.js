const mongoose = require('mongoose');
const ProjectModal = require('../models/dashboard/Project.modal');
const File = require('../models/editor/file.model');
const { checkProjectAccess } = require('../utils/projectAccess');
const {
    destroyFileDoc,
    getLiveDocContent,
    syncFileDocContent
} = require('../sockets/collaboration');

const MAX_LANES_PER_PROJECT = 20;
const VALID_LANE_NAME_REGEX = /^[a-zA-Z0-9 _\-\.]+$/;

const validateLaneName = (name) => {
    if (!name || typeof name !== 'string') return 'Lane name is required';
    const trimmed = name.trim();
    if (trimmed.length < 2) return 'Lane name must be at least 2 characters long';
    if (trimmed.length > 40) return 'Lane name cannot exceed 40 characters';
    if (!VALID_LANE_NAME_REGEX.test(trimmed)) {
        return 'Lane name can only contain letters, numbers, spaces, hyphens, underscores, and dots';
    }
    return null;
};

// Build MongoDB filter matching all files in a lane (includes legacy docs without lane for 'main')
const buildLaneFileFilter = (projectId, laneKey = 'main') => {
    if (!laneKey || laneKey === 'main') {
        return {
            project: projectId,
            $or: [{ lane: 'main' }, { lane: { $exists: false } }, { lane: null }]
        };
    }
    return { project: projectId, lane: laneKey };
};

// Ensure default "Main" lane exists on project (handles existing projects seamlessly)
const ensureMainLane = async (project) => {
    if (!Array.isArray(project.lanes)) {
        project.lanes = [];
    }
    const hasMain = project.lanes.some((l) => l.isDefault || l.key === 'main');
    if (!hasMain) {
        project.lanes.unshift({
            name: 'Main',
            key: 'main',
            isDefault: true,
            createdBy: project.owner,
            createdAt: project.createdAt || new Date()
        });
        await project.save();
    }
    return project;
};

// Resolve a lane subdocument by its key ('main') or MongoDB _id
const findProjectLane = (project, laneIdOrKey) => {
    if (!laneIdOrKey || laneIdOrKey === 'main') {
        return project.lanes.find((l) => l.isDefault || l.key === 'main') || null;
    }
    const target = laneIdOrKey.toString();
    return project.lanes.find(
        (l) => l._id?.toString() === target || l.key === target
    ) || null;
};

// 1. GET /api/projects/:id/lanes — List all lanes with per-lane file counts
const getProjectLanes = async (req, res) => {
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

        await ensureMainLane(access.project);
        await access.project.populate({
            path: 'lanes.createdBy',
            select: '_id name avatar'
        });

        // Compute file counts per lane in a single aggregation query
        const counts = await File.aggregate([
            { $match: { project: new mongoose.Types.ObjectId(projectId) } },
            { $group: { _id: { $ifNull: ['$lane', 'main'] }, count: { $sum: 1 } } }
        ]);
        const countMap = {};
        counts.forEach((c) => {
            countMap[c._id || 'main'] = c.count;
        });

        const lanes = access.project.lanes.map((lane) => ({
            _id: lane._id,
            name: lane.name,
            key: lane.key,
            isDefault: lane.isDefault,
            createdBy: lane.createdBy,
            createdAt: lane.createdAt,
            fileCount: countMap[lane.key] || 0
        }));

        return res.status(200).json({
            success: true,
            lanes
        });
    } catch (error) {
        console.error('Error in getProjectLanes:', error);
        return res.status(500).json({ success: false, message: 'Failed to retrieve lanes' });
    }
};

// 2. POST /api/projects/:id/lanes — Create a new isolated Feature Lane
const createLane = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;
        const { name, sourceLaneKey = 'main', startEmpty = false } = req.body || {};
        const safeSourceKey = typeof sourceLaneKey === 'string' && sourceLaneKey.trim() ? sourceLaneKey.trim() : 'main';
        const shouldStartEmpty = Boolean(startEmpty);

        const validationErr = validateLaneName(name);
        if (validationErr) {
            return res.status(400).json({ success: false, message: validationErr });
        }

        const trimmedName = name.trim();

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const project = await ensureMainLane(access.project);

        if (project.lanes.length >= MAX_LANES_PER_PROJECT) {
            return res.status(400).json({
                success: false,
                message: `Maximum limit of ${MAX_LANES_PER_PROJECT} feature lanes reached`
            });
        }

        const duplicate = project.lanes.some(
            (l) => l.name.toLowerCase() === trimmedName.toLowerCase()
        );
        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: `A lane named "${trimmedName}" already exists`
            });
        }

        await File.ensureLaneIndexes();

        const laneObjectId = new mongoose.Types.ObjectId();
        const laneKey = laneObjectId.toString();

        // Clone source lane files into the new isolated lane unless startEmpty is requested
        if (!shouldStartEmpty) {
            const sourceLane = findProjectLane(project, safeSourceKey);
            if (!sourceLane) {
                return res.status(404).json({ success: false, message: 'Source lane not found' });
            }

            const sourceFiles = await File.find(buildLaneFileFilter(projectId, sourceLane.key));
            if (sourceFiles.length > 0) {
                const clonedDocs = sourceFiles.map((f) => ({
                    project: projectId,
                    lane: laneKey,
                    name: f.name,
                    path: f.path || `/${f.name}`,
                    language: f.language,
                    content: getLiveDocContent(f._id) ?? f.content ?? '',
                    uploadedBy: userId
                }));
                await File.insertMany(clonedDocs);
            }
        }

        project.lanes.push({
            _id: laneObjectId,
            name: trimmedName,
            key: laneKey,
            isDefault: false,
            createdBy: userId,
            createdAt: new Date()
        });
        project.lastActivity = Date.now();
        await project.save();

        await project.populate({
            path: 'lanes.createdBy',
            select: '_id name avatar'
        });

        const createdLane = project.lanes.find((l) => l.key === laneKey);
        const fileCount = await File.countDocuments(buildLaneFileFilter(projectId, laneKey));
        const formattedLane = {
            _id: createdLane._id,
            name: createdLane.name,
            key: createdLane.key,
            isDefault: createdLane.isDefault,
            createdBy: createdLane.createdBy,
            createdAt: createdLane.createdAt,
            fileCount
        };

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('lane_created', { lane: formattedLane });
        }

        return res.status(201).json({
            success: true,
            message: `Lane "${trimmedName}" created`,
            lane: formattedLane
        });
    } catch (error) {
        console.error('Error in createLane:', error);
        return res.status(500).json({ success: false, message: 'Failed to create feature lane' });
    }
};

// 3. PUT /api/projects/:id/lanes/:laneId — Switch active lane & return its isolated files
const switchLane = async (req, res) => {
    try {
        const { id: projectId, laneId } = req.params;
        const userId = req.user._id || req.user.id;

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const project = await ensureMainLane(access.project);
        const targetLane = findProjectLane(project, laneId);
        if (!targetLane) {
            return res.status(404).json({ success: false, message: 'Feature lane not found' });
        }

        const files = await File.find(buildLaneFileFilter(projectId, targetLane.key)).sort({ createdAt: 1 });

        return res.status(200).json({
            success: true,
            lane: targetLane,
            files
        });
    } catch (error) {
        console.error('Error in switchLane:', error);
        return res.status(500).json({ success: false, message: 'Failed to switch feature lane' });
    }
};

// 4. POST /api/projects/:id/lanes/:laneId/merge — Merge custom lane files into Main lane
const mergeLaneToMain = async (req, res) => {
    try {
        const { id: projectId, laneId } = req.params;
        const userId = req.user._id || req.user.id;

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const project = await ensureMainLane(access.project);
        const sourceLane = findProjectLane(project, laneId);
        if (!sourceLane) {
            return res.status(404).json({ success: false, message: 'Feature lane not found' });
        }
        if (sourceLane.isDefault || sourceLane.key === 'main') {
            return res.status(400).json({ success: false, message: 'Main lane cannot be merged into itself' });
        }

        const isCreator = sourceLane.createdBy && sourceLane.createdBy.toString() === userId.toString();
        if (!access.isOwner && !isCreator) {
            return res.status(403).json({
                success: false,
                message: 'Only the project owner or lane creator can merge this lane into Main'
            });
        }

        await File.ensureLaneIndexes();

        const sourceFiles = await File.find(buildLaneFileFilter(projectId, sourceLane.key));
        const mainFiles = await File.find(buildLaneFileFilter(projectId, 'main'));
        const mainByPath = new Map(mainFiles.map((f) => [f.path || `/${f.name}`, f]));

        const io = req.app.get('io');
        let mergedCount = 0;

        for (const src of sourceFiles) {
            const filePath = src.path || `/${src.name}`;
            const latestContent = getLiveDocContent(src._id) ?? src.content ?? '';
            const existingMain = mainByPath.get(filePath);

            if (existingMain) {
                existingMain.content = latestContent;
                existingMain.lane = 'main';
                existingMain.uploadedBy = userId;
                await existingMain.save();

                if (io) {
                    syncFileDocContent(io, projectId, existingMain._id, latestContent);
                }
            } else {
                const createdMain = await File.create({
                    project: projectId,
                    lane: 'main',
                    name: src.name,
                    path: filePath,
                    language: src.language,
                    content: latestContent,
                    uploadedBy: userId
                });
                if (io) {
                    io.to(`project_${projectId}`).emit('file_created', {
                        file: createdMain,
                        lane: 'main'
                    });
                }
            }
            mergedCount += 1;
        }

        project.lastActivity = Date.now();
        await project.save();

        if (io) {
            io.to(`project_${projectId}`).emit('lane_merged', {
                projectId,
                sourceLaneKey: sourceLane.key,
                sourceLaneName: sourceLane.name,
                mergedCount
            });
        }

        return res.status(200).json({
            success: true,
            message: `Merged ${mergedCount} file(s) from "${sourceLane.name}" into Main`,
            mergedCount
        });
    } catch (error) {
        console.error('Error in mergeLaneToMain:', error);
        return res.status(500).json({ success: false, message: 'Failed to merge feature lane' });
    }
};

// 5. DELETE /api/projects/:id/lanes/:laneId — Delete custom lane and its isolated files
const deleteLane = async (req, res) => {
    try {
        const { id: projectId, laneId } = req.params;
        const userId = req.user._id || req.user.id;

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const project = await ensureMainLane(access.project);
        const targetLane = findProjectLane(project, laneId);
        if (!targetLane) {
            return res.status(404).json({ success: false, message: 'Feature lane not found' });
        }

        if (targetLane.isDefault || targetLane.key === 'main') {
            return res.status(400).json({ success: false, message: 'Cannot delete the default Main lane' });
        }

        const isCreator = targetLane.createdBy && targetLane.createdBy.toString() === userId.toString();
        if (!access.isOwner && !isCreator) {
            return res.status(403).json({
                success: false,
                message: 'Only the project owner or lane creator can delete this lane'
            });
        }

        const laneFiles = await File.find(buildLaneFileFilter(projectId, targetLane.key)).select('_id');
        laneFiles.forEach((f) => destroyFileDoc(f._id));
        await File.deleteMany({ project: projectId, lane: targetLane.key });

        const removedKey = targetLane.key;
        const removedId = targetLane._id?.toString() || removedKey;
        const removedName = targetLane.name;

        project.lanes = project.lanes.filter((l) => l.key !== removedKey);
        project.lastActivity = Date.now();
        await project.save();

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('lane_deleted', {
                projectId,
                laneId: removedId,
                laneKey: removedKey,
                laneName: removedName
            });
        }

        return res.status(200).json({
            success: true,
            message: `Lane "${removedName}" deleted`,
            laneKey: removedKey
        });
    } catch (error) {
        console.error('Error in deleteLane:', error);
        return res.status(500).json({ success: false, message: 'Failed to delete feature lane' });
    }
};

module.exports = {
    buildLaneFileFilter,
    ensureMainLane,
    findProjectLane,
    getProjectLanes,
    createLane,
    switchLane,
    mergeLaneToMain,
    deleteLane
};
