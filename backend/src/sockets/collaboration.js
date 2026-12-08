const mongoose = require('mongoose');
const Y = require('yjs');
const ProjectModal = require('../models/dashboard/Project.modal');
const File = require('../models/editor/file.model');

const MAX_UPDATE_BYTES = 512 * 1024; // 512 KB cap on binary Yjs updates
const PERSIST_DEBOUNCE_MS = 2000;

// Distinct color palette for collaborator cursors and presence badges
const COLLABORATOR_COLORS = [
    { name: 'emerald', hex: '#10b981', light: 'rgba(16, 185, 129, 0.22)' },
    { name: 'blue', hex: '#3b82f6', light: 'rgba(59, 130, 246, 0.22)' },
    { name: 'violet', hex: '#8b5cf6', light: 'rgba(139, 92, 246, 0.22)' },
    { name: 'amber', hex: '#f59e0b', light: 'rgba(245, 158, 11, 0.22)' },
    { name: 'rose', hex: '#f43f5e', light: 'rgba(244, 63, 94, 0.22)' },
    { name: 'cyan', hex: '#06b6d4', light: 'rgba(6, 182, 212, 0.22)' },
    { name: 'pink', hex: '#ec4899', light: 'rgba(236, 72, 153, 0.22)' },
    { name: 'orange', hex: '#f97316', light: 'rgba(249, 115, 22, 0.22)' }
];

// projectId -> Map(socketId -> collaborator session)
const projectRooms = new Map();

// fileId -> { doc: Y.Doc, projectId: string, dirty: boolean, persistTimer: NodeJS.Timeout | null }
const fileDocs = new Map();

// projectId -> Promise<void> (prevents leave/rejoin race during async DB flush)
const pendingCleanups = new Map();

const pickColorForRoom = (roomUsers) => {
    const usedHex = new Set(Array.from(roomUsers.values()).map((u) => u.color?.hex));
    const available = COLLABORATOR_COLORS.find((c) => !usedHex.has(c.hex));
    return available || COLLABORATOR_COLORS[roomUsers.size % COLLABORATOR_COLORS.length];
};

const verifyMembership = async (projectId, userId) => {
    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) return false;
    const project = await ProjectModal.findById(projectId).select('owner members');
    if (!project) return false;

    const uid = userId.toString();
    const isOwner = project.owner && project.owner.toString() === uid;
    const isMember = Array.isArray(project.members) && project.members.some(
        (m) => (m.user?._id || m.user || '').toString() === uid
    );
    return isOwner || isMember;
};

const persistFileDoc = async (fileId) => {
    const entry = fileDocs.get(fileId);
    if (!entry || !entry.dirty) return;

    if (entry.persistTimer) {
        clearTimeout(entry.persistTimer);
        entry.persistTimer = null;
    }

    try {
        const latestContent = entry.doc.getText('monaco').toString();
        await File.findByIdAndUpdate(fileId, { content: latestContent });
        entry.dirty = false;
    } catch (err) {
        console.error(`Failed to persist Yjs doc for file ${fileId}:`, err.message);
    }
};

const scheduleDocPersist = (fileId) => {
    const entry = fileDocs.get(fileId);
    if (!entry) return;

    entry.dirty = true;
    if (entry.persistTimer) {
        clearTimeout(entry.persistTimer);
    }
    entry.persistTimer = setTimeout(() => {
        persistFileDoc(fileId);
    }, PERSIST_DEBOUNCE_MS);
};

const getOrCreateFileDoc = async (fileId, projectId) => {
    // Wait for any in-flight room teardown flush before loading from DB
    if (pendingCleanups.has(projectId)) {
        await pendingCleanups.get(projectId);
    }

    if (fileDocs.has(fileId)) {
        const entry = fileDocs.get(fileId);
        if (entry.projectId === projectId) {
            return entry.doc;
        }
        return null;
    }

    const file = await File.findOne({ _id: fileId, project: projectId }).select('content');
    if (!file) return null;

    // Double check in case another concurrent join_file created it during DB lookup
    if (fileDocs.has(fileId)) {
        return fileDocs.get(fileId).doc;
    }

    const ydoc = new Y.Doc();
    const yText = ydoc.getText('monaco');
    // Normalize CRLF -> LF so Monaco & Yjs offsets always match across platforms
    const normalizedContent = (file.content || '').replace(/\r\n/g, '\n');
    if (normalizedContent) {
        ydoc.transact(() => {
            yText.insert(0, normalizedContent);
        }, 'db-init');
    }

    fileDocs.set(fileId, {
        doc: ydoc,
        projectId,
        dirty: false,
        persistTimer: null
    });
    return ydoc;
};

