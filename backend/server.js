require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const connectdb = require('./src/configs/db.js');
const authRouter = require('./src/routes/auth.routes.js');
const projectRoute = require('./src/routes/dashboard/dashboard.routes.js');
const fileRouter = require('./src/routes/file.routes.js');
const executeRouter = require('./src/routes/execute.routes.js');
const sharedFileRouter = require('./src/routes/sharedFile.routes.js');
const todoRouter = require('./src/routes/todo.routes.js');
const notificationRouter = require('./src/routes/notification.routes.js');
const inviteRouter = require('./src/routes/invite.routes.js');
const { initializeSocket } = require('./src/sockets');
const { createCorsOriginValidator } = require('./src/utils/corsOrigins');

// Security Check: Enforce minimum entropy for JWT_SECRET
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    console.warn("⚠️ [SECURITY WARNING]: JWT_SECRET is weak or missing! Secrets should be at least 32 characters long.");
}

const app = express();
app.set('trust proxy', 1);

// Whitelist of allowed origins including FRONTEND_URL (Strict CORS Policy)
app.use(cors({
    origin: createCorsOriginValidator('CORS policy violation'),
    credentials: true, // Allow first-party / local cookies for whitelisted origins
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

// Basic Security Headers
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
});

connectdb();

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// API Routes
app.use("/api/auth", authRouter);
app.use("/api/projects", projectRoute);
app.use("/api/files", fileRouter);
app.use("/api/shared-files", sharedFileRouter);
app.use("/api/todos", todoRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/invites", inviteRouter);
app.use("/api", executeRouter);

// Health check endpoint
app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Global Error Handler
app.use((err, req, res, next) => {
    if (err.message && err.message.includes('CORS policy violation')) {
        return res.status(403).json({
            success: false,
            message: "Access blocked by CORS security policy"
        });
    }

    console.error("Unhandled error:", err);
    res.status(500).json({
        success: false,
        message: "Internal server error"
    });
});

const port = process.env.PORT || 5000;
const server = http.createServer(app);
const io = initializeSocket(server);
app.set('io', io);

server.listen(port, () => {
    console.log(`Server started on port ${port}`);
});
