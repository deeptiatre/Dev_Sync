const mongoose = require('mongoose');
const ProjectModal = require('../models/dashboard/Project.modal');

/**
 * Shared Project Access Control Helper
 * Verifies valid ObjectId, project existence, and owner/member authorization.
 */
const checkProjectAccess = async (projectId, userId) => {
    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        return { allowed: false, notFound: true, invalidId: true };
    }

    const project = await ProjectModal.findById(projectId);
    if (!project) {
        return { allowed: false, notFound: true };
    }

    const uid = (userId || '').toString();
    const isOwner = Boolean(project.owner && project.owner.toString() === uid);
    const isMember = Array.isArray(project.members) && project.members.some(
        (m) => (m.user?._id || m.user || '').toString() === uid
    );

    return {
        allowed: isOwner || isMember,
        project,
        isOwner
    };
};

module.exports = { checkProjectAccess };
