const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
    project: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProjectModal',
        required: [true, 'Project ID is required'],
        index: true
    },
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: [true, 'Sender ID is required']
    },
    content: {
        type: String,
        default: '',
        trim: true,
        maxlength: [2000, 'Message cannot exceed 2000 characters']
    },
    fileAttachment: {
        url: { type: String, default: '', trim: true },
        name: { type: String, default: '', trim: true },
        type: { type: String, default: '', trim: true }
    }
}, {
    timestamps: true
});

// Compound index for fast paginated project chat history queries
messageSchema.index({ project: 1, createdAt: -1 });

const Message = mongoose.model('Message', messageSchema);
module.exports = Message;
