import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../contexts/authContext';
import { useSocket } from '../contexts/SocketContext';
import { toast } from 'react-hot-toast';
import CodeEditor from '../components/editor/CodeEditor';
import FileExplorer from '../components/editor/FileExplorer';
import TabBar from '../components/editor/TabBar';
import RunOutput from '../components/editor/RunOutput';
import CursorOverlay from '../components/collaboration/CursorOverlay';
import BranchLane from '../components/collaboration/BranchLane';
import ChatPanel from '../components/chat/ChatPanel';
import FileList from '../components/files/FileList';
import TodoPanel from '../components/todo/TodoPanel';
import NotificationBell from '../components/notifications/NotificationBell';

const getLaneStorageKey = (projectId, userId) =>
  `devsync_lane_${projectId}_${userId || 'anon'}`;

const ProjectRoom = () => {
  const { id: projectId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const currentUserId = user?._id || user?.id;
  const { socket, isConnected } = useSocket();

  const [project, setProject] = useState(null);
  const [files, setFiles] = useState([]);
  const [openFiles, setOpenFiles] = useState([]);
  const [selectedFileId, setSelectedFileId] = useState(null);
  const activeFileId =
    selectedFileId && openFiles.some((f) => f._id === selectedFileId)
      ? selectedFileId
      : (openFiles[openFiles.length - 1]?._id ?? null);
  const [fileContents, setFileContents] = useState({});
  const [unsavedFiles, setUnsavedFiles] = useState(new Set());
  const [saveStatus, setSaveStatus] = useState('saved'); // 'saved' | 'saving' | 'unsaved'
  const [loading, setLoading] = useState(true);

  // Feature 5: Branch Isolation (Feature Lanes) states
  const [lanes, setLanes] = useState([]);
  const [activeLaneKey, setActiveLaneKey] = useState('main');
  const [isSwitchingLane, setIsSwitchingLane] = useState(false);

  // Real-Time Collaboration states (Feature 3)
  const [collaborators, setCollaborators] = useState([]);
  const [selfSocketId, setSelfSocketId] = useState(null);
  const [joinedProjectId, setJoinedProjectId] = useState(null);
  const [remoteCursorsMap, setRemoteCursorsMap] = useState({});
  const roomJoined = isConnected && joinedProjectId === projectId;

  // Code Execution states (Feature 4)
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionOutput, setExecutionOutput] = useState(null);
  const [isOutputOpen, setIsOutputOpen] = useState(false);

  // Right Side Drawer state ('chat' | 'files' | 'todos' | null)
  const [activeDrawer, setActiveDrawer] = useState(null);
  const isChatOpen = activeDrawer === 'chat';
  const isFilesOpen = activeDrawer === 'files';
  const isTodosOpen = activeDrawer === 'todos';

  // Team Chat states (Feature 6)
  const [unreadCount, setUnreadCount] = useState(0);
  const [messages, setMessages] = useState([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);
  const [typingUsersMap, setTypingUsersMap] = useState({});

  // Feature 7 & Feature 8 states
  const [sharedFiles, setSharedFiles] = useState([]);
  const [todos, setTodos] = useState([]);

  // Feature 9: Invite Modal states
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [inviting, setInviting] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState('');

  // Synchronous refs for async callbacks & socket listeners
  const fileContentsRef = useRef({});
  const unsavedFilesRef = useRef(new Set());
  const activeLaneKeyRef = useRef('main');
  const isChatOpenRef = useRef(false);
  const debounceTimerRef = useRef(null);

  useEffect(() => {
    isChatOpenRef.current = isChatOpen;
  }, [isChatOpen]);

  // Auto-expire stale typing indicators after 4s in case a peer's connection drops abruptly
  const hasTypingUsers = Object.keys(typingUsersMap).length > 0;
  useEffect(() => {
    if (!hasTypingUsers) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingUsersMap((prev) => {
        const next = {};
        let changed = false;
        Object.entries(prev).forEach(([sockId, info]) => {
          if (now - (info.updatedAt || 0) < 4000) {
            next[sockId] = info;
          } else {
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }, 1500);
    return () => clearInterval(timer);
  }, [hasTypingUsers]);

  useEffect(() => {
    fileContentsRef.current = fileContents;
  }, [fileContents]);

  useEffect(() => {
    unsavedFilesRef.current = unsavedFiles;
  }, [unsavedFiles]);

  useEffect(() => {
    activeLaneKeyRef.current = activeLaneKey;
  }, [activeLaneKey]);

  const applyLoadedLaneFiles = useCallback((loadedFiles) => {
    setFiles(loadedFiles);
    const nextContents = {};
    loadedFiles.forEach((f) => {
      nextContents[f._id] = f.content || '';
    });
    fileContentsRef.current = nextContents;
    setFileContents(nextContents);

    if (loadedFiles.length > 0) {
      const first = loadedFiles[0];
      setOpenFiles([first]);
      setSelectedFileId(first._id);
    } else {
      setOpenFiles([]);
      setSelectedFileId(null);
    }
  }, []);

  // Core Save File Logic
  const saveFileContent = useCallback(
    async (fileId, contentToSave) => {
      try {
        setSaveStatus('saving');
        await api.put(`/files/${fileId}`, { content: contentToSave });

        const nextUnsaved = new Set(unsavedFilesRef.current);
        nextUnsaved.delete(fileId);
        unsavedFilesRef.current = nextUnsaved;
        setUnsavedFiles(nextUnsaved);

        setFiles((prev) =>
          prev.map((f) => (f._id === fileId ? { ...f, content: contentToSave } : f))
        );

        setSaveStatus(nextUnsaved.size > 0 ? 'unsaved' : 'saved');
      } catch (err) {
        console.error('Error saving file:', err);
        setSaveStatus('unsaved');
        toast.error(err.response?.data?.message || 'Failed to auto-save file changes');
      }
    },
    []
  );

  const flushCurrentFileSave = useCallback(async () => {
    if (activeFileId && unsavedFilesRef.current.has(activeFileId)) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const pendingContent = fileContentsRef.current[activeFileId];
      if (pendingContent !== undefined) {
        await saveFileContent(activeFileId, pendingContent);
      }
    }
  }, [activeFileId, saveFileContent]);

  // Switch active Feature Lane cleanly with edit flush & socket sync
  const handleSwitchLane = useCallback(async (targetLaneKey, focusFileId = null) => {
    if (!targetLaneKey || targetLaneKey === activeLaneKeyRef.current) return;

    setIsSwitchingLane(true);
    try {
      await flushCurrentFileSave();

      const res = await api.put(`/projects/${projectId}/lanes/${targetLaneKey}`);
      const loadedFiles = res.data.files || [];

      unsavedFilesRef.current = new Set();
      setUnsavedFiles(new Set());
      setSaveStatus('saved');

      activeLaneKeyRef.current = targetLaneKey;
      setActiveLaneKey(targetLaneKey);
      sessionStorage.setItem(getLaneStorageKey(projectId, currentUserId), targetLaneKey);

      setFiles(loadedFiles);
      const nextContents = {};
      loadedFiles.forEach((f) => {
        nextContents[f._id] = f.content || '';
      });
      fileContentsRef.current = nextContents;
      setFileContents(nextContents);

      const targetFile = (focusFileId && loadedFiles.find((f) => f._id === focusFileId)) || loadedFiles[0] || null;
      if (targetFile) {
        setOpenFiles([targetFile]);
        setSelectedFileId(targetFile._id);
      } else {
        setOpenFiles([]);
        setSelectedFileId(null);
      }

      if (socket?.connected) {
        socket.emit('switch_lane', { projectId, lane: targetLaneKey });
      }

      const laneObj = res.data.lane;
      if (laneObj?.name) {
        toast.success(`Switched to lane "${laneObj.name}"`, { id: 'lane-switch', duration: 1800 });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to switch lane');
    } finally {
      setIsSwitchingLane(false);
    }
  }, [flushCurrentFileSave, projectId, socket, currentUserId]);

  // Real-Time Collaboration Room, Presence & Lane Listeners
  useEffect(() => {
    if (!socket || !isConnected || !projectId || loading) return;

    socket.emit('join_project', { projectId });

    const handleRoomUsers = ({ selfSocketId: myId, users }) => {
      setSelfSocketId(myId || socket.id);
      setJoinedProjectId(projectId);
      setCollaborators(users || []);
      setRemoteCursorsMap({});
      if (activeLaneKeyRef.current && activeLaneKeyRef.current !== 'main') {
        socket.emit('switch_lane', { projectId, lane: activeLaneKeyRef.current });
      }
    };

    const handleDisconnectReset = () => {
      setJoinedProjectId(null);
    };

    const handleUserJoined = (peer) => {
      setCollaborators((prev) => {
        const filtered = prev.filter((c) => c.socketId !== peer.socketId);
        return [...filtered, peer];
      });
      if (peer.socketId !== socket.id) {
        toast.success(`${peer.user?.name || 'A teammate'} joined`, {
          id: `join-${peer.socketId}`,
          duration: 2000
        });
      }
    };

    const handleUserLeft = ({ socketId: leftId, user: leftUser }) => {
      setCollaborators((prev) => prev.filter((c) => c.socketId !== leftId));
      setRemoteCursorsMap((prev) => {
        if (!prev[leftId]) return prev;
        const copy = { ...prev };
        delete copy[leftId];
        return copy;
      });
      setTypingUsersMap((prev) => {
        if (!prev[leftId]) return prev;
        const copy = { ...prev };
        delete copy[leftId];
        return copy;
      });
      if (leftUser?.name) {
        toast(`${leftUser.name} left`, { id: `leave-${leftId}`, duration: 1800 });
      }
    };

    const handleUserLaneSwitched = ({ socketId: peerSocketId, lane }) => {
      setCollaborators((prev) =>
        prev.map((c) =>
          c.socketId === peerSocketId ? { ...c, activeLane: lane, activeFileId: null, cursor: null } : c
        )
      );
      setRemoteCursorsMap((prev) => {
        if (!prev[peerSocketId]) return prev;
        const copy = { ...prev };
        delete copy[peerSocketId];
        return copy;
      });
    };

    const handleUserFileFocus = ({ socketId: peerSocketId, fileId }) => {
      setCollaborators((prev) =>
        prev.map((c) =>
          c.socketId === peerSocketId ? { ...c, activeFileId: fileId, cursor: null } : c
        )
      );
      setRemoteCursorsMap((prev) => {
        if (!prev[peerSocketId]) return prev;
        const copy = { ...prev };
        delete copy[peerSocketId];
        return copy;
      });
    };

    const handleCursorUpdate = (payload) => {
      const { socketId: peerSocketId, fileId, cursor, selection, user: peerUser, color } = payload;
      setCollaborators((prev) =>
        prev.map((c) =>
          c.socketId === peerSocketId
            ? { ...c, activeFileId: fileId, cursor, selection }
            : c
        )
      );
      setRemoteCursorsMap((prev) => ({
        ...prev,
        [peerSocketId]: {
          socketId: peerSocketId,
          user: peerUser,
          color,
          fileId,
          cursor,
          selection
        }
      }));
    };

    const handleRemoteFileCreated = ({ file: newFile, lane }) => {
      if (!newFile) return;
      const targetLane = lane || newFile.lane || 'main';
      setLanes((prev) =>
        prev.map((l) => (l.key === targetLane ? { ...l, fileCount: (l.fileCount ?? 0) + 1 } : l))
      );

      if (targetLane !== activeLaneKeyRef.current) return;

      setFiles((prev) => (prev.some((f) => f._id === newFile._id) ? prev : [...prev, newFile]));
      setFileContents((prev) => {
        if (prev[newFile._id] !== undefined) return prev;
        fileContentsRef.current[newFile._id] = newFile.content || '';
        return { ...prev, [newFile._id]: newFile.content || '' };
      });
    };

    const handleRemoteFileRenamed = ({ file: updated, lane }) => {
      if (!updated) return;
      const targetLane = lane || updated.lane || 'main';
      if (targetLane !== activeLaneKeyRef.current) return;

      setFiles((prev) => prev.map((f) => (f._id === updated._id ? updated : f)));
      setOpenFiles((prev) => prev.map((f) => (f._id === updated._id ? updated : f)));
    };

    const handleRemoteFileDeleted = ({ fileId: deletedId, lane }) => {
      if (!deletedId) return;
      const targetLane = lane || 'main';
      setLanes((prev) =>
        prev.map((l) => (l.key === targetLane ? { ...l, fileCount: Math.max(0, (l.fileCount ?? 1) - 1) } : l))
      );

      if (targetLane !== activeLaneKeyRef.current) return;

      setFiles((prev) => prev.filter((f) => f._id !== deletedId));
      setOpenFiles((prev) => prev.filter((f) => f._id !== deletedId));
      setFileContents((prev) => {
        const copy = { ...prev };
        delete copy[deletedId];
        return copy;
      });
      delete fileContentsRef.current[deletedId];
    };

    const handleLaneCreated = ({ lane: createdLane }) => {
      if (!createdLane) return;
      setLanes((prev) => (prev.some((l) => l.key === createdLane.key) ? prev : [...prev, createdLane]));
    };

    const handleLaneDeleted = ({ laneKey, laneName }) => {
      if (!laneKey) return;
      setLanes((prev) => prev.filter((l) => l.key !== laneKey));
      if (activeLaneKeyRef.current === laneKey) {
        toast.error(`Lane "${laneName || 'Feature'}" was deleted. Switching to Main.`);
        handleSwitchLane('main');
      }
    };

    const handleLaneMerged = async ({ sourceLaneName }) => {
      // Refresh Main files if user is currently on Main lane
      if (activeLaneKeyRef.current === 'main') {
        try {
          const filesRes = await api.get(`/projects/${projectId}/files?lane=main`);
          const reloaded = filesRes.data.files || [];
          setFiles(reloaded);
          setOpenFiles((prev) =>
            prev.map((of) => reloaded.find((r) => r._id === of._id) || of)
          );
          const nextContents = {};
          reloaded.forEach((f) => {
            nextContents[f._id] = f.content || '';
          });
          fileContentsRef.current = nextContents;
          setFileContents(nextContents);
          toast.success(`"${sourceLaneName}" merged into Main`, { id: 'merge-notice' });
        } catch {
          // Ignore refresh error
        }
      }
      try {
        const lanesRes = await api.get(`/projects/${projectId}/lanes`);
        setLanes(lanesRes.data.lanes || []);
      } catch {
        // Ignore refresh error
      }
    };

    const handleProjectDeleted = ({ projectId: deletedProjectId }) => {
      if (deletedProjectId && deletedProjectId !== projectId) return;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      unsavedFilesRef.current = new Set();
      setUnsavedFiles(new Set());
      toast.error('This project was deleted by its owner.');
      navigate('/dashboard');
    };

    const handleNewMessage = (incomingMsg) => {
      if (!incomingMsg?._id) return;
      setMessages((prev) => (prev.some((m) => m._id === incomingMsg._id) ? prev : [...prev, incomingMsg]));

      const senderId = incomingMsg.sender?._id || incomingMsg.sender;
      // Clear sender's typing indicator immediately on message arrival
      setTypingUsersMap((prev) => {
        const next = {};
        let changed = false;
        Object.entries(prev).forEach(([sockId, u]) => {
          if (u._id === senderId) {
            changed = true;
          } else {
            next[sockId] = u;
          }
        });
        return changed ? next : prev;
      });

      if (!isChatOpenRef.current && senderId?.toString() !== currentUserId?.toString()) {
        setUnreadCount((c) => c + 1);
      }
    };

    const handleMessageDeleted = ({ messageId }) => {
      if (!messageId) return;
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    };

    const handleChatUserTyping = ({ socketId: typerSocketId, user: typerUser, isTyping }) => {
      if (!typerSocketId || typerSocketId === socket.id) return;
      setTypingUsersMap((prev) => {
        if (isTyping && typerUser) {
          return {
            ...prev,
            [typerSocketId]: { ...typerUser, updatedAt: Date.now() }
          };
        }
        if (!prev[typerSocketId]) return prev;
        const copy = { ...prev };
        delete copy[typerSocketId];
        return copy;
      });
    };

    // Feature 7: Shared File Real-Time Events
    const handleSharedFileUploaded = ({ file: uploadedAsset }) => {
      if (!uploadedAsset?._id) return;
      setSharedFiles((prev) =>
        prev.some((f) => f._id === uploadedAsset._id) ? prev : [uploadedAsset, ...prev]
      );
    };

    const handleSharedFileDeleted = ({ fileId: deletedAssetId }) => {
      if (!deletedAssetId) return;
      setSharedFiles((prev) => prev.filter((f) => f._id !== deletedAssetId));
    };

    // Feature 8: Todo Real-Time Events
    const handleTodoCreated = ({ todo }) => {
      if (!todo?._id) return;
      setTodos((prev) => (prev.some((t) => t._id === todo._id) ? prev : [todo, ...prev]));
    };

    const handleTodoUpdated = ({ todo }) => {
      if (!todo?._id) return;
      setTodos((prev) => prev.map((t) => (t._id === todo._id ? todo : t)));
    };

    const handleTodoDeleted = ({ todoId }) => {
      if (!todoId) return;
      setTodos((prev) => prev.filter((t) => t._id !== todoId));
    };

    const handleCollabError = ({ message }) => {
      if (message) toast.error(message);
    };

    socket.on('room_users', handleRoomUsers);
    socket.on('disconnect', handleDisconnectReset);
    socket.on('user_joined', handleUserJoined);
    socket.on('user_left', handleUserLeft);
    socket.on('user_lane_switched', handleUserLaneSwitched);
    socket.on('user_file_focus', handleUserFileFocus);
    socket.on('cursor_update', handleCursorUpdate);
    socket.on('file_created', handleRemoteFileCreated);
    socket.on('file_renamed', handleRemoteFileRenamed);
    socket.on('file_deleted', handleRemoteFileDeleted);
    socket.on('lane_created', handleLaneCreated);
    socket.on('lane_deleted', handleLaneDeleted);
    socket.on('lane_merged', handleLaneMerged);
    socket.on('project_deleted', handleProjectDeleted);
    socket.on('new_message', handleNewMessage);
    socket.on('message_deleted', handleMessageDeleted);
    socket.on('chat_user_typing', handleChatUserTyping);
    socket.on('shared_file_uploaded', handleSharedFileUploaded);
    socket.on('shared_file_deleted', handleSharedFileDeleted);
    socket.on('todo_created', handleTodoCreated);
    socket.on('todo_updated', handleTodoUpdated);
    socket.on('todo_deleted', handleTodoDeleted);
    socket.on('collab_error', handleCollabError);

    return () => {
      socket.emit('leave_project');
      socket.off('room_users', handleRoomUsers);
      socket.off('disconnect', handleDisconnectReset);
      socket.off('user_joined', handleUserJoined);
      socket.off('user_left', handleUserLeft);
      socket.off('user_lane_switched', handleUserLaneSwitched);
      socket.off('user_file_focus', handleUserFileFocus);
      socket.off('cursor_update', handleCursorUpdate);
      socket.off('file_created', handleRemoteFileCreated);
      socket.off('file_renamed', handleRemoteFileRenamed);
      socket.off('file_deleted', handleRemoteFileDeleted);
      socket.off('lane_created', handleLaneCreated);
      socket.off('lane_deleted', handleLaneDeleted);
      socket.off('lane_merged', handleLaneMerged);
      socket.off('project_deleted', handleProjectDeleted);
      socket.off('new_message', handleNewMessage);
      socket.off('message_deleted', handleMessageDeleted);
      socket.off('chat_user_typing', handleChatUserTyping);
      socket.off('shared_file_uploaded', handleSharedFileUploaded);
      socket.off('shared_file_deleted', handleSharedFileDeleted);
      socket.off('todo_created', handleTodoCreated);
      socket.off('todo_updated', handleTodoUpdated);
      socket.off('todo_deleted', handleTodoDeleted);
      socket.off('collab_error', handleCollabError);
    };
  }, [socket, isConnected, projectId, loading, navigate, handleSwitchLane, currentUserId]);

  // Window beforeunload listener to warn user of unsaved changes before leaving/refreshing
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (unsavedFiles.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [unsavedFiles]);

  // Load project metadata, Feature Lanes, and active lane files on mount
  useEffect(() => {
    let isMounted = true;

    const loadProjectData = async () => {
      try {
        setLoading(true);
        setUnreadCount(0);
        setTypingUsersMap({});
        setActiveDrawer(null);

        const [projectRes, lanesRes, messagesRes, sharedRes, todosRes] = await Promise.all([
          api.get(`/projects/${projectId}`),
          api.get(`/projects/${projectId}/lanes`),
          api.get(`/projects/${projectId}/messages?limit=50`),
          api.get(`/projects/${projectId}/shared-files`),
          api.get(`/projects/${projectId}/todos`)
        ]);
        if (!isMounted) return;

        setProject(projectRes.data.project);
        const loadedLanes = lanesRes.data.lanes || [];
        setLanes(loadedLanes);
        setMessages(messagesRes.data.messages || []);
        setHasMoreMessages(Boolean(messagesRes.data.hasMore));
        setSharedFiles(sharedRes.data.files || []);
        setTodos(todosRes.data.todos || []);

        const savedLaneKey = sessionStorage.getItem(
          getLaneStorageKey(projectId, currentUserId)
        );
        const initialLaneKey =
          savedLaneKey && loadedLanes.some((l) => l.key === savedLaneKey)
            ? savedLaneKey
            : 'main';

        activeLaneKeyRef.current = initialLaneKey;
        setActiveLaneKey(initialLaneKey);

        const filesRes = await api.get(
          `/projects/${projectId}/files?lane=${encodeURIComponent(initialLaneKey)}`
        );
        if (!isMounted) return;

        applyLoadedLaneFiles(filesRes.data.files || []);
      } catch (err) {
        console.error('Error loading project room:', err);
        toast.error(err.response?.data?.message || 'Failed to load project');
        navigate('/dashboard');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadProjectData();

    return () => {
      isMounted = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [projectId, navigate, currentUserId, applyLoadedLaneFiles]);

  const activeFile = files.find((f) => f._id === activeFileId) || null;
  const currentContent = activeFileId ? (fileContents[activeFileId] ?? activeFile?.content ?? '') : '';

  const switchToFile = (targetFileId) => {
    if (targetFileId === activeFileId) return;
    flushCurrentFileSave();
    setSelectedFileId(targetFileId);
  };

  // Remote Yjs update handler
  const handleRemoteSyncContent = useCallback((fileId, syncedContent) => {
    fileContentsRef.current[fileId] = syncedContent;
    setFileContents((prev) => {
      if (prev[fileId] === syncedContent) return prev;
      return { ...prev, [fileId]: syncedContent };
    });
    setFiles((prev) =>
      prev.map((f) => (f._id === fileId ? { ...f, content: syncedContent } : f))
    );
  }, []);

  // Debounced change handler (500ms)
  const handleCodeChange = (newVal) => {
    if (!activeFileId) return;

    const value = newVal ?? '';
    const currentTargetId = activeFileId;

    fileContentsRef.current[currentTargetId] = value;
    setFileContents((prev) => ({
      ...prev,
      [currentTargetId]: value
    }));

    const nextUnsaved = new Set(unsavedFilesRef.current);
    nextUnsaved.add(currentTargetId);
    unsavedFilesRef.current = nextUnsaved;
    setUnsavedFiles(nextUnsaved);
    setSaveStatus('unsaved');

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      saveFileContent(currentTargetId, value);
    }, 500);
  };

  const handleManualSave = () => {
    if (!activeFileId) return;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const content = fileContentsRef.current[activeFileId] ?? fileContents[activeFileId] ?? activeFile?.content ?? '';
    saveFileContent(activeFileId, content);
    toast.success('Saved', { duration: 1500, id: 'manual-save' });
  };

  // Run Code (runs strictly from current isolated lane file)
  const handleRunCode = async () => {
    if (!activeFile) {
      toast.error('Please open a file to execute');
      return;
    }

    if (unsavedFiles.has(activeFileId)) {
      handleManualSave();
    }

    const codeToRun = fileContentsRef.current[activeFileId] ?? fileContents[activeFileId] ?? activeFile.content ?? '';
    if (!codeToRun.trim()) {
      toast.error('Current file is empty');
      return;
    }

    setIsOutputOpen(true);
    setIsExecuting(true);

    try {
      const res = await api.post('/execute', {
        language: activeFile.language,
        code: codeToRun
      });

      setExecutionOutput({
        ...res.data.run,
        language: res.data.language,
        version: res.data.version,
        timestamp: Date.now()
      });

      if (res.data.run.code === 0 && !res.data.run.stderr) {
        toast.success('Execution completed', { id: 'run-toast' });
      } else {
        toast.error('Execution finished with errors', { id: 'run-toast' });
      }
    } catch (err) {
      const errorMsg = err.response?.data?.message || err.message || 'Execution failed';
      setExecutionOutput({
        stdout: '',
        stderr: errorMsg,
        output: errorMsg,
        code: 1,
        timestamp: Date.now()
      });
      toast.error(errorMsg, { id: 'run-toast' });
    } finally {
      setIsExecuting(false);
    }
  };

  const handleSelectFile = (fileId) => {
    const fileToOpen = files.find((f) => f._id === fileId);
    if (!fileToOpen) return;

    if (!openFiles.some((f) => f._id === fileId)) {
      setOpenFiles((prev) => [...prev, fileToOpen]);
    }

    switchToFile(fileId);
  };

  const handleCloseTab = (fileId) => {
    if (unsavedFilesRef.current.has(fileId)) {
      const contentToSave = fileContentsRef.current[fileId];
      if (contentToSave !== undefined) {
        saveFileContent(fileId, contentToSave);
      }
    }

    const remaining = openFiles.filter((f) => f._id !== fileId);
    setOpenFiles(remaining);

    if (activeFileId === fileId) {
      if (remaining.length > 0) {
        setSelectedFileId(remaining[remaining.length - 1]._id);
      } else {
        setSelectedFileId(null);
      }
    }
  };

  // Create new file inside active lane
  const handleCreateFile = async (fileName) => {
    try {
      const res = await api.post(`/projects/${projectId}/files`, {
        name: fileName,
        lane: activeLaneKey
      });
      const newFile = res.data.file;

      setFiles((prev) => (prev.some((f) => f._id === newFile._id) ? prev : [...prev, newFile]));
      setFileContents((prev) => ({ ...prev, [newFile._id]: newFile.content || '' }));
      fileContentsRef.current[newFile._id] = newFile.content || '';

      setOpenFiles((prev) => (prev.some((f) => f._id === newFile._id) ? prev : [...prev, newFile]));
      switchToFile(newFile._id);

      toast.success(`Created ${newFile.name}`);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create file');
      return false;
    }
  };

  const handleDeleteFile = async (fileId) => {
    try {
      await api.delete(`/files/${fileId}`);

      if (activeFileId === fileId && debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (unsavedFilesRef.current.has(fileId)) {
        const nextUnsaved = new Set(unsavedFilesRef.current);
        nextUnsaved.delete(fileId);
        unsavedFilesRef.current = nextUnsaved;
        setUnsavedFiles(nextUnsaved);
      }

      handleCloseTab(fileId);

      setFiles((prev) => prev.filter((f) => f._id !== fileId));
      setFileContents((prev) => {
        const copy = { ...prev };
        delete copy[fileId];
        return copy;
      });
      delete fileContentsRef.current[fileId];

      toast.success('File deleted');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete file');
    }
  };

  const handleRenameFile = async (fileId, newName) => {
    try {
      const res = await api.put(`/files/${fileId}/rename`, { newName });
      const updated = res.data.file;

      setFiles((prev) => prev.map((f) => (f._id === fileId ? updated : f)));
      setOpenFiles((prev) => prev.map((f) => (f._id === fileId ? updated : f)));

      toast.success(`Renamed to ${updated.name}`);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to rename file');
      return false;
    }
  };

  // Create new Feature Lane & switch directly into it
  const handleCreateLane = async (name, startEmpty) => {
    try {
      await flushCurrentFileSave();
      const res = await api.post(`/projects/${projectId}/lanes`, {
        name,
        sourceLaneKey: activeLaneKey,
        startEmpty
      });
      const created = res.data.lane;
      setLanes((prev) => (prev.some((l) => l.key === created.key) ? prev : [...prev, created]));
      await handleSwitchLane(created.key);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create feature lane');
      return false;
    }
  };

  // Merge custom Feature Lane into Main
  const handleMergeLane = async (lane) => {
    try {
      await flushCurrentFileSave();
      const res = await api.post(`/projects/${projectId}/lanes/${lane._id || lane.key}/merge`);
      toast.success(res.data.message || 'Lane merged into Main');
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to merge lane');
      return false;
    }
  };

  // Delete custom Feature Lane
  const handleDeleteLane = async (lane) => {
    try {
      const targetKey = lane.key;
      await api.delete(`/projects/${projectId}/lanes/${lane._id || lane.key}`);
      setLanes((prev) => prev.filter((l) => l.key !== targetKey));
      toast.success(`Deleted lane "${lane.name}"`);
      if (activeLaneKeyRef.current === targetKey) {
        await handleSwitchLane('main');
      }
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete lane');
      return false;
    }
  };

  // Click peer chip in CursorOverlay -> jump to their file (and lane if needed)
  const handleJumpToPeer = (peer) => {
    const peerLane = peer.activeLane || 'main';
    if (peerLane !== activeLaneKey) {
      handleSwitchLane(peerLane, peer.activeFileId);
    } else if (peer.activeFileId) {
      handleSelectFile(peer.activeFileId);
    }
  };

  // Side Drawer toggle helper ('chat' | 'files' | 'todos')
  const toggleDrawer = (drawerName) => {
    setActiveDrawer((prev) => {
      const next = prev === drawerName ? null : drawerName;
      if (next === 'chat') setUnreadCount(0);
      return next;
    });
  };

  const handleSendMessage = async (content, fileAttachment) => {
    if (socket?.connected) {
      return new Promise((resolve) => {
        let settled = false;
        const fallbackTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            toast.error('Message send timed out');
            resolve(false);
          }
        }, 6000);

        socket.emit(
          'send_message',
          { projectId, content, fileAttachment },
          (ack) => {
            if (settled) return;
            settled = true;
            clearTimeout(fallbackTimer);
            if (!ack?.success) {
              toast.error(ack?.message || 'Failed to send message');
              resolve(false);
              return;
            }
            if (ack.message?._id) {
              setMessages((prev) =>
                prev.some((m) => m._id === ack.message._id) ? prev : [...prev, ack.message]
              );
            }
            resolve(true);
          }
        );
      });
    }

    try {
      const res = await api.post(`/projects/${projectId}/messages`, {
        content,
        fileAttachment
      });
      const sent = res.data.message;
      if (sent?._id) {
        setMessages((prev) => (prev.some((m) => m._id === sent._id) ? prev : [...prev, sent]));
      }
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send message');
      return false;
    }
  };

  const handleDeleteMessage = async (messageId) => {
    try {
      await api.delete(`/projects/${projectId}/messages/${messageId}`);
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete message');
    }
  };

  const handleLoadMoreMessages = async () => {
    if (loadingMoreMessages || !hasMoreMessages || messages.length === 0) return false;
    setLoadingMoreMessages(true);
    try {
      const oldest = messages[0].createdAt;
      const res = await api.get(
        `/projects/${projectId}/messages?limit=50&before=${encodeURIComponent(oldest)}`
      );
      const older = res.data.messages || [];
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m._id));
        const uniqueOlder = older.filter((m) => !existingIds.has(m._id));
        return [...uniqueOlder, ...prev];
      });
      setHasMoreMessages(Boolean(res.data.hasMore));
      return older.length > 0;
    } catch {
      toast.error('Failed to load older messages');
      return false;
    } finally {
      setLoadingMoreMessages(false);
    }
  };

  const handleChatTyping = (isTyping) => {
    if (socket?.connected && roomJoined) {
      socket.emit('chat_typing', { projectId, isTyping });
    }
  };

  // Feature 7: Shared File handlers
  const handleSharedAssetUploaded = (asset) => {
    if (!asset?._id) return;
    setSharedFiles((prev) => (prev.some((f) => f._id === asset._id) ? prev : [asset, ...prev]));
  };

  const handleDeleteSharedAsset = async (fileId) => {
    try {
      await api.delete(`/shared-files/${fileId}`);
      setSharedFiles((prev) => prev.filter((f) => f._id !== fileId));
      toast.success('Shared file deleted');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete file');
    }
  };

  // Feature 8: Todo List handlers
  const handleCreateTodo = async ({ title, priority, assignedTo }) => {
    try {
      const res = await api.post(`/projects/${projectId}/todos`, {
        title,
        priority,
        assignedTo
      });
      const created = res.data.todo;
      if (created?._id) {
        setTodos((prev) => (prev.some((t) => t._id === created._id) ? prev : [created, ...prev]));
      }
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create task');
      return false;
    }
  };

  const handleToggleTodo = async (todo) => {
    const nextStatus = todo.status === 'done' ? 'pending' : 'done';
    try {
      const res = await api.put(`/todos/${todo._id}`, { status: nextStatus });
      if (res.data.todo) {
        setTodos((prev) => prev.map((t) => (t._id === todo._id ? res.data.todo : t)));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update task');
    }
  };

  const handleDeleteTodo = async (todoId) => {
    try {
      await api.delete(`/todos/${todoId}`);
      setTodos((prev) => prev.filter((t) => t._id !== todoId));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete task');
    }
  };

  const isCurrentUserOwner = Boolean(
    project?.owner && (project.owner._id || project.owner).toString() === currentUserId?.toString()
  );
  const isCurrentUserAdmin = Boolean(
    project?.members?.some(
      (m) => (m.user?._id || m.user || '').toString() === currentUserId?.toString() && m.role === 'admin'
    )
  );
  const canInviteMembers = isCurrentUserOwner || isCurrentUserAdmin;
  const pendingTodosCount = todos.filter((t) => t.status !== 'done').length;

  const handleSendInvite = async (e) => {
    e.preventDefault();
    const email = inviteEmail.trim();
    if (!email) return;

    setInviting(true);
    try {
      const res = await api.post(`/projects/${projectId}/invite`, {
        email,
        role: inviteRole
      });
      setGeneratedInviteUrl(res.data.inviteUrl || '');
      toast.success(res.data.message || 'Invitation created');
      setInviteEmail('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to invite teammate');
    } finally {
      setInviting(false);
    }
  };

  if (loading) {
    return (
      <div className="room-loader-container">
        <span className="spinner" style={{ width: '28px', height: '28px' }}></span>
        <span>Opening project workspace...</span>
      </div>
    );
  }

  return (
    <div className="project-room-container">
      {/* Top Navigation Bar */}
      <header className="room-header">
        <div className="room-header-left">
          <button className="room-back-btn" onClick={() => navigate('/dashboard')} title="Back to Dashboard">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Projects</span>
          </button>

          <span className="header-divider">/</span>

          <div className="room-project-info">
            <span className="room-project-name">{project?.name || 'Project'}</span>
            <BranchLane
              lanes={lanes}
              activeLaneKey={activeLaneKey}
              currentUserId={currentUserId}
              projectOwnerId={project?.owner?._id || project?.owner}
              switching={isSwitchingLane}
              onSwitchLane={handleSwitchLane}
              onCreateLane={handleCreateLane}
              onMergeLane={handleMergeLane}
              onDeleteLane={handleDeleteLane}
            />
            {activeFile && <span className="room-file-path">{activeFile.path || `/${activeFile.name}`}</span>}
          </div>
        </div>

        <div className="room-header-right">
          {/* Real-Time Collaborators Presence Bar */}
          <CursorOverlay
            collaborators={collaborators}
            selfSocketId={selfSocketId}
            isConnected={isConnected}
            files={files}
            lanes={lanes}
            activeLaneKey={activeLaneKey}
            activeFileId={activeFileId}
            onJumpToPeer={handleJumpToPeer}
          />

          {/* Members Avatars preview */}
          <div className="room-members-avatars">
            {project?.members?.slice(0, 3).map((m, idx) => (
              <div
                key={idx}
                className="room-member-chip"
                title={`${m.user?.name || 'Member'} (${m.role})`}
              >
                {(m.user?.name || 'U').charAt(0).toUpperCase()}
              </div>
            ))}
            {project?.members?.length > 3 && (
              <span className="room-member-more">+{project.members.length - 3}</span>
            )}
          </div>

          {canInviteMembers && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setGeneratedInviteUrl('');
                setIsInviteOpen(true);
              }}
              title="Invite teammate via email/link"
            >
              + Invite
            </button>
          )}

          {/* Smart Notifications Bell (Feature 9) */}
          <NotificationBell />

          {/* Toggle Shared Files Drawer (Feature 7) */}
          <button
            className={`btn btn-secondary btn-sm chat-toggle-btn ${isFilesOpen ? 'btn-active-toggle' : ''}`}
            onClick={() => toggleDrawer('files')}
            title={isFilesOpen ? 'Hide Shared Files' : 'Open Shared Files'}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path>
              <polyline points="13 2 13 9 20 9"></polyline>
            </svg>
            <span>Files</span>
            {sharedFiles.length > 0 && (
              <span className="header-count-pill">{sharedFiles.length}</span>
            )}
          </button>

          {/* Toggle Todo List Drawer (Feature 8) */}
          <button
            className={`btn btn-secondary btn-sm chat-toggle-btn ${isTodosOpen ? 'btn-active-toggle' : ''}`}
            onClick={() => toggleDrawer('todos')}
            title={isTodosOpen ? 'Hide Tasks' : 'Open Tasks'}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 11 12 14 22 4"></polyline>
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
            </svg>
            <span>Todos</span>
            {pendingTodosCount > 0 && (
              <span className="header-count-pill">{pendingTodosCount}</span>
            )}
          </button>

          {/* Toggle Team Chat Button */}
          <button
            className={`btn btn-secondary btn-sm chat-toggle-btn ${isChatOpen ? 'btn-active-toggle' : ''}`}
            onClick={() => toggleDrawer('chat')}
            title={isChatOpen ? 'Hide Team Chat' : 'Open Team Chat'}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
            </svg>
            <span>Chat</span>
            {unreadCount > 0 && (
              <span className="chat-unread-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
          </button>

          {/* Toggle Terminal Output Button */}
          <button
            className={`btn btn-secondary btn-sm ${isOutputOpen ? 'btn-active-toggle' : ''}`}
            onClick={() => setIsOutputOpen(!isOutputOpen)}
            title={isOutputOpen ? 'Hide Terminal' : 'Open Terminal'}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="4 17 10 11 4 5"></polyline>
              <line x1="12" y1="19" x2="20" y2="19"></line>
            </svg>
            <span>Terminal</span>
          </button>

          {/* Run Code Action */}
          <button
            className="btn btn-primary btn-sm btn-run-glow"
            onClick={handleRunCode}
            disabled={isExecuting || !activeFile}
            title="Execute current file in this lane (Java, JavaScript, Python)"
          >
            {isExecuting ? (
              <>
                <span className="status-spinner" style={{ width: '12px', height: '12px' }}></span>
                <span>Running...</span>
              </>
            ) : (
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="5 3 19 12 5 21 5 3"></polygon>
                </svg>
                <span>Run Code</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Studio Area */}
      <div className="room-workspace">
        {/* Left Sidebar: File Explorer */}
        <aside className="room-sidebar">
          <FileExplorer
            files={files}
            activeFileId={activeFileId}
            onSelectFile={handleSelectFile}
            onCreateFile={handleCreateFile}
            onDeleteFile={handleDeleteFile}
            onRenameFile={handleRenameFile}
          />
        </aside>

        {/* Center Editor Stage & Terminal Output */}
        <main className="room-editor-area">
          <TabBar
            openFiles={openFiles}
            activeFileId={activeFileId}
            onSelectTab={switchToFile}
            onCloseTab={handleCloseTab}
            unsavedFiles={unsavedFiles}
            saveStatus={saveStatus}
          />

          <div className="room-monaco-container">
            <CodeEditor
              file={activeFile}
              content={currentContent}
              onChange={handleCodeChange}
              onRemoteSyncContent={handleRemoteSyncContent}
              onSave={handleManualSave}
              socket={socket}
              isConnected={isConnected}
              roomJoined={roomJoined}
              projectId={projectId}
              remoteCursors={Object.values(remoteCursorsMap)}
            />
          </div>

          {/* Collapsible Terminal Output Panel */}
          <RunOutput
            output={executionOutput}
            isLoading={isExecuting}
            isOpen={isOutputOpen}
            onClose={() => setIsOutputOpen(false)}
            onClear={() => setExecutionOutput(null)}
            activeLanguage={activeFile?.language}
          />
        </main>

        {/* Right Drawers: Team Chat (F6), Shared Files (F7), Todo List (F8) */}
        <ChatPanel
          isOpen={isChatOpen}
          onClose={() => setActiveDrawer(null)}
          messages={messages}
          hasMore={hasMoreMessages}
          loadingMore={loadingMoreMessages}
          onLoadMore={handleLoadMoreMessages}
          onSendMessage={handleSendMessage}
          onDeleteMessage={handleDeleteMessage}
          onTyping={handleChatTyping}
          typingUsers={Object.values(typingUsersMap)}
          currentUserId={currentUserId}
          projectOwnerId={project?.owner?._id || project?.owner}
        />

        <FileList
          isOpen={isFilesOpen}
          onClose={() => setActiveDrawer(null)}
          projectId={projectId}
          sharedFiles={sharedFiles}
          onFileUploaded={handleSharedAssetUploaded}
          onDeleteFile={handleDeleteSharedAsset}
          currentUserId={currentUserId}
          projectOwnerId={project?.owner?._id || project?.owner}
          isCurrentUserAdmin={isCurrentUserAdmin}
        />

        <TodoPanel
          isOpen={isTodosOpen}
          onClose={() => setActiveDrawer(null)}
          todos={todos}
          project={project}
          currentUserId={currentUserId}
          isCurrentUserAdmin={isCurrentUserAdmin}
          onCreateTodo={handleCreateTodo}
          onToggleTodo={handleToggleTodo}
          onDeleteTodo={handleDeleteTodo}
        />
      </div>

      {/* Invite Teammate Modal (Feature 9) */}
      {isInviteOpen && (
        <div className="asset-preview-backdrop" onClick={() => setIsInviteOpen(false)}>
          <div className="invite-modal" onClick={(e) => e.stopPropagation()}>
            <div className="asset-preview-header">
              <span>Invite Teammate to {project?.name}</span>
              <button type="button" className="chat-close-btn" onClick={() => setIsInviteOpen(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSendInvite} className="invite-modal-body">
              <label className="form-label" htmlFor="invite-email-input">
                Teammate Email Address
              </label>
              <input
                id="invite-email-input"
                type="email"
                className="todo-input"
                placeholder="teammate@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
                autoFocus
              />

              <label className="form-label" htmlFor="invite-role-select">
                Role
              </label>
              <select
                id="invite-role-select"
                className="todo-select"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
              >
                <option value="member">Member (Code, Chat, Files, Todos)</option>
                <option value="admin">Admin (Also manage invites & moderation)</option>
              </select>

              <button type="submit" className="btn btn-primary" disabled={inviting || !inviteEmail.trim()}>
                {inviting ? 'Sending Invite...' : 'Generate & Send Invite'}
              </button>

              {generatedInviteUrl && (
                <div className="invite-link-result">
                  <span>One-time invite link (expires in 24h):</span>
                  <div className="invite-link-row">
                    <input
                      type="text"
                      readOnly
                      value={generatedInviteUrl}
                      className="todo-input"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(generatedInviteUrl);
                        toast.success('Invite link copied!');
                      }}
                    >
                      Copy
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectRoom;
