const crypto = require('crypto');
const mongoose = require('mongoose');
const Notification = require('../models/notifications/notification.model');
const Invite = require('../models/notifications/invite.model');
const ProjectModal = require('../models/dashboard/Project.modal');
const User = require('../models/auth/user.model');
const { checkProjectAccess } = require('../utils/projectAccess');
const {
    getCachedNotifications,
    warmNotificationCache,
    invalidateNotificationCache,
    setInviteCache,
    deleteInviteCache
} = require('../configs/redis');
const { sendInviteEmail } = require('../utils/mailer');
const { publishActivityEvent } = require('../kafka/producer');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITE_TTL_SECONDS = 24 * 60 * 60; // 24 hours

const hashToken = (rawToken) =>
    crypto.createHash('sha256').update(rawToken).digest('hex');

// 1. GET /api/notifications — Get current user's notifications & unread count
const getNotifications = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;

        // Check fast Redis/memory cache first, fallback to MongoDB and warm cache
        let notifications = await getCachedNotifications(userId);
        if (!notifications) {
            notifications = await Notification.find({ user: userId })
                .sort({ createdAt: -1 })
                .limit(50)
                .populate({ path: 'actor', select: '_id name avatar' })
                .populate({ path: 'project', select: '_id name' })
                .lean();
            await warmNotificationCache(userId, notifications);
        }

        const unreadCount = await Notification.countDocuments({
            user: userId,
            isRead: false
        });

        return res.status(200).json({
            success: true,
            notifications,
            unreadCount
        });
    } catch (error) {
        console.error('Error in getNotifications:', error);
        return res.status(500).json({ success: false, message: 'Failed to retrieve notifications' });
    }
};

// 2. PUT /api/notifications/read-all — Mark all user's notifications as read
const markAllNotificationsRead = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;

        await Notification.updateMany(
            { user: userId, isRead: false },
            { $set: { isRead: true } }
        );
        await invalidateNotificationCache(userId);

        return res.status(200).json({
            success: true,
            message: 'All notifications marked as read'
        });
    } catch (error) {
        console.error('Error in markAllNotificationsRead:', error);
        return res.status(500).json({ success: false, message: 'Failed to mark notifications read' });
    }
};

// 3. PUT /api/notifications/:id/read — Mark a single notification as read (ownership enforced)
const markNotificationRead = async (req, res) => {
    try {
        const notifId = req.params.id;
        const userId = req.user._id || req.user.id;

        if (!mongoose.Types.ObjectId.isValid(notifId)) {
            return res.status(400).json({ success: false, message: 'Invalid notification ID' });
        }

        const updated = await Notification.findOneAndUpdate(
            { _id: notifId, user: userId },
            { $set: { isRead: true } },
            { returnDocument: 'after' }
        );

        if (!updated) {
            return res.status(404).json({ success: false, message: 'Notification not found' });
        }

        await invalidateNotificationCache(userId);

        return res.status(200).json({
            success: true,
            notification: updated
        });
    } catch (error) {
        console.error('Error in markNotificationRead:', error);
        return res.status(500).json({ success: false, message: 'Failed to update notification' });
    }
};

// 4. POST /api/projects/:id/invite — Generate one-time 24h project invite & send via Nodemailer
const createProjectInvite = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;
        const { email, role = 'member' } = req.body || {};

        if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim().toLowerCase())) {
            return res.status(400).json({ success: false, message: 'Please provide a valid email address' });
        }

        const targetEmail = email.trim().toLowerCase();
        const targetRole = role === 'admin' ? 'admin' : 'member';

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const uid = userId.toString();
        const isAdmin = access.project.members?.some(
            (m) => (m.user?._id || m.user || '').toString() === uid && m.role === 'admin'
        );

        if (!access.isOwner && !isAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Only project owner or admin can invite teammates'
            });
        }

        const inviter = await User.findById(userId).select('name email');
        if (inviter?.email?.toLowerCase() === targetEmail) {
            return res.status(400).json({ success: false, message: 'You cannot invite yourself' });
        }

        const existingUser = await User.findOne({ email: targetEmail }).select('_id name email');
        if (existingUser) {
            const eid = existingUser._id.toString();
            const alreadyMember =
                access.project.owner?.toString() === eid ||
                access.project.members?.some((m) => (m.user?._id || m.user || '').toString() === eid);
            if (alreadyMember) {
                return res.status(409).json({
                    success: false,
                    message: 'This user is already a member of the project'
                });
            }
        }

        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashToken(rawToken);
        const expiresAt = new Date(Date.now() + INVITE_TTL_SECONDS * 1000);

        await Invite.create({
            tokenHash,
            project: projectId,
            invitedBy: userId,
            email: targetEmail,
            role: targetRole,
            expiresAt
        });

        await setInviteCache(tokenHash, {
            projectId,
            email: targetEmail,
            role: targetRole
        }, INVITE_TTL_SECONDS);

        const frontendOrigin = process.env.FRONTEND_URL || 'http://localhost:5173';
        const inviteUrl = `${frontendOrigin}/invite?token=${rawToken}`;

        let mailResult = { sent: false, mode: 'local-preview' };
        try {
            mailResult = await sendInviteEmail({
                toEmail: targetEmail,
                inviterName: inviter?.name,
                projectName: access.project.name,
                inviteUrl
            });
        } catch (mailErr) {
            console.warn('Nodemailer sendInviteEmail warning:', mailErr.message);
        }

        if (existingUser) {
            await publishActivityEvent('project.invite', {
                projectId,
                actorId: userId,
                actorName: inviter?.name || 'Project Owner',
                projectName: access.project.name,
                inviteeUserId: existingUser._id.toString(),
                actionUrl: `/invite?token=${rawToken}`
            });
        }

        return res.status(201).json({
            success: true,
            message: mailResult.sent
                ? `Invitation email sent to ${targetEmail}`
                : `One-time invite link generated for ${targetEmail}`,
            inviteUrl,
            emailSent: mailResult.sent
        });
    } catch (error) {
        console.error('Error in createProjectInvite:', error);
        return res.status(500).json({ success: false, message: 'Failed to create project invite' });
    }
};

