const mongoose = require('mongoose');
const Todo = require('../models/todo/todo.model');
const ProjectModal = require('../models/dashboard/Project.modal');
const User = require('../models/auth/user.model');
const { checkProjectAccess } = require('../utils/projectAccess');
const { publishActivityEvent } = require('../kafka/producer');

const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const VALID_STATUSES = new Set(['pending', 'done']);

// Verify assignee belongs to the project (prevents cross-project user ID injection)
const isUserInProject = (project, targetUserId) => {
    if (!targetUserId) return true;
    const tid = targetUserId.toString();
    if (project.owner && project.owner.toString() === tid) return true;
    return Array.isArray(project.members) && project.members.some(
        (m) => (m.user?._id || m.user || '').toString() === tid
    );
};

// 1. GET /api/projects/:id/todos — List all todos for a project
const getProjectTodos = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const todos = await Todo.find({ project: projectId })
            .sort({ status: -1, createdAt: -1 })
            .populate({ path: 'assignedTo', select: '_id name avatar' })
            .populate({ path: 'createdBy', select: '_id name avatar' });

        return res.status(200).json({
            success: true,
            todos
        });
    } catch (error) {
        console.error('Error in getProjectTodos:', error);
        return res.status(500).json({ success: false, message: 'Failed to retrieve tasks' });
    }
};

// 2. POST /api/projects/:id/todos — Create a new todo task
const createTodo = async (req, res) => {
    try {
        const projectId = req.params.id;
        const userId = req.user._id || req.user.id;
        const { title, assignedTo = null, priority = 'medium' } = req.body || {};

        if (!title || typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({ success: false, message: 'Task title is required' });
        }
        const trimmedTitle = title.trim();
        if (trimmedTitle.length > 200) {
            return res.status(400).json({ success: false, message: 'Task title cannot exceed 200 characters' });
        }

        const cleanPriority = VALID_PRIORITIES.has(priority) ? priority : 'medium';

        const access = await checkProjectAccess(projectId, userId);
        if (access.notFound) {
            return res.status(404).json({ success: false, message: 'Project not found' });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        let resolvedAssignee = null;
        if (assignedTo) {
            if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
                return res.status(400).json({ success: false, message: 'Invalid assignee ID' });
            }
            if (!isUserInProject(access.project, assignedTo)) {
                return res.status(400).json({
                    success: false,
                    message: 'Tasks can only be assigned to members of this project'
                });
            }
            resolvedAssignee = assignedTo;
        }

        const todo = await Todo.create({
            project: projectId,
            title: trimmedTitle,
            priority: cleanPriority,
            assignedTo: resolvedAssignee,
            createdBy: userId
        });

        await todo.populate([
            { path: 'assignedTo', select: '_id name avatar' },
            { path: 'createdBy', select: '_id name avatar' }
        ]);

        await ProjectModal.findByIdAndUpdate(projectId, { lastActivity: Date.now() });

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${projectId}`).emit('todo_created', { todo });
        }

        if (resolvedAssignee) {
            publishActivityEvent('todo.assigned', {
                projectId: projectId.toString(),
                actorId: userId.toString(),
                actorName: todo.createdBy?.name || 'A teammate',
                assigneeId: resolvedAssignee.toString(),
                todoTitle: todo.title
            });
        }

        return res.status(201).json({
            success: true,
            message: 'Task created',
            todo
        });
    } catch (error) {
        console.error('Error in createTodo:', error);
        return res.status(500).json({ success: false, message: 'Failed to create task' });
    }
};

// 3. PUT /api/todos/:id — Update task status (tick/untick), title, priority, or assignee
const updateTodo = async (req, res) => {
    try {
        const todoId = req.params.id;
        const userId = req.user._id || req.user.id;
        const { title, status, priority, assignedTo } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(todoId)) {
            return res.status(400).json({ success: false, message: 'Invalid task ID' });
        }

        const todo = await Todo.findById(todoId);
        if (!todo) {
            return res.status(404).json({ success: false, message: 'Task not found' });
        }

        const access = await checkProjectAccess(todo.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        if (title !== undefined) {
            if (typeof title !== 'string' || !title.trim()) {
                return res.status(400).json({ success: false, message: 'Task title cannot be empty' });
            }
            if (title.trim().length > 200) {
                return res.status(400).json({ success: false, message: 'Task title cannot exceed 200 characters' });
            }
            todo.title = title.trim();
        }

        const prevStatus = todo.status;
        const prevAssignee = todo.assignedTo ? todo.assignedTo.toString() : null;

        if (status !== undefined) {
            if (!VALID_STATUSES.has(status)) {
                return res.status(400).json({ success: false, message: 'Invalid status. Must be pending or done.' });
            }
            todo.status = status;
            todo.completedAt = status === 'done' ? new Date() : null;
        }

        if (priority !== undefined) {
            if (!VALID_PRIORITIES.has(priority)) {
                return res.status(400).json({ success: false, message: 'Invalid priority' });
            }
            todo.priority = priority;
        }

        if (assignedTo !== undefined) {
            if (assignedTo === null || assignedTo === '') {
                todo.assignedTo = null;
            } else {
                if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
                    return res.status(400).json({ success: false, message: 'Invalid assignee ID' });
                }
                if (!isUserInProject(access.project, assignedTo)) {
                    return res.status(400).json({
                        success: false,
                        message: 'Tasks can only be assigned to members of this project'
                    });
                }
                todo.assignedTo = assignedTo;
            }
        }

        await todo.save();
        await todo.populate([
            { path: 'assignedTo', select: '_id name avatar' },
            { path: 'createdBy', select: '_id name avatar' }
        ]);

        await ProjectModal.findByIdAndUpdate(todo.project, { lastActivity: Date.now() });

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${todo.project.toString()}`).emit('todo_updated', { todo });
        }

        const nextAssignee = (todo.assignedTo?._id || todo.assignedTo)?.toString() || null;
        if ((status === 'done' && prevStatus !== 'done') || (nextAssignee && nextAssignee !== prevAssignee)) {
            const actor = await User.findById(userId).select('name');
            if (status === 'done' && prevStatus !== 'done') {
                publishActivityEvent('todo.completed', {
                    projectId: todo.project.toString(),
                    actorId: userId.toString(),
                    actorName: actor?.name || 'A teammate',
                    todoTitle: todo.title
                });
            }
            if (nextAssignee && nextAssignee !== prevAssignee) {
                publishActivityEvent('todo.assigned', {
                    projectId: todo.project.toString(),
                    actorId: userId.toString(),
                    actorName: actor?.name || 'A teammate',
                    assigneeId: nextAssignee,
                    todoTitle: todo.title
                });
            }
        }

        return res.status(200).json({
            success: true,
            message: 'Task updated',
            todo
        });
    } catch (error) {
        console.error('Error in updateTodo:', error);
        return res.status(500).json({ success: false, message: 'Failed to update task' });
    }
};

