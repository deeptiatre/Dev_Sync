const jwt = require('jsonwebtoken');
const tokenBlacklist = require('../utils/tokenBlacklist');

const authMiddleware = async (req, res, next) => {
    try {
        let token;

        // 1. Check HTTP-only cookies first (secure standard), then Authorization Bearer header
        if (req.cookies && req.cookies.token) {
            token = req.cookies.token;
        } else if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
            token = req.headers.authorization.split(" ")[1];
        }

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Not authenticated. No token provided.",
            });
        }

        // 2. Token Revocation / Blacklist check (Prevents Zombie Sessions after logout)
        if (tokenBlacklist.isBlacklisted(token)) {
            return res.status(401).json({
                success: false,
                message: "Session has been terminated or revoked. Please log in again.",
            });
        }

        // 3. Verify cryptographic signature & expiration
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Attach verified user payload to request
        req.user = {
            _id: decoded._id || decoded.id,
            id: decoded.id || decoded._id,
        };
        req.token = token; // Store token reference for logout revocation

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Not authenticated. Invalid or expired token."
        });
    }
};

module.exports = authMiddleware;
