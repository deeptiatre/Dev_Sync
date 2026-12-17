const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/auth/user.model');
const tokenBlacklist = require('../utils/tokenBlacklist');
const { setupCollaboration } = require('./collaboration');
const { setupChat } = require('./chat');
const { startNotificationPipeline } = require('../kafka/consumer');
const { createCorsOriginValidator } = require('../utils/corsOrigins');

// Parse HTTP Cookie header cleanly without extra dependencies
const parseCookies = (cookieHeader = '') => {
    const cookies = {};
    if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;

    cookieHeader.split(';').forEach((pair) => {
        const idx = pair.indexOf('=');
        if (idx === -1) return;
        const key = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        if (key) {
            try {
                cookies[key] = decodeURIComponent(val);
            } catch {
                cookies[key] = val;
            }
        }
    });
    return cookies;
};

const initializeSocket = (httpServer) => {
    const io = new Server(httpServer, {
        cors: {
            origin: createCorsOriginValidator('Socket CORS policy violation'),
            methods: ['GET', 'POST'],
            credentials: true
        },
        pingTimeout: 20000,
        pingInterval: 10000
    });

    // Authenticate every WebSocket connection via handshake auth.token (primary) or cookie fallback
    io.use(async (socket, next) => {
        try {
            let token = typeof socket.handshake.auth?.token === 'string'
                ? socket.handshake.auth.token.trim()
                : '';

            if (!token) {
                const cookies = parseCookies(socket.handshake.headers?.cookie);
                token = typeof cookies.token === 'string' ? cookies.token.trim() : '';
            }

            if (!token || token.length > 2048) {
                return next(new Error('Authentication required'));
            }

            if (tokenBlacklist.isBlacklisted(token)) {
                return next(new Error('Session revoked'));
            }

            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const userId = decoded._id || decoded.id;
            const user = await User.findById(userId).select('_id name email avatar');

            if (!user) {
                return next(new Error('User not found'));
            }

            socket.user = {
                _id: user._id.toString(),
                id: user._id.toString(),
                name: user.name,
                avatar: user.avatar
            };

            next();
        } catch (err) {
            next(new Error('Invalid or expired session'));
        }
    });

    // Join personal notification room for every authenticated connection
    io.on('connection', (socket) => {
        if (socket.user?._id) {
            socket.join(`user_${socket.user._id}`);
        }
    });

    // Mount Feature 3 (Collaboration), Feature 6 (Team Chat) & Feature 9 (Notifications)
    setupCollaboration(io);
    setupChat(io);
    startNotificationPipeline(io);

    console.log('Real-Time Collaboration Socket Server initialized');

    return io;
};

module.exports = { initializeSocket };
