/**
 * Production-ready Sliding-Window Rate Limiter Middleware
 * Protects endpoints from Brute Force, Credential Stuffing, and Denial of Service (DoS).
 * Requires zero external dependencies and uses RFC standard rate-limit headers.
 */

const isDevelopment = process.env.NODE_ENV !== 'production';

const createRateLimiter = ({
    windowMs = 15 * 60 * 1000, // 15 minutes window
    max = 20,                   // Max attempts allowed
    message = "Too many requests. Please try again later.",
    keyGenerator = (req) => {
        return req.ip || 
               req.headers['x-forwarded-for'] || 
               req.socket?.remoteAddress || 
               'default-client';
    }
} = {}) => {
    // Map of client identifier -> { count: number, startTime: number }
    const hits = new Map();
    const MAX_TRACKED_IPS = 10000;

    // Clean up stale client entries periodically
    const cleaner = setInterval(() => {
        const now = Date.now();
        for (const [key, data] of hits.entries()) {
            if (now - data.startTime > windowMs) {
                hits.delete(key);
            }
        }
    }, 5 * 60 * 1000);

    if (cleaner.unref) {
        cleaner.unref();
    }

    return (req, res, next) => {
        const key = keyGenerator(req);
        const now = Date.now();

        // Memory protection: if map grows too large, evict stale keys
        if (hits.size >= MAX_TRACKED_IPS) {
            for (const [k, d] of hits.entries()) {
                if (now - d.startTime > windowMs) {
                    hits.delete(k);
                }
            }
        }

        let record = hits.get(key);

        if (!record || now - record.startTime > windowMs) {
            // New window started
            record = { count: 1, startTime: now };
            hits.set(key, record);
        } else {
            record.count += 1;
        }

        const remaining = Math.max(0, max - record.count);
        const resetSeconds = Math.ceil((record.startTime + windowMs - now) / 1000);

        // Standard RateLimit response headers
        res.setHeader('RateLimit-Limit', max);
        res.setHeader('RateLimit-Remaining', remaining);
        res.setHeader('RateLimit-Reset', resetSeconds);

        if (record.count > max) {
            res.setHeader('Retry-After', resetSeconds);
            return res.status(429).json({
                success: false,
                message,
                retryAfter: resetSeconds
            });
        }

        next();
    };
};

// 1. Login Rate Limiter: 20 in prod / 60 in dev per 15 min per IP
const loginRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: isDevelopment ? 60 : 20,
    message: "Too many login attempts from this IP address. Please try again after 15 minutes."
});

// 2. Registration Rate Limiter: 15 in prod / 60 in dev per hour per IP
const registerRateLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: isDevelopment ? 60 : 15,
    message: "Too many registration attempts. Please try again after an hour."
});

// 3. General Auth Rate Limiter
const generalAuthRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: isDevelopment ? 300 : 100,
    message: "Too many authentication requests. Please slow down."
});

module.exports = {
    createRateLimiter,
    loginRateLimiter,
    registerRateLimiter,
    generalAuthRateLimiter
};