const destroyFileDoc = (fileId) => {
    const key = fileId?.toString();
    if (!key) return;
    const entry = fileDocs.get(key);
    if (entry) {
        if (entry.persistTimer) {
            clearTimeout(entry.persistTimer);
        }
        entry.doc.destroy();
        fileDocs.delete(key);
    }
};

// Return latest in-memory Yjs text if file is actively edited, otherwise null
const getLiveDocContent = (fileId) => {
    const key = fileId?.toString();
    const entry = key ? fileDocs.get(key) : null;
    return entry ? entry.doc.getText('monaco').toString() : null;
};

// Replace content of an active Y.Doc (e.g. after lane merge into Main) and broadcast delta
const syncFileDocContent = (io, projectId, fileId, newContent) => {
    const key = fileId?.toString();
    const entry = key ? fileDocs.get(key) : null;
    if (!entry || entry.projectId !== projectId?.toString()) return;

    if (entry.persistTimer) {
        clearTimeout(entry.persistTimer);
        entry.persistTimer = null;
    }
    entry.dirty = false;

    const normalized = (newContent || '').replace(/\r\n/g, '\n');
    const yText = entry.doc.getText('monaco');
    if (yText.toString() === normalized) return;

    let capturedUpdate = null;
    const onUpdate = (update, origin) => {
        if (origin === 'lane-merge') {
            capturedUpdate = update;
        }
    };
    entry.doc.on('update', onUpdate);
    entry.doc.transact(() => {
        if (yText.length > 0) yText.delete(0, yText.length);
        if (normalized.length > 0) yText.insert(0, normalized);
    }, 'lane-merge');
    entry.doc.off('update', onUpdate);

    if (capturedUpdate && io) {
        io.to(`project_${projectId}`).emit('yjs_update', {
            fileId: key,
            update: Buffer.from(capturedUpdate),
            senderSocketId: 'server-merge'
        });
    }
};

const cleanupProjectDocs = (projectId, { skipPersist = false } = {}) => {
    const targetId = projectId?.toString();
    if (!targetId) return Promise.resolve();

    const task = (async () => {
        for (const [fId, entry] of fileDocs.entries()) {
            if (entry.projectId === targetId) {
                if (!skipPersist && entry.dirty) {
                    await persistFileDoc(fId);
                }
                if (entry.persistTimer) {
                    clearTimeout(entry.persistTimer);
                }
                if (fileDocs.get(fId) === entry) {
                    entry.doc.destroy();
                    fileDocs.delete(fId);
                }
            }
        }
    })().finally(() => {
        if (pendingCleanups.get(targetId) === task) {
            pendingCleanups.delete(targetId);
        }
    });

    pendingCleanups.set(targetId, task);
    return task;
};

// Evict a user's active socket sessions from a project room (e.g. after leaving project)
const kickUserFromProject = (io, projectId, userId) => {
    if (!io || !projectId || !userId) return;
    const targetProjectId = projectId.toString();
    const targetUserId = userId.toString();
    const roomUsers = projectRooms.get(targetProjectId);
    if (!roomUsers) return;

    const roomName = `project_${targetProjectId}`;
    for (const [sockId, session] of roomUsers.entries()) {
        if (session.user?._id === targetUserId) {
            roomUsers.delete(sockId);
            const peerSocket = io.sockets.sockets.get(sockId);
            if (peerSocket) {
                peerSocket.leave(roomName);
                peerSocket.emit('collab_error', { message: 'You left this project workspace' });
            }
            io.to(roomName).emit('user_left', {
                socketId: sockId,
                user: session.user
            });
        }
    }

    if (roomUsers.size === 0) {
        projectRooms.delete(targetProjectId);
        cleanupProjectDocs(targetProjectId);
    }
};