// Shared helper to verify email match, atomically claim invite, and add user to project
const claimInviteAndJoin = async (invite, userId) => {
    const currentUser = await User.findById(userId).select('email');
    if (!currentUser || currentUser.email.toLowerCase() !== invite.email.toLowerCase()) {
        return {
            status: 403,
            error: 'This invitation was issued for a different email address'
        };
    }

    const project = await ProjectModal.findById(invite.project);
    if (!project) {
        return { status: 404, error: 'Project no longer exists' };
    }

    const uid = userId.toString();
    const isAlreadyMember =
        project.owner?.toString() === uid ||
        project.members?.some((m) => (m.user?._id || m.user || '').toString() === uid);

    // If this invite was already claimed earlier and the invited user is already a member, allow smooth redirect
    if (invite.used) {
        if (isAlreadyMember) {
            return {
                status: 200,
                message: `Joined project "${project.name}"!`,
                projectId: project._id
            };
        }
        return { status: 409, error: 'This invite has already been used' };
    }

    // Atomic single-use claim to prevent concurrent double-accept race conditions
    const claimed = await Invite.findOneAndUpdate(
        { _id: invite._id, used: false, expiresAt: { $gt: new Date() } },
        { $set: { used: true } },
        { returnDocument: 'after' }
    );

    if (!claimed) {
        if (isAlreadyMember) {
            return {
                status: 200,
                message: `Joined project "${project.name}"!`,
                projectId: project._id
            };
        }
        return { status: 409, error: 'This invite has already been used or expired' };
    }

    await deleteInviteCache(invite.tokenHash);

    if (!isAlreadyMember) {
        project.members.push({
            user: userId,
            role: invite.role || 'member',
            joinedAt: Date.now()
        });
        project.lastActivity = Date.now();
        await project.save();
    }

    return {
        status: 200,
        message: `Joined project "${project.name}"!`,
        projectId: project._id
    };
};

// 5. POST /api/invites/accept — Accept one-time project invite by token
const acceptProjectInvite = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;
        const { token } = req.body || {};

        if (!token || typeof token !== 'string' || token.length > 256) {
            return res.status(400).json({ success: false, message: 'Valid invite token is required' });
        }

        const tokenHash = hashToken(token.trim());
        const invite = await Invite.findOne({
            tokenHash,
            expiresAt: { $gt: new Date() }
        });

        if (!invite) {
            return res.status(404).json({
                success: false,
                message: 'Invite link is invalid or has expired'
            });
        }

        const result = await claimInviteAndJoin(invite, userId);
        if (result.error) {
            return res.status(result.status).json({ success: false, message: result.error });
        }

        return res.status(200).json({
            success: true,
            message: result.message,
            projectId: result.projectId
        });
    } catch (error) {
        console.error('Error in acceptProjectInvite:', error);
        return res.status(500).json({ success: false, message: 'Failed to accept invitation' });
    }
};

// 6. POST /api/invites/accept-project — Accept active invite directly from notification bell
const acceptProjectInviteByProject = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;
        const { projectId } = req.body || {};

        if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
            return res.status(400).json({ success: false, message: 'Valid project ID is required' });
        }

        const currentUser = await User.findById(userId).select('email');
        if (!currentUser?.email) {
            return res.status(401).json({ success: false, message: 'User not found' });
        }

        // Check if user is already a member first
        const project = await ProjectModal.findById(projectId).select('name owner members');
        if (!project) {
            return res.status(404).json({ success: false, message: 'Project no longer exists' });
        }

        const uid = userId.toString();
        const isAlreadyMember =
            project.owner?.toString() === uid ||
            project.members?.some((m) => (m.user?._id || m.user || '').toString() === uid);

        if (isAlreadyMember) {
            return res.status(200).json({
                success: true,
                message: `Opening "${project.name}"`,
                projectId: project._id
            });
        }

        const invite = await Invite.findOne({
            project: projectId,
            email: currentUser.email.toLowerCase(),
            used: false,
            expiresAt: { $gt: new Date() }
        }).sort({ createdAt: -1 });

        if (!invite) {
            return res.status(403).json({
                success: false,
                message: 'No active invitation found for your account on this project'
            });
        }

        const result = await claimInviteAndJoin(invite, userId);
        if (result.error) {
            return res.status(result.status).json({ success: false, message: result.error });
        }

        return res.status(200).json({
            success: true,
            message: result.message,
            projectId: result.projectId
        });
    } catch (error) {
        console.error('Error in acceptProjectInviteByProject:', error);
        return res.status(500).json({ success: false, message: 'Failed to join project' });
    }
};

module.exports = {
    getNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    createProjectInvite,
    acceptProjectInvite,
    acceptProjectInviteByProject
};
