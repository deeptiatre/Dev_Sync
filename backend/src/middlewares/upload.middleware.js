const multer = require('multer');
const path = require('path');

const MAX_SHARED_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp',
    '.pdf', '.zip',
    '.txt', '.md', '.json', '.csv'
]);

const ALLOWED_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'application/pdf',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream',
    'text/plain',
    'text/markdown',
    'application/json',
    'text/csv',
    'application/vnd.ms-excel'
]);

const storage = multer.memoryStorage();

const upload = multer({
    storage,
    limits: {
        fileSize: MAX_SHARED_FILE_SIZE,
        files: 1
    },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext)) {
            return cb(new Error(`File type "${ext || 'unknown'}" is not allowed. Supported: PNG, JPG, GIF, WEBP, PDF, ZIP, TXT, MD, JSON, CSV.`));
        }
        if (!ALLOWED_MIMES.has(file.mimetype)) {
            return cb(new Error('Unsupported file MIME type.'));
        }
        cb(null, true);
    }
});

// Clean middleware wrapper converting Multer errors into safe 400 responses
const handleSharedFileUpload = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (!err) return next();

        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({
                    success: false,
                    message: 'File size exceeds 10 MB limit'
                });
            }
            return res.status(400).json({
                success: false,
                message: err.message || 'File upload error'
            });
        }

        return res.status(400).json({
            success: false,
            message: err.message || 'Invalid file upload'
        });
    });
};

module.exports = {
    handleSharedFileUpload,
    MAX_SHARED_FILE_SIZE
};