const sanitizePosition = (pos) => {
    if (!pos || typeof pos !== 'object') return null;
    const lineNumber = Number(pos.lineNumber);
    const column = Number(pos.column);
    if (!Number.isFinite(lineNumber) || !Number.isFinite(column) || lineNumber < 1 || column < 1) {
        return null;
    }
    return { lineNumber: Math.floor(lineNumber), column: Math.floor(column) };
};

const sanitizeSelection = (sel) => {
    if (!sel || typeof sel !== 'object') return null;
    const startLineNumber = Number(sel.startLineNumber);
    const startColumn = Number(sel.startColumn);
    const endLineNumber = Number(sel.endLineNumber);
    const endColumn = Number(sel.endColumn);
    if (
        !Number.isFinite(startLineNumber) || !Number.isFinite(startColumn) ||
        !Number.isFinite(endLineNumber) || !Number.isFinite(endColumn)
    ) {
        return null;
    }
    return {
        startLineNumber: Math.max(1, Math.floor(startLineNumber)),
        startColumn: Math.max(1, Math.floor(startColumn)),
        endLineNumber: Math.max(1, Math.floor(endLineNumber)),
        endColumn: Math.max(1, Math.floor(endColumn))
    };
};

const setupCollaboration = (io) => {
    io.on('connection', (socket) => {
        let currentProjectId = null;

        const leaveCurrentRoom = () => {
            if (!currentProjectId) return;

            const leavingProjectId = currentProjectId;
            currentProjectId = null;

            const roomUsers = projectRooms.get(leavingProjectId);
            if (roomUsers && roomUsers.has(socket.id)) {
                const leavingSession = roomUsers.get(socket.id);
                roomUsers.delete(socket.id);

                const roomName = `project_${leavingProjectId}`;
                socket.leave(roomName);

                socket.to(roomName).emit('user_left', {
                    socketId: socket.id,
                    user: leavingSession.user
                });

                if (roomUsers.size === 0) {
                    projectRooms.delete(leavingProjectId);
                    cleanupProjectDocs(leavingProjectId);
                }
            }
        };

        // 1. Join authenticated project room
        socket.on('join_project', async ({ projectId } = {}) => {
            try {
                if (!projectId) return;
                const targetProjectId = projectId.toString();

                const allowed = await verifyMembership(targetProjectId, socket.user._id);
                if (!allowed) {
                    socket.emit('collab_error', { message: 'Access denied to project workspace' });
                    return;
                }

                if (currentProjectId && currentProjectId !== targetProjectId) {
                    leaveCurrentRoom();
                }

                currentProjectId = targetProjectId;
                const roomName = `project_${targetProjectId}`;
                socket.join(roomName);

                if (!projectRooms.has(targetProjectId)) {
                    projectRooms.set(targetProjectId, new Map());
                }

                const roomUsers = projectRooms.get(targetProjectId);
                const existingSession = roomUsers.get(socket.id);
                const color = existingSession?.color || pickColorForRoom(roomUsers);

                const collaboratorData = {
                    socketId: socket.id,
                    user: socket.user,
                    color,
                    activeLane: existingSession?.activeLane || 'main',
                    activeFileId: existingSession?.activeFileId || null,
                    cursor: null,
                    selection: null,
                    joinedAt: Date.now()
                };

                roomUsers.set(socket.id, collaboratorData);

                socket.emit('room_users', {
                    selfSocketId: socket.id,
                    users: Array.from(roomUsers.values())
                });

                socket.to(roomName).emit('user_joined', collaboratorData);
            } catch (err) {
                console.error('Socket join_project error:', err);
                socket.emit('collab_error', { message: 'Failed to join collaboration room' });
            }
        });

        // 1b. Switch active Feature Lane for this user session
        socket.on('switch_lane', ({ projectId, lane } = {}) => {
            if (!projectId || !lane) return;
            const targetProjectId = projectId.toString();
            if (currentProjectId !== targetProjectId) return;

            const roomUsers = projectRooms.get(targetProjectId);
            if (!roomUsers || !roomUsers.has(socket.id)) return;

            const session = roomUsers.get(socket.id);
            session.activeLane = lane.toString();
            session.activeFileId = null;
            session.cursor = null;
            session.selection = null;

            socket.to(`project_${targetProjectId}`).emit('user_lane_switched', {
                socketId: socket.id,
                user: session.user,
                lane: session.activeLane
            });
        });

        // 2. Open/focus a file and hydrate Yjs CRDT state
        socket.on('join_file', async ({ projectId, fileId } = {}) => {
            try {
                if (!projectId || !fileId) return;
                const targetProjectId = projectId.toString();
                const targetFileId = fileId.toString();

                if (currentProjectId !== targetProjectId || !mongoose.Types.ObjectId.isValid(targetFileId)) {
                    return;
                }

                const ydoc = await getOrCreateFileDoc(targetFileId, targetProjectId);
                if (!ydoc) return;

                const roomUsers = projectRooms.get(targetProjectId);
                if (roomUsers && roomUsers.has(socket.id)) {
                    const session = roomUsers.get(socket.id);
                    session.activeFileId = targetFileId;
                    session.cursor = null;
                    session.selection = null;

                    socket.to(`project_${targetProjectId}`).emit('user_file_focus', {
                        socketId: socket.id,
                        user: session.user,
                        color: session.color,
                        fileId: targetFileId
                    });
                }

                const stateUpdate = Y.encodeStateAsUpdate(ydoc);
                socket.emit('yjs_sync_step', {
                    fileId: targetFileId,
                    update: Buffer.from(stateUpdate)
                });
            } catch (err) {
                console.error('Socket join_file error:', err);
            }
        });

        // 3. Apply and broadcast incremental Yjs CRDT updates
        socket.on('yjs_update', ({ projectId, fileId, update } = {}) => {
            try {
                if (!projectId || !fileId || !update) return;
                const targetProjectId = projectId.toString();
                const targetFileId = fileId.toString();

                if (currentProjectId !== targetProjectId) return;

                const binaryUpdate = update instanceof Uint8Array
                    ? update
                    : Buffer.isBuffer(update)
                        ? new Uint8Array(update)
                        : Array.isArray(update)
                            ? new Uint8Array(update)
                            : null;

                if (!binaryUpdate || binaryUpdate.byteLength === 0 || binaryUpdate.byteLength > MAX_UPDATE_BYTES) {
                    return;
                }

                const entry = fileDocs.get(targetFileId);
                if (!entry || entry.projectId !== targetProjectId) return;

                Y.applyUpdate(entry.doc, binaryUpdate, socket.id);
                scheduleDocPersist(targetFileId);

                socket.to(`project_${targetProjectId}`).emit('yjs_update', {
                    fileId: targetFileId,
                    update: Buffer.from(binaryUpdate),
                    senderSocketId: socket.id
                });
            } catch (err) {
                console.error('Socket yjs_update error:', err);
            }
        });

        // 4. Broadcast live cursor and text selection coordinates
        socket.on('cursor_move', ({ projectId, fileId, cursor, selection } = {}) => {
            if (!projectId || !fileId) return;
            const targetProjectId = projectId.toString();
            const targetFileId = fileId.toString();

            if (currentProjectId !== targetProjectId) return;

            const roomUsers = projectRooms.get(targetProjectId);
            if (!roomUsers || !roomUsers.has(socket.id)) return;

            const cleanCursor = sanitizePosition(cursor);
            const cleanSelection = sanitizeSelection(selection);
            if (!cleanCursor) return;

            const session = roomUsers.get(socket.id);
            session.activeFileId = targetFileId;
            session.cursor = cleanCursor;
            session.selection = cleanSelection;

            socket.to(`project_${targetProjectId}`).emit('cursor_update', {
                socketId: socket.id,
                user: session.user,
                color: session.color,
                fileId: targetFileId,
                cursor: cleanCursor,
                selection: cleanSelection
            });
        });

        socket.on('leave_project', leaveCurrentRoom);
        socket.on('disconnect', leaveCurrentRoom);
    });
};

module.exports = {
    setupCollaboration,
    destroyFileDoc,
    getLiveDocContent,
    syncFileDocContent,
    cleanupProjectDocs,
    kickUserFromProject
};
