import { useRef, useEffect, useState } from 'react';
import Editor from '@monaco-editor/react';
import * as Y from 'yjs';

const sanitizeCssId = (str = '') => str.replace(/[^a-zA-Z0-9_-]/g, '');

const MonacoCollabInstance = ({
  file,
  initialContent,
  onChange,
  onRemoteSyncContent,
  onSave,
  socket,
  isConnected,
  roomJoined,
  projectId,
  remoteCursors = []
}) => {
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const [editorReady, setEditorReady] = useState(false);

  const onChangeRef = useRef(onChange);
  const onRemoteSyncRef = useRef(onRemoteSyncContent);
  const onSaveRef = useRef(onSave);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { onRemoteSyncRef.current = onRemoteSyncContent; }, [onRemoteSyncContent]);
  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);

  const yDocRef = useRef(null);
  const isSyncedRef = useRef(false);
  const pendingUpdatesRef = useRef([]);
  const hasLocalEditsBeforeSyncRef = useRef(false);
  const isRemoteApplyingRef = useRef(false);
  const decorationsRef = useRef([]);
  const cursorThrottleRef = useRef(null);
  const normalizedInitial = (initialContent || '').replace(/\r\n/g, '\n');
  const normalizedInitialRef = useRef(normalizedInitial);

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    const model = editor.getModel();
    if (model) {
      // Force LF line endings so Monaco & Yjs indices stay 100% identical
      model.setEOL(monaco.editor.EndOfLineSequence.LF);
    }

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (onSaveRef.current) {
        onSaveRef.current();
      }
    });

    setEditorReady(true);
    editor.focus();
  };

  // Fallback Ctrl+S listener on window
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (onSaveRef.current) {
          onSaveRef.current();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Monaco <-> Yjs CRDT setup for this file instance
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const fileId = file._id;

    if (!editorReady || !editor || !monaco || !fileId) return;

    const model = editor.getModel();
    if (!model) return;

    const ydoc = new Y.Doc();
    const yText = ydoc.getText('monaco');
    yDocRef.current = ydoc;
    isSyncedRef.current = false;
    pendingUpdatesRef.current = [];
    hasLocalEditsBeforeSyncRef.current = false;

    // 1. Local Monaco edits -> apply to Y.Text & notify parent
    const contentDisposable = editor.onDidChangeModelContent((event) => {
      if (isRemoteApplyingRef.current) return;

      const latestVal = model.getValue();
      if (onChangeRef.current) {
        onChangeRef.current(latestVal);
      }

      if (!isSyncedRef.current) {
        hasLocalEditsBeforeSyncRef.current = true;
        return;
      }

      ydoc.transact(() => {
        const sortedChanges = [...event.changes].sort(
          (a, b) => b.rangeOffset - a.rangeOffset
        );
        for (const change of sortedChanges) {
          if (change.rangeLength > 0) {
            yText.delete(change.rangeOffset, change.rangeLength);
          }
          if (change.text.length > 0) {
            yText.insert(change.rangeOffset, change.text);
          }
        }
      }, 'local');
    });

    // 2. Local Y.Doc updates -> broadcast binary diff over Socket.io
    const handleDocUpdate = (update, origin) => {
      if (origin === 'local' && socket?.connected && projectId) {
        socket.emit('yjs_update', {
          projectId,
          fileId,
          update
        });
      }
    };
    ydoc.on('update', handleDocUpdate);

    // 3. Remote Y.Text changes -> apply minimal edits to Monaco model
    const handleYTextObserve = (yTextEvent, transaction) => {
      if (transaction.origin === 'local') return;

      const currentModel = editor.getModel();
      if (!currentModel) return;

      isRemoteApplyingRef.current = true;
      try {
        if (transaction.origin === 'remote-sync') {
          const syncedText = yText.toString();
          const currentText = currentModel.getValue();
          if (hasLocalEditsBeforeSyncRef.current && syncedText === normalizedInitialRef.current) {
            // Preserve edits typed while offline/connecting if server doc didn't advance
            isRemoteApplyingRef.current = false;
            ydoc.transact(() => {
              if (yText.length > 0) yText.delete(0, yText.length);
              if (currentText.length > 0) yText.insert(0, currentText);
            }, 'local');
            return;
          }
          if (currentText !== syncedText) {
            currentModel.setValue(syncedText);
          }
        } else {
          let oldIndex = 0;
          const edits = [];

          for (const op of yTextEvent.delta) {
            if (op.retain !== undefined) {
              oldIndex += op.retain;
            } else if (op.delete !== undefined) {
              const startPos = currentModel.getPositionAt(oldIndex);
              const endPos = currentModel.getPositionAt(oldIndex + op.delete);
              edits.push({
                range: new monaco.Range(
                  startPos.lineNumber,
                  startPos.column,
                  endPos.lineNumber,
                  endPos.column
                ),
                text: '',
                forceMoveMarkers: true
              });
              oldIndex += op.delete;
            } else if (op.insert !== undefined && typeof op.insert === 'string') {
              const pos = currentModel.getPositionAt(oldIndex);
              const prev = edits[edits.length - 1];
              if (
                prev &&
                prev.text === '' &&
                prev.range.endLineNumber === pos.lineNumber &&
                prev.range.endColumn === pos.column
              ) {
                prev.text = op.insert;
              } else {
                edits.push({
                  range: new monaco.Range(
                    pos.lineNumber,
                    pos.column,
                    pos.lineNumber,
                    pos.column
                  ),
                  text: op.insert,
                  forceMoveMarkers: true
                });
              }
            }
          }

          if (edits.length > 0) {
            currentModel.applyEdits(edits);
          }

          const expectedText = yText.toString();
          if (currentModel.getValue() !== expectedText) {
            currentModel.setValue(expectedText);
          }
        }

        if (onRemoteSyncRef.current) {
          onRemoteSyncRef.current(fileId, currentModel.getValue());
        }
      } finally {
        isRemoteApplyingRef.current = false;
      }
    };
    yText.observe(handleYTextObserve);

    // 4. Socket listeners for Yjs snapshot & incremental updates
    const handleSyncStep = ({ fileId: incomingFileId, update }) => {
      if (incomingFileId !== fileId || !update) return;
      Y.applyUpdate(ydoc, new Uint8Array(update), 'remote-sync');
      isSyncedRef.current = true;
      hasLocalEditsBeforeSyncRef.current = false;

      if (pendingUpdatesRef.current.length > 0) {
        const queued = pendingUpdatesRef.current;
        pendingUpdatesRef.current = [];
        for (const qUpdate of queued) {
          Y.applyUpdate(ydoc, qUpdate, 'remote');
        }
      }
    };

    const handleRemoteUpdate = ({ fileId: incomingFileId, update }) => {
      if (incomingFileId !== fileId || !update) return;
      const bin = new Uint8Array(update);
      if (!isSyncedRef.current) {
        pendingUpdatesRef.current.push(bin);
        return;
      }
      Y.applyUpdate(ydoc, bin, 'remote');
    };

    if (socket) {
      socket.on('yjs_sync_step', handleSyncStep);
      socket.on('yjs_update', handleRemoteUpdate);
    }

    // 5. Broadcast local cursor & selection movement (throttled)
    const cursorDisposable = editor.onDidChangeCursorSelection((e) => {
      if (!socket?.connected || !projectId) return;

      if (cursorThrottleRef.current) {
        clearTimeout(cursorThrottleRef.current);
      }

      const sel = e.selection;
      const cursor = {
        lineNumber: sel.positionLineNumber,
        column: sel.positionColumn
      };
      const selection = {
        startLineNumber: sel.startLineNumber,
        startColumn: sel.startColumn,
        endLineNumber: sel.endLineNumber,
        endColumn: sel.endColumn
      };

      cursorThrottleRef.current = setTimeout(() => {
        if (socket?.connected) {
          socket.emit('cursor_move', {
            projectId,
            fileId,
            cursor,
            selection
          });
        }
      }, 45);
    });

    return () => {
      contentDisposable.dispose();
      cursorDisposable.dispose();
      if (cursorThrottleRef.current) {
        clearTimeout(cursorThrottleRef.current);
      }
      if (socket) {
        socket.off('yjs_sync_step', handleSyncStep);
        socket.off('yjs_update', handleRemoteUpdate);
      }
      yText.unobserve(handleYTextObserve);
      ydoc.off('update', handleDocUpdate);
      ydoc.destroy();
      yDocRef.current = null;
      isSyncedRef.current = false;
      pendingUpdatesRef.current = [];
    };
  }, [editorReady, file._id, socket, projectId]);

  // Emit join_file only AFTER both editor is mounted and project room handshake completed
  useEffect(() => {
    if (editorReady && file._id && socket?.connected && isConnected && roomJoined && projectId) {
      socket.emit('join_file', { projectId, fileId: file._id });
    }
  }, [editorReady, file._id, socket, isConnected, roomJoined, projectId]);

  // Render colored remote cursors & selections inside Monaco
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editorReady || !editor || !monaco || !file._id) return;

    const model = editor.getModel();
    if (!model) return;

    let styleEl = document.getElementById('devsync-remote-cursors-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'devsync-remote-cursors-style';
      document.head.appendChild(styleEl);
    }

    const lineCount = model.getLineCount();
    const clampPos = (ln, col) => {
      const safeLine = Math.max(1, Math.min(ln, lineCount));
      const maxCol = model.getLineMaxColumn(safeLine);
      const safeCol = Math.max(1, Math.min(col, maxCol));
      return { lineNumber: safeLine, column: safeCol };
    };

    const cssRules = [];
    const newDecorations = [];

    remoteCursors.forEach((peer) => {
      if (!peer.cursor || peer.fileId !== file._id) return;

      const safeId = sanitizeCssId(peer.socketId);
      const hex = peer.color?.hex || '#10b981';
      const light = peer.color?.light || 'rgba(16, 185, 129, 0.22)';
      const peerName = (peer.user?.name || 'User').replace(/["\\]/g, '');

      cssRules.push(`
        .remote-cursor-${safeId} {
          border-left: 2px solid ${hex} !important;
          margin-left: -1px;
          position: relative;
        }
        .remote-cursor-label-${safeId}::after {
          content: "${peerName}";
          position: absolute;
          top: -16px;
          left: 0;
          background: ${hex};
          color: #09090b;
          font-size: 10px;
          font-weight: 700;
          padding: 0 5px;
          border-radius: 3px 3px 3px 0;
          white-space: nowrap;
          pointer-events: none;
          z-index: 20;
          line-height: 15px;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4);
        }
        .remote-selection-${safeId} {
          background-color: ${light} !important;
          border-radius: 2px;
        }
      `);

      const { lineNumber, column } = clampPos(peer.cursor.lineNumber, peer.cursor.column);
      newDecorations.push({
        range: new monaco.Range(lineNumber, column, lineNumber, column),
        options: {
          className: `remote-cursor-${safeId} remote-cursor-label-${safeId}`,
          hoverMessage: { value: `**${peerName}** (Ln ${lineNumber}, Col ${column})` },
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
        }
      });

      if (peer.selection) {
        const start = clampPos(peer.selection.startLineNumber, peer.selection.startColumn);
        const end = clampPos(peer.selection.endLineNumber, peer.selection.endColumn);
        const hasRange = start.lineNumber !== end.lineNumber || start.column !== end.column;
        if (hasRange) {
          newDecorations.push({
            range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
            options: {
              className: `remote-selection-${safeId}`,
              hoverMessage: { value: `Selected by **${peerName}**` }
            }
          });
        }
      }
    });

    styleEl.textContent = cssRules.join('\n');
    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, newDecorations);
  }, [editorReady, file._id, remoteCursors]);

  return (
    <div className="code-editor-wrapper">
      <Editor
        height="100%"
        width="100%"
        theme="vs-dark"
        path={file._id}
        language={file.language || 'plaintext'}
        defaultValue={normalizedInitial}
        onMount={handleEditorDidMount}
        loading={
          <div className="editor-loader">
            <span className="spinner"></span>
            <span>Loading editor...</span>
          </div>
        }
        options={{
          fontSize: 14,
          fontFamily: "'Fira Code', 'Cascadia Code', Consolas, 'Courier New', monospace",
          fontLigatures: true,
          lineNumbers: 'on',
          roundedSelection: false,
          scrollBeyondLastLine: false,
          readOnly: false,
          automaticLayout: true,
          tabSize: 2,
          wordWrap: 'on',
          minimap: {
            enabled: true,
            scale: 0.85
          },
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          smoothScrolling: true,
          formatOnPaste: true,
          padding: { top: 16, bottom: 12 }
        }}
      />
    </div>
  );
};

const CodeEditor = (props) => {
  const { file, content } = props;

  if (!file) {
    return (
      <div className="editor-empty-state">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
        <h3>No file selected</h3>
        <p>Choose a file from the explorer on the left or create a new one to begin editing.</p>
      </div>
    );
  }

  // Keyed by file._id so each file mount has isolated Monaco/Yjs lifecycle and zero stale state
  return <MonacoCollabInstance key={file._id} {...props} initialContent={content} />;
};

export default CodeEditor;