// 4. DELETE /api/todos/:id — Delete a task (owner, admin, or creator)
const deleteTodo = async (req, res) => {
    try {
        const todoId = req.params.id;
        const userId = req.user._id || req.user.id;

        if (!mongoose.Types.ObjectId.isValid(todoId)) {
            return res.status(400).json({ success: false, message: 'Invalid task ID' });
        }

        const todo = await Todo.findById(todoId);
        if (!todo) {
            return res.status(404).json({ success: false, message: 'Task not found' });
        }

        const access = await checkProjectAccess(todo.project, userId);
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const uid = userId.toString();
        const isCreator = todo.createdBy && todo.createdBy.toString() === uid;
        const isAdmin = access.project.members?.some(
            (m) => (m.user?._id || m.user || '').toString() === uid && m.role === 'admin'
        );

        if (!access.isOwner && !isAdmin && !isCreator) {
            return res.status(403).json({
                success: false,
                message: 'Only project owner, admin, or task creator can delete this task'
            });
        }

        await Todo.findByIdAndDelete(todoId);

        const io = req.app.get('io');
        if (io) {
            io.to(`project_${todo.project.toString()}`).emit('todo_deleted', { todoId });
        }

        return res.status(200).json({
            success: true,
            message: 'Task deleted',
            todoId
        });
    } catch (error) {
        console.error('Error in deleteTodo:', error);
        return res.status(500).json({ success: false, message: 'Failed to delete task' });
    }
};

module.exports = {
    getProjectTodos,
    createTodo,
    updateTodo,
    deleteTodo
};
