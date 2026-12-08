const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema({
    project: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProjectModal',
        required: [true, 'Project ID is required'],
        index: true
    },
    lane: {
        type: String,
        default: 'main',
        trim: true,
        index: true
    },
    name: {
        type: String,
        required: [true, 'File name is required'],
        trim: true
    },
    path: {
        type: String,
        default: function () {
            return `/${this.name}`;
        },
        trim: true
    },
    content: {
        type: String,
        default: ""
    },
    language: {
        type: String,
        default: "javascript",
        trim: true
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    cloudinaryUrl: {
        type: String,
        default: ""
    }
}, {
    timestamps: true
});

// Composite unique index scoped per lane so isolated feature lanes can hold independent copies of the same file paths
fileSchema.index({ project: 1, lane: 1, path: 1 }, { unique: true });

const File = mongoose.model('File', fileSchema);

// Safely drop legacy project_1_path_1 index if present in existing DBs so multi-lane files never collide
let indexMigrated = false;
const ensureLaneIndexes = async () => {
    if (indexMigrated) return;
    try {
        const indexes = await File.collection.indexes();
        const legacyIdx = indexes.find((idx) => idx.name === 'project_1_path_1');
        if (legacyIdx) {
            await File.collection.dropIndex('project_1_path_1');
        }
        await File.syncIndexes();
        indexMigrated = true;
    } catch (err) {
        // Ignore if collection does not exist yet or connection is initializing
    }
};

File.ensureLaneIndexes = ensureLaneIndexes;

module.exports = File;
