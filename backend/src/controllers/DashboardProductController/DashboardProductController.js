const mongoose = require('mongoose');
const ProjectModal = require("../../models/dashboard/Project.modal");
const File = require("../../models/editor/file.model");
const Message = require("../../models/chat/message.model");
const Todo = require("../../models/todo/todo.model");
const Notification = require("../../models/notifications/notification.model");
const Invite = require("../../models/notifications/invite.model");
const { cleanupProjectSharedFiles } = require("../fileShare.controller");
const { cleanupProjectDocs, kickUserFromProject } = require("../../sockets/collaboration");

const createprojectController = async (req, res) => {
    try {
        const { name, description } = req.body;
        if (!name || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Project name is required"
            });
        }
        const trimmedName = name.trim();
        if (trimmedName.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Project name cannot exceed 100 characters"
            });
        }
        const trimmedDesc = typeof description === 'string' ? description.trim().slice(0, 500) : "";

        const userId = req.user._id || req.user.id;

        const project = await ProjectModal.create({
            name: trimmedName,
            description: trimmedDesc,
            owner: userId,
            members: [{
                user: userId,
                role: "owner",
                joinedAt: Date.now()
            }],
            lanes: [{
                name: "Main",
                key: "main",
                isDefault: true,
                createdBy: userId
            }]
        });

        const populatedProject = await ProjectModal.findById(project._id)
            .populate({
                path: "members.user",
                select: "_id name email avatar role"
            })
            .populate({
                path: "owner",
                select: "_id name email avatar role"
            });

        return res.status(200).json({
            success: true,
            message: "Project created successfully",
            project: populatedProject
        });
    } catch (error) {
        console.error("Error creating project:", error);
        return res.status(500).json({
            success: false,
            message: "Error in create project controller",
            error: error.message
        });
    }
};

const getAllProjectController = async (req, res) => {
    try {
        const userId = req.user._id || req.user.id;
        const myprojects = await ProjectModal.find({
            $or: [{ owner: userId }, { "members.user": userId }]
        })
            .populate({
                path: "members.user",
                select: "_id name email avatar role"
            })
            .populate({
                path: "owner",
                select: "_id name email avatar role"
            });

        return res.status(200).json({
            success: true,
            message: myprojects.length === 0 ? "No projects found" : "Projects fetched successfully",
            myprojects
        });
    } catch (error) {
        console.error("Error fetching projects:", error);
        return res.status(500).json({
            success: false,
            message: "Error fetching user projects",
            error: error.message
        });
    }
};

const getSingleProjectController = async (req, res) => {
    try {
        const targetId = req.params.id || req.params.projectId;
        if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
            return res.status(400).json({
                success: false,
                message: "Valid project ID is required"
            });
        }

        const project = await ProjectModal.findById(targetId)
            .populate({
                path: "members.user",
                select: "_id name email avatar role"
            })
            .populate({
                path: "owner",
                select: "_id name email avatar role"
            });

        if (!project) {
            return res.status(404).json({
                success: false,
                message: "Project not found"
            });
        }

        const currentUserId = (req.user._id || req.user.id).toString();
        const isOwner = project.owner && (project.owner._id || project.owner).toString() === currentUserId;
        const isMember = project.members && project.members.some(
            (m) => (m.user?._id || m.user || '').toString() === currentUserId
        );

        if (!isOwner && !isMember) {
            return res.status(403).json({
                success: false,
                message: "Access denied. You are not a member of this project."
            });
        }

        return res.status(200).json({
            success: true,
            project
        });
    } catch (error) {
        console.error("Error fetching single project:", error);
        return res.status(500).json({
            success: false,
            message: "Error fetching project details",
            error: error.message
        });
    }
};

const deleteProjectController = async (req, res) => {
    try {
        const { projectId } = req.params;
        if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
            return res.status(400).json({
                success: false,
                message: "Valid project ID is required",
                error: "Invalid project ID"
            });
        }

        const project = await ProjectModal.findById(projectId);
        if (!project) {
            return res.status(404).json({
                success: false,
                message: "Project not found",
                error: "Project not found"
            });
        }

        const currentUserId = (req.user._id || req.user.id).toString();
        if (project.owner.toString() !== currentUserId) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to delete this project",
                error: "Unauthorized"
            });
        }

        // Delete project
        await ProjectModal.findByIdAndDelete(projectId);

        // Cascade delete all files, chat messages, todos, notifications, invites, and shared assets
        await Promise.all([
            File.deleteMany({ project: projectId }),
            Message.deleteMany({ project: projectId }),
            Todo.deleteMany({ project: projectId }),
            Notification.deleteMany({ project: projectId }),
            Invite.deleteMany({ project: projectId }),
            cleanupProjectSharedFiles(projectId)
        ]);

        // Clean in-memory Yjs docs without re-persisting deleted files and notify active room peers
        await cleanupProjectDocs(projectId, { skipPersist: true });
        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('project_deleted', { projectId });
        }

        return res.status(200).json({
            success: true,
            message: "Project and all associated files deleted successfully",
            project
        });
    } catch (error) {
        console.error("Error deleting project:", error);
        return res.status(500).json({
            success: false,
            message: "Error deleting project",
            error: error.message
        });
    }
};

const projectLeaveController = async (req, res) => {
    try {
        const { projectId } = req.params;
        if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
            return res.status(400).json({
                success: false,
                message: "Valid project ID is required",
                error: "Invalid project ID"
            });
        }

        const project = await ProjectModal.findById(projectId);
        if (!project) {
            return res.status(404).json({
                success: false,
                message: "Project not found",
                error: "Project not found"
            });
        }

        const currentUserId = (req.user._id || req.user.id).toString();
        if (project.owner.toString() === currentUserId) {
            return res.status(403).json({
                success: false,
                message: "You cannot leave this project because you are the owner",
                error: "Owner cannot leave project"
            });
        }

        project.members = project.members.filter(
            (member) => (member.user?._id || member.user || '').toString() !== currentUserId
        );

        project.lastActivity = Date.now();
        await project.save();

        const io = req.app.get('io');
        kickUserFromProject(io, projectId, currentUserId);

        return res.status(200).json({
            success: true,
            message: "Project left successfully",
            project
        });
    } catch (error) {
        console.error("Error leaving project:", error);
        return res.status(500).json({
            success: false,
            message: "Error leaving project",
            error: error.message
        });
    }
};

module.exports = {
    createprojectController,
    getAllProjectController,
    getSingleProjectController,
    deleteProjectController,
    projectLeaveController
};
