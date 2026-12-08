const mongoose = require('mongoose');

const sharedFileSchema = new mongoose.Schema({
    project: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProjectModal',
        required: [true, 'Project ID is required'],
        index: true
    },
    name: {
        type: String,
        required: [true, 'File name is required'],
        trim: true,
        maxlength: [180, 'File name too long']
    },
    mimeType: {
        type: String,
        required: true,
        trim: true
    },
    size: {
        type: Number,
        required: true,
        min: 0
    },
    category: {
        type: String,
        enum: ['image', 'pdf', 'archive', 'document'],
        default: 'document'
    },
    storageProvider: {
        type: String,
        enum: ['cloudinary', 'local'],
        required: true
    },
    url: {
        type: String,
        required: true
    },
    thumbnailUrl: {
        type: String,
        default: ''
    },
    cloudinaryPublicId: {
        type: String,
        default: ''
    },
    localFileName: {
        type: String,
        default: ''
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    }
}, {
    timestamps: true
});

sharedFileSchema.index({ project: 1, createdAt: -1 });

const SharedFile = mongoose.model('SharedFile', sharedFileSchema);
module.exports = SharedFile;
