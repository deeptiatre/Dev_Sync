const { saveAndBroadcastMessage } = require('../controllers/chat.controller');
const { checkProjectAccess } = require('../utils/projectAccess');

const BURST_WINDOW_MS = 10 * 1000;
const BURST_MAX_MESSAGES = 20;

const setupChat = (io) => {
    io.on('connection', (socket) => {
        let burstWindowStart = Date.now();
        let burstCount = 0;

        // Real-time message send with membership verification, rate limit, and ack
        socket.on('send_message', async ({ projectId, content, fileAttachment } = {}, ack) => {
            const reply = (payload) => {
                if (typeof ack === 'function') ack(payload);
            };

            try {
                if (!projectId) {
                    return reply({ success: false, message: 'Project ID is required' });
                }

                const targetProjectId = projectId.toString();
                const roomName = `project_${targetProjectId}`;

                // Ensure socket is inside the project room or verify membership
                if (!socket.rooms.has(roomName)) {
                    const access = await checkProjectAccess(targetProjectId, socket.user._id);
                    if (!access.allowed) {
                        return reply({ success: false, message: 'Access denied' });
                    }
                    socket.join(roomName);
                }

                // Per-socket burst spam protection
                const now = Date.now();
                if (now - burstWindowStart > BURST_WINDOW_MS) {
                    burstWindowStart = now;
                    burstCount = 1;
                } else {
                    burstCount += 1;
                    if (burstCount > BURST_MAX_MESSAGES) {
                        return reply({
                            success: false,
                            message: 'You are sending messages too fast. Please wait a few seconds.'
                        });
                    }
                }

                const result = await saveAndBroadcastMessage({
                    projectId: targetProjectId,
                    userId: socket.user._id,
                    content,
                    fileAttachment,
                    io
                });

                if (result.error) {
                    return reply({ success: false, message: result.error });
                }

                return reply({ success: true, message: result.message });
            } catch (err) {
                console.error('Socket send_message error:', err);
                return reply({ success: false, message: 'Failed to send message' });
            }
        });

        // Typing indicator scoped strictly to current project room
        socket.on('chat_typing', ({ projectId, isTyping } = {}) => {
            if (!projectId) return;
            const roomName = `project_${projectId.toString()}`;
            if (!socket.rooms.has(roomName)) return;

            socket.to(roomName).emit('chat_user_typing', {
                socketId: socket.id,
                user: {
                    _id: socket.user._id,
                    name: socket.user.name
                },
                isTyping: Boolean(isTyping)
            });
        });
    });
};

module.exports = { setupChat };
