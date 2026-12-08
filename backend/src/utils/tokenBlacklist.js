const crypto = require('crypto');

/**
 * Token Blacklist & Session Revocation Store
 * Stores revoked tokens until their natural expiration date.
 * Uses SHA-256 hashing to minimize memory usage and prevent raw token storage.
 * Automatically cleans up expired tokens periodically to prevent memory bloat.
 */
class TokenBlacklist {
    constructor() {
        // Maps token hash (hex 64 chars) -> expiry timestamp in ms
        this.blacklist = new Map();
        this.maxEntries = 10000;

        // Run cleanup every 15 minutes
        const cleanupTimer = setInterval(() => this.cleanup(), 15 * 60 * 1000);
        if (cleanupTimer.unref) {
            cleanupTimer.unref();
        }
    }

    /**
     * Compute SHA-256 hash of token to use as key
     */
    _hash(token) {
        return crypto.createHash('sha256').update(token).digest('hex');
    }

    /**
     * Add a token to the blacklist
     * @param {string} token - The JWT string
     * @param {number} expInSeconds - Expiration timestamp in seconds (from decoded JWT)
     */
    add(token, expInSeconds) {
        if (!token || typeof token !== 'string') return;

        // Bounded capacity protection: if map exceeds max entries, run cleanup
        if (this.blacklist.size >= this.maxEntries) {
            this.cleanup();
            // If still full, remove oldest entry (FIFO)
            if (this.blacklist.size >= this.maxEntries) {
                const firstKey = this.blacklist.keys().next().value;
                if (firstKey) this.blacklist.delete(firstKey);
            }
        }

        // Convert expiration to milliseconds, default to 7 days if not provided
        const expiresAt = (typeof expInSeconds === 'number' && expInSeconds > 0)
            ? expInSeconds * 1000 
            : Date.now() + (7 * 24 * 60 * 60 * 1000);

        const key = this._hash(token);
        this.blacklist.set(key, expiresAt);
    }

    /**
     * Check if a token has been blacklisted / revoked
     * @param {string} token 
     * @returns {boolean}
     */
    isBlacklisted(token) {
        if (!token || typeof token !== 'string') return false;

        const key = this._hash(token);
        const expiresAt = this.blacklist.get(key);
        if (!expiresAt) return false;

        // If the token has already passed its natural expiration, remove it
        if (Date.now() > expiresAt) {
            this.blacklist.delete(key);
            return false;
        }

        return true;
    }

    /**
     * Purge expired tokens from memory
     */
    cleanup() {
        const now = Date.now();
        for (const [key, expiresAt] of this.blacklist.entries()) {
            if (now > expiresAt) {
                this.blacklist.delete(key);
            }
        }
    }

    /**
     * Clear all blacklisted tokens (useful for testing)
     */
    clear() {
        this.blacklist.clear();
    }
}

module.exports = new TokenBlacklist();
