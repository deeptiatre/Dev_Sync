const { Kafka } = require('kafkajs');
const Notification = require('../models/notifications/notification.model');
const ProjectModal = require('../models/dashboard/Project.modal');
const User = require('../models/auth/user.model');
const { pushUserNotification } = require('../configs/redis');
const { sendDigestEmail, isMailerConfigured } = require('../utils/mailer');
const { localEventBus, getKafkaConfig, initProducer } = require('./producer');

let ioInstance = null;
let digestTimer = null;

const NOTIFICATION_TOPICS = [
    'todo.completed',
    'todo.assigned',
    'file.uploaded',
    'chat.mention',
    'project.invite'
];

// Resolve unique project member IDs excluding the actor
const getProjectRecipientIds = async (projectId, excludeUserId) => {
    const project = await ProjectModal.findById(projectId).select('owner members');
    if (!project) return [];

    const recipients = new Set();
    if (project.owner) recipients.add(project.owner.toString());
    (project.members || []).forEach((m) => {
        if (m.user) recipients.add(m.user.toString());
    });

    if (excludeUserId) {
        recipients.delete(excludeUserId.toString());
    }
    return Array.from(recipients);
};

const createAndDeliverNotifications = async ({
    recipientIds,
    projectId,
    actorId,
    type,
    title,
    message,
    actionUrl = ''
}) => {
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) return;

    const docsToInsert = recipientIds.map((uid) => ({
        user: uid,
        project: projectId,
        actor: actorId || null,
        type,
        title,
        message,
        actionUrl
    }));

    const inserted = await Notification.insertMany(docsToInsert);

    await Promise.all(
        inserted.map(async (notif) => {
            await notif.populate([
                { path: 'actor', select: '_id name avatar' },
                { path: 'project', select: '_id name' }
            ]);

            const plainNotif = notif.toObject();
            await pushUserNotification(notif.user, plainNotif);

            if (ioInstance) {
                ioInstance.to(`user_${notif.user.toString()}`).emit('new_notification', plainNotif);
            }
        })
    );
};

const processActivityEvent = async (topic, payload) => {
    try {
        const { projectId, actorId, actorName } = payload || {};
        if (!projectId) return;

        switch (topic) {
            case 'todo.completed': {
                const recipientIds = await getProjectRecipientIds(projectId, actorId);
                await createAndDeliverNotifications({
                    recipientIds,
                    projectId,
                    actorId,
                    type: 'task_update',
                    title: 'Task Completed',
                    message: `${actorName || 'A teammate'} completed "${payload.todoTitle || 'a task'}"`
                });
                break;
            }
            case 'todo.assigned': {
                const targetId = payload.assigneeId?.toString();
                if (!targetId || targetId === actorId?.toString()) return;
                await createAndDeliverNotifications({
                    recipientIds: [targetId],
                    projectId,
                    actorId,
                    type: 'task_update',
                    title: 'Task Assigned to You',
                    message: `${actorName || 'A teammate'} assigned you "${payload.todoTitle || 'a task'}"`
                });
                break;
            }
            case 'file.uploaded': {
                const recipientIds = await getProjectRecipientIds(projectId, actorId);
                await createAndDeliverNotifications({
                    recipientIds,
                    projectId,
                    actorId,
                    type: 'file_upload',
                    title: 'New Shared File',
                    message: `${actorName || 'A teammate'} uploaded "${payload.fileName || 'a file'}"`
                });
                break;
            }
            case 'chat.mention': {
                const mentionedIds = (payload.mentionedUserIds || []).filter(
                    (id) => id && id.toString() !== actorId?.toString()
                );
                await createAndDeliverNotifications({
                    recipientIds: mentionedIds,
                    projectId,
                    actorId,
                    type: 'mention',
                    title: 'Mentioned in Chat',
                    message: `${actorName || 'A teammate'} mentioned you: "${(payload.snippet || '').slice(0, 120)}"`
                });
                break;
            }
            case 'project.invite': {
                const inviteeId = payload.inviteeUserId?.toString();
                if (!inviteeId || inviteeId === actorId?.toString()) return;
                await createAndDeliverNotifications({
                    recipientIds: [inviteeId],
                    projectId,
                    actorId,
                    type: 'invite',
                    title: 'Project Invitation',
                    message: `${actorName || 'Project owner'} invited you to "${payload.projectName || 'a project'}"`,
                    actionUrl: payload.actionUrl || ''
                });
                break;
            }
            default:
                break;
        }
    } catch (err) {
        console.error(`Notification consumer error for topic ${topic}:`, err.message);
    }
};

// Optional Daily Digest Runner (aggregates last 24h unread notifications via Nodemailer)
const runDailyDigestBatch = async () => {
    if (!isMailerConfigured()) return { processed: 0, mode: 'mailer-unconfigured' };

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recent = await Notification.aggregate([
        { $match: { createdAt: { $gte: since }, isRead: false } },
        { $group: { _id: '$user', count: { $sum: 1 }, types: { $push: '$type' } } }
    ]);

    let sentCount = 0;
    for (const entry of recent) {
        const user = await User.findById(entry._id).select('name email');
        if (!user?.email) continue;

        const tasks = entry.types.filter((t) => t === 'task_update').length;
        const files = entry.types.filter((t) => t === 'file_upload').length;
        const mentions = entry.types.filter((t) => t === 'mention').length;

        const summaryText = `In the last 24 hours on DevSync: ${tasks} task update(s), ${files} file upload(s), and ${mentions} mention(s).`;
        await sendDigestEmail({ toEmail: user.email, userName: user.name, summaryText });
        sentCount += 1;
    }

    return { processed: sentCount, mode: 'smtp' };
};

const startNotificationPipeline = async (io) => {
    ioInstance = io;

    // Always attach local event bus consumer
    localEventBus.removeAllListeners('activity_event');
    localEventBus.on('activity_event', ({ topic, payload }) => {
        processActivityEvent(topic, payload);
    });

    await initProducer();

    const cfg = getKafkaConfig();
    if (cfg) {
        try {
            const kafka = new Kafka(cfg);
            const consumer = kafka.consumer({ groupId: process.env.KAFKA_GROUP_ID || 'devsync-notifications' });
            await consumer.connect();
            await consumer.subscribe({ topics: NOTIFICATION_TOPICS, fromBeginning: false });
            await consumer.run({
                eachMessage: async ({ topic, message }) => {
                    try {
                        const payload = JSON.parse(message.value.toString());
                        await processActivityEvent(topic, payload);
                    } catch {
                        // Ignore malformed message
                    }
                }
            });
            console.log('Kafka consumer running for notifications');
        } catch (err) {
            console.warn('Kafka consumer unavailable (local event bus active):', err.message);
        }
    }

    // Optional daily digest cron (every 24h when ENABLE_EMAIL_DIGEST=true)
    if (process.env.ENABLE_EMAIL_DIGEST === 'true' && !digestTimer) {
        digestTimer = setInterval(() => {
            runDailyDigestBatch().catch((err) => console.warn('Digest job error:', err.message));
        }, 24 * 60 * 60 * 1000);
        if (digestTimer.unref) digestTimer.unref();
    }
};

module.exports = {
    startNotificationPipeline,
    runDailyDigestBatch,
    processActivityEvent
};
