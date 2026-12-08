const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/auth/user.model');
const tokenBlacklist = require('../utils/tokenBlacklist');
const { setupCollaboration } = require('./collaboration');
const { setupChat } = require('./chat');
const { startNotificationPipeline } = require('../kafka/consumer');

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
    const allowedOrigins = [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:3000',
        'http://127.0.0.1:3000'
    ];

    const io = new Server(httpServer, {
        cors: {
            origin: function (origin, callback) {
                if (!origin) return callback(null, true);
                if (allowedOrigins.indexOf(origin) !== -1) {
                    callback(null, true);
                } else {
                    callback(new Error(`Socket CORS policy violation: Origin '${origin}' is not allowed`));
                }
            },
            methods: ['GET', 'POST'],
            credentials: true
        },
        pingTimeout: 20000,
        pingInterval: 10000
    });

    // Authenticate every WebSocket connection using HTTP-only JWT cookie
    io.use(async (socket, next) => {
        try {
            const cookies = parseCookies(socket.handshake.headers?.cookie);
            let token = cookies.token;

            if (!token && socket.handshake.auth?.token) {
                token = socket.handshake.auth.token;
            }

            if (!token) {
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
