const mongoose = require('mongoose');
const Message = require('../models/chat/message.model');
const ProjectModal = require('../models/dashboard/Project.modal');
const { checkProjectAccess } = require('../utils/projectAccess');
const { publishActivityEvent } = require('../kafka/producer');

const MAX_MESSAGE_LENGTH = 2000;
const SAFE_HTTP_URL_REGEX = /^https?:\/\/.+/i;

const sanitizeAttachment = (raw) => {
    if (!raw || typeof raw !== 'object') return null;

    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 150) : '';
    const type = typeof raw.type === 'string' ? raw.type.trim().slice(0, 100) : '';

    if (!url && !name) return null;
    if (url && !SAFE_HTTP_URL_REGEX.test(url)) {
        return { error: 'Attachment URL must start with http:// or https://' };
    }
    if (url.length > 1000) {
        return { error: 'Attachment URL is too long' };
    }

    return { url, name, type };
};

// Shared message creation & broadcast logic used by both REST and Socket.io
const saveAndBroadcastMessage = async ({ projectId, userId, content, fileAttachment, io }) => {
    const cleanContent = typeof content === 'string'
        ? content.replace(/\0/g, '').trim()
        : '';

    if (cleanContent.length > MAX_MESSAGE_LENGTH) {
        return { status: 400, error: `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters` };
    }

    const attachment = sanitizeAttachment(fileAttachment);
    if (attachment?.error) {
        return { status: 400, error: attachment.error };
    }

    if (!cleanContent && (!attachment || !attachment.url)) {
        return { status: 400, error: 'Message content or valid attachment is required' };
    }

    const access = await checkProjectAccess(projectId, userId);
    if (access.notFound) {
        return { status: 404, error: 'Project not found' };
    }
    if (!access.allowed) {
        return { status: 403, error: 'Access denied. You are not a member of this project.' };
    }

    const created = await Message.create({
        project: projectId,
        sender: userId,
        content: cleanContent,
        fileAttachment: attachment || { url: '', name: '', type: '' }
    });

    await created.populate({
        path: 'sender',
        select: '_id name avatar'
    });

    await ProjectModal.findByIdAndUpdate(projectId, { lastActivity: Date.now() });

    if (io) {
        io.to(`project_${projectId.toString()}`).emit('new_message', created);
    }

    // Detect @mentions among project teammates and publish Kafka/event notification
    if (cleanContent.includes('@')) {
        try {
            const populatedProject = await ProjectModal.findById(projectId)
                .populate({ path: 'owner', select: '_id name email' })
                .populate({ path: 'members.user', select: '_id name email' });
            if (populatedProject) {
                const lower = cleanContent.toLowerCase();
                const candidates = [populatedProject.owner, ...(populatedProject.members || []).map((m) => m.user)];
                const mentionedIds = new Set();
                candidates.forEach((u) => {
                    if (!u?._id) return;
                    const firstHandle = (u.name || '').trim().split(/\s+/)[0].toLowerCase();
                    const fullHandle = (u.name || '').trim().toLowerCase();
                    if ((firstHandle && lower.includes(`@${firstHandle}`)) || (fullHandle && lower.includes(`@${fullHandle}`))) {
                        mentionedIds.add(u._id.toString());
                    }
                });
                if (mentionedIds.size > 0) {
                    publishActivityEvent('chat.mention', {
                        projectId: projectId.toString(),
                        actorId: userId.toString(),
                        actorName: created.sender?.name || 'A teammate',
                        snippet: cleanContent,
                        mentionedUserIds: Array.from(mentionedIds)
                    });
                }
            }
        } catch {
            // Do not fail message send if mention parsing errors
        }
    }

    return { status: 201, message: created };
};

// 1. GET /api/projects/:id/messages — Load paginated chat history
const getProjectMessages = async (req, res) => {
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

        const rawLimit = Number(req.query.limit);
        const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;

        const query = { project: projectId };
        if (typeof req.query.before === 'string' && req.query.before.trim()) {
            const beforeDate = new Date(req.query.before);
            if (!Number.isNaN(beforeDate.getTime())) {
                query.createdAt = { $lt: beforeDate };
            }
        }

        const docs = await Message.find(query)
            .sort({ createdAt: -1 })
            .limit(limit + 1)
            .populate({
                path: 'sender',
                select: '_id name avatar'
            });

        const hasMore = docs.length > limit;
        const messages = (hasMore ? docs.slice(0, limit) : docs).reverse();

        return res.status(200).json({
            success: true,
            messages,
            hasMore
        });
    } catch (error) {
        console.error('Error in getProjectMessages:', error);
        return res.status(500).json({ success: false, message: 'Failed to load messages' });
    }
};

// 2. POST /api/projects/:id/messages — Send message via REST
const createMessage = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;
        const { content, fileAttachment } = req.body || {};

        const result = await saveAndBroadcastMessage({
            projectId,
            userId,
            content,
            fileAttachment,
            io: req.app.get('io')
        });

        if (result.error) {
            return res.status(result.status).json({ success: false, message: result.error });
        }

        return res.status(201).json({
            success: true,
            message: result.message
        });
    } catch (error) {
        console.error('Error in createMessage:', error);
        return res.status(500).json({ success: false, message: 'Failed to send message' });
    }
};

// 3. DELETE /api/projects/:id/messages/:messageId — Delete own message (or owner moderation)
const deleteMessage = async (req, res) => {
    try {
        const { id: projectId, messageId } = req.params;
        const userId = req.user._id || req.user.id;

        if (!mongoose.Types.ObjectId.isValid(messageId)) {
            return res.status(400).json({ success: false, message: 'Invalid message ID' });
        }

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const msg = await Message.findOne({ _id: messageId, project: projectId });
        if (!msg) {
            return res.status(404).json({ success: false, message: 'Message not found' });
        }

        const isSender = msg.sender && msg.sender.toString() === userId.toString();
        if (!isSender && !access.isOwner) {
            return res.status(403).json({
                success: false,
                message: 'You can only delete your own messages'
            });
        }

        await Message.findByIdAndDelete(messageId);

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('message_deleted', {
                projectId,
                messageId
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Message deleted',
            messageId
        });
    } catch (error) {
        console.error('Error in deleteMessage:', error);
        return res.status(500).json({ success: false, message: 'Failed to delete message' });
    }
};

module.exports = {
    saveAndBroadcastMessage,
    getProjectMessages,
    createMessage,
    deleteMessage
};
