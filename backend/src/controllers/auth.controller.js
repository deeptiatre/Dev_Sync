const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const User = require('../models/auth/user.model');
const tokenBlacklist = require('../utils/tokenBlacklist');

// Email regex pattern for validation
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Pre-computed dummy hash to neutralize timing attacks on login
const DUMMY_HASH = "$2b$10$e1vD9y8q1K8mN1.s3z4AeuY1Qp4G3M2bZ6b8e8f8g8h8i8j8k8l8m";

// Helper to generate JWT token and set strict HTTP-only cookie
const generateTokenAndSetCookie = (res, userId) => {
    const token = jwt.sign(
        { _id: userId, id: userId, jti: crypto.randomUUID() },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
    );

    // Set secure HTTP-only cookie (Protected against JavaScript / XSS access)
    res.cookie('token', token, {
        httpOnly: true, // Prevents XSS scripts from reading the token
        secure: process.env.NODE_ENV === 'production', // Transmitted only via HTTPS in production
        sameSite: 'lax', // Protects against Cross-Site Request Forgery (CSRF)
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
        path: '/'
    });

    return token;
};

const register = async (req, res) => {
    try {
        let { name, email, password } = req.body || {};

        // 1. Basic presence checks
        if (!name || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ success: false, message: "Full name is required" });
        }
        if (!email || typeof email !== 'string' || !email.trim()) {
            return res.status(400).json({ success: false, message: "Email address is required" });
        }
        if (!password || typeof password !== 'string') {
            return res.status(400).json({ success: false, message: "Password is required" });
        }

        name = name.trim();
        email = email.trim().toLowerCase();

        // 2. Length & format validations
        if (name.length < 2) {
            return res.status(400).json({ success: false, message: "Name must be at least 2 characters long" });
        }
        if (name.length > 50) {
            return res.status(400).json({ success: false, message: "Name cannot exceed 50 characters" });
        }

        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, message: "Please provide a valid email address" });
        }

        if (password.length < 6) {
            return res.status(400).json({ success: false, message: "Password must be at least 6 characters long" });
        }
        if (password.length > 128) {
            return res.status(400).json({ success: false, message: "Password cannot exceed 128 characters" });
        }

        // 3. Check for existing user
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ 
                success: false, 
                message: "An account with this email already exists. Please log in." 
            });
        }

        // 4. Create user
        const user = await User.create({
            name,
            email,
            password
        });

        // 5. Generate token and set HTTP-only cookie
        generateTokenAndSetCookie(res, user._id);

        return res.status(201).json({
            success: true,
            message: "User registered successfully",
            user: {
                _id: user._id,
                id: user._id,
                name: user.name,
                email: user.email,
                avatar: user.avatar,
                createdAt: user.createdAt
            }
        });

    } catch (error) {
        // Handle MongoDB duplicate key race condition gracefully
        if (error.code === 11000) {
            return res.status(400).json({
                success: false,
                message: "An account with this email already exists. Please log in."
            });
        }

        console.error("Error in register controller:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error during registration"
        });
    }
};

const login = async (req, res) => {
    try {
        let { email, password } = req.body || {};

        // 1. Presence check
        if (!email || typeof email !== 'string' || !email.trim()) {
            return res.status(400).json({ success: false, message: "Email is required" });
        }
        if (!password || typeof password !== 'string') {
            return res.status(400).json({ success: false, message: "Password is required" });
        }

        email = email.trim().toLowerCase();

        // 2. Email format validation
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, message: "Please provide a valid email address" });
        }

        // 3. Find user
        const user = await User.findOne({ email });

        // Timing-attack prevention: compare against dummy hash if user not found
        if (!user) {
            await bcrypt.compare(password, DUMMY_HASH);
            return res.status(401).json({ success: false, message: "Invalid email or password" });
        }

        // 4. Verify password
        const passwordMatch = await user.comparePassword(password);
        if (!passwordMatch) {
            return res.status(401).json({ success: false, message: "Invalid email or password" });
        }

        // 5. Generate token and set HTTP-only cookie
        generateTokenAndSetCookie(res, user._id);

        return res.status(200).json({
            success: true,
            message: "User logged in successfully",
            user: {
                _id: user._id,
                id: user._id,
                name: user.name,
                email: user.email,
                avatar: user.avatar,
                createdAt: user.createdAt
            }
        });

    } catch (error) {
        console.error("Error in login controller:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error during login"
        });
    }
};

const logout = async (req, res) => {
    try {
        // Extract token from cookie or header to revoke it
        let token = req.token;
        if (!token) {
            if (req.cookies && req.cookies.token) {
                token = req.cookies.token;
            } else if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
                token = req.headers.authorization.split(" ")[1];
            }
        }

        // Add token to revocation blacklist so it cannot be replayed
        // Sanitize: ensure valid string within standard JWT limits
        if (token && typeof token === 'string' && token.length <= 2048) {
            const decoded = jwt.decode(token);
            if (decoded && decoded.exp) {
                tokenBlacklist.add(token, decoded.exp);
            }
        }

        // Clear client HTTP-only cookie
        res.clearCookie('token', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/'
        });

        return res.status(200).json({
            success: true,
            message: "Logged out and session terminated successfully"
        });
    } catch (error) {
        console.error("Error in logout controller:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error during logout"
        });
    }
};

const getme = async (req, res) => {
    try {
        const userId = req.user?._id || req.user?.id;
        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(401).json({ success: false, message: "Invalid or expired session" });
        }

        const user = await User.findById(userId).select('-password');
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        return res.status(200).json({
            success: true,
            _id: user._id,
            id: user._id,
            name: user.name,
            email: user.email,
            avatar: user.avatar,
            createdAt: user.createdAt
        });
    } catch (error) {
        console.error("Error in getme controller:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error retrieving user"
        });
    }
};

const getSocketToken = async (req, res) => {
    try {
        if (!req.token) {
            return res.status(401).json({ success: false, message: "Not authenticated" });
        }

        return res.status(200).json({
            success: true,
            token: req.token
        });
    } catch (error) {
        console.error("Error in getSocketToken controller:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error retrieving socket token"
        });
    }
};

module.exports = { register, login, logout, getme, getSocketToken };
