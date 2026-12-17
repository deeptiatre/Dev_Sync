const DEFAULT_LOCAL_ORIGINS = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
    'http://127.0.0.1:3000'
];

const normalizeOrigin = (url = '') => url.trim().replace(/\/+$/, '');

/**
 * Returns the list of allowed CORS origins including FRONTEND_URL (supports comma-separated values).
 */
const getAllowedOrigins = () => {
    const configured = (process.env.FRONTEND_URL || '')
        .split(',')
        .map(normalizeOrigin)
        .filter(Boolean);

    return Array.from(new Set([...DEFAULT_LOCAL_ORIGINS, ...configured]));
};

/**
 * Shared CORS origin validator for Express and Socket.io.
 */
const createCorsOriginValidator = (errorPrefix = 'CORS policy violation') => (origin, callback) => {
    if (!origin) return callback(null, true);

    const allowedOrigins = getAllowedOrigins();
    if (allowedOrigins.includes(normalizeOrigin(origin))) {
        return callback(null, true);
    }

    return callback(new Error(`${errorPrefix}: Origin '${origin}' is not allowed`));
};

module.exports = {
    getAllowedOrigins,
    createCorsOriginValidator
};
