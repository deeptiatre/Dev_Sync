const Redis = require('ioredis');

const MAX_CACHED_NOTIFS = 50;
const NOTIF_CACHE_TTL_SEC = 60 * 60 * 24; // 24 hours

// In-memory fallback stores used cleanly when REDIS_URL is not configured
const memoryNotifQueues = new Map();
const memoryInviteStore = new Map();

let redisClient = null;
let redisReady = false;

const initRedis = () => {
    if (process.env.ENABLE_REDIS === 'false' || redisClient || !process.env.REDIS_URL) {
        return redisClient;
    }

    try {
        redisClient = new Redis(process.env.REDIS_URL, {
            maxRetriesPerRequest: 2,
            enableOfflineQueue: false,
            lazyConnect: true
        });

        redisClient.on('ready', () => {
            redisReady = true;
            console.log('Redis connected for notifications & invites');
        });

        redisClient.on('error', (err) => {
            redisReady = false;
            console.warn('Redis warning (using in-memory fallback):', err.message);
        });

        redisClient.connect().catch(() => {
            redisReady = false;
        });
    } catch (err) {
        redisReady = false;
    }

    return redisClient;
};

initRedis();

const pushUserNotification = async (userId, notification) => {
    const uid = userId?.toString();
    if (!uid || !notification) return;

    const payload = JSON.stringify(notification);
    if (redisClient && redisReady) {
        try {
            const key = `notifications:${uid}`;
            const exists = await redisClient.exists(key);
            if (exists) {
                await redisClient.lpush(key, payload);
                await redisClient.ltrim(key, 0, MAX_CACHED_NOTIFS - 1);
                await redisClient.expire(key, NOTIF_CACHE_TTL_SEC);
            }
            return;
        } catch {
            // Fall through to in-memory cache
        }
    }

    if (memoryNotifQueues.has(uid)) {
        const list = memoryNotifQueues.get(uid);
        list.unshift(notification);
        if (list.length > MAX_CACHED_NOTIFS) list.length = MAX_CACHED_NOTIFS;
    }
};

const warmNotificationCache = async (userId, notifications = []) => {
    const uid = userId?.toString();
    if (!uid || !Array.isArray(notifications)) return;

    const capped = notifications.slice(0, MAX_CACHED_NOTIFS);
    if (redisClient && redisReady) {
        try {
            const key = `notifications:${uid}`;
            await redisClient.del(key);
            if (capped.length > 0) {
                await redisClient.rpush(key, ...capped.map((n) => JSON.stringify(n)));
                await redisClient.expire(key, NOTIF_CACHE_TTL_SEC);
            }
            return;
        } catch {
            // Fallback
        }
    }
    memoryNotifQueues.set(uid, [...capped]);
};

const getCachedNotifications = async (userId) => {
    const uid = userId?.toString();
    if (!uid) return null;

    if (redisClient && redisReady) {
        try {
            const raw = await redisClient.lrange(`notifications:${uid}`, 0, MAX_CACHED_NOTIFS - 1);
            if (raw && raw.length > 0) {
                return raw.map((item) => JSON.parse(item));
            }
            return null;
        } catch {
            return null;
        }
    }

    return memoryNotifQueues.get(uid) || null;
};

const invalidateNotificationCache = async (userId) => {
    const uid = userId?.toString();
    if (!uid) return;

    if (redisClient && redisReady) {
        try {
            await redisClient.del(`notifications:${uid}`);
        } catch {
            // Ignore Redis errors
        }
    }
    memoryNotifQueues.delete(uid);
};

const setInviteCache = async (tokenHash, data, ttlSeconds = 86400) => {
    if (!tokenHash) return;
    if (redisClient && redisReady) {
        try {
            await redisClient.set(`invite:${tokenHash}`, JSON.stringify(data), 'EX', ttlSeconds);
            return;
        } catch {
            // Fallback
        }
    }
    memoryInviteStore.set(tokenHash, {
        data,
        expiresAt: Date.now() + ttlSeconds * 1000
    });
};

const deleteInviteCache = async (tokenHash) => {
    if (!tokenHash) return;
    if (redisClient && redisReady) {
        try {
            await redisClient.del(`invite:${tokenHash}`);
        } catch {
            // Ignore
        }
    }
    memoryInviteStore.delete(tokenHash);
};

module.exports = {
    pushUserNotification,
    warmNotificationCache,
    getCachedNotifications,
    invalidateNotificationCache,
    setInviteCache,
    deleteInviteCache
};
