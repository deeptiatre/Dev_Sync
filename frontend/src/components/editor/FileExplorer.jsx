import { useState } from 'react';
import { getFileInfo } from '../../utils/languageDetector';
import { toast } from 'react-hot-toast';

const VALID_FILENAME_REGEX = /^[a-zA-Z0-9_\-. ]+$/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

const validateFileName = (name) => {
  if (!name || !name.trim()) return "File name cannot be empty";
  const trimmed = name.trim();
  if (trimmed.length > 100) return "File name cannot exceed 100 characters";
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    return "Special path characters like '..' and slashes are not allowed";
  }
  if (!VALID_FILENAME_REGEX.test(trimmed)) {
    return "File name can only contain letters, numbers, hyphens, underscores, and dots";
  }
  if (trimmed === '.' || trimmed === '..') {
    return "Invalid file name";
  }
  if (WINDOWS_RESERVED.test(trimmed)) {
    return `"${trimmed}" is a reserved system name`;
  }
  return null;
};

const FileExplorer = ({
  files = [],
  activeFileId,
  onSelectFile,
  onCreateFile,
  onDeleteFile,
  onRenameFile
}) => {
  const [isCreating, setIsCreating] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [renamingFileId, setRenamingFileId] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  const handleStartCreate = () => {
    setIsCreating(true);
    setNewFileName('');
  };

  const handleCancelCreate = () => {
    setIsCreating(false);
    setNewFileName('');
  };

  const handleConfirmCreate = async (e) => {
    e?.preventDefault();
    const trimmed = newFileName.trim();
    if (!trimmed) {
      handleCancelCreate();
      return;
    }
    const validationError = validateFileName(trimmed);
    if (validationError) {
      toast.error(validationError);
      return;
    }

    const success = await onCreateFile(trimmed);
    if (success) {
      setIsCreating(false);
      setNewFileName('');
    }
  };

  const handleStartRename = (file, e) => {
    e.stopPropagation();
    setRenamingFileId(file._id);
    setRenameValue(file.name);
  };

  const handleCancelRename = () => {
    setRenamingFileId(null);
    setRenameValue('');
  };

  const handleConfirmRename = async (fileId, e) => {
    e?.preventDefault();
    const trimmed = renameValue.trim();
    if (!trimmed) {
      handleCancelRename();
      return;
    }
    const validationError = validateFileName(trimmed);
    if (validationError) {
      toast.error(validationError);
      return;
    }

    const success = await onRenameFile(fileId, trimmed);
    if (success) {
      setRenamingFileId(null);
      setRenameValue('');
    }
  };

  return (
    <div className="file-explorer-container">
      {/* Explorer Header */}
      <div className="explorer-header">
        <span className="explorer-title">FILES</span>
        <button
          className="explorer-add-btn"
          onClick={handleStartCreate}
          title="New file"
          aria-label="New file"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
        </button>
      </div>

      {/* Inline File Creator Input */}
      {isCreating && (
        <form onSubmit={handleConfirmCreate} className="explorer-inline-form">
          <input
            type="text"
            className="explorer-inline-input"
            placeholder="e.g. script.js, index.html"
            value={newFileName}
            onChange={(e) => setNewFileName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') handleCancelCreate();
            }}
            autoFocus
          />
          <div className="explorer-inline-actions">
            <button type="submit" className="inline-action-btn check" title="Create">
              ✓
            </button>
            <button type="button" className="inline-action-btn cancel" onClick={handleCancelCreate} title="Cancel">
              ✕
            </button>
          </div>
        </form>
      )}

      {/* Files List */}
      <div className="explorer-file-list">
        {files.length === 0 && !isCreating ? (
          <div className="explorer-empty">
            <span>No files yet.</span>
            <button className="btn btn-secondary btn-sm" onClick={handleStartCreate} style={{ marginTop: '0.5rem' }}>
              + Create File
            </button>
          </div>
        ) : (
          files.map((file) => {
            const isActive = file._id === activeFileId;
            const fileInfo = getFileInfo(file.name);
            const isRenaming = renamingFileId === file._id;

            if (isRenaming) {
              return (
                <form
                  key={file._id}
                  onSubmit={(e) => handleConfirmRename(file._id, e)}
                  className="explorer-inline-form"
                >
                  <input
                    type="text"
                    className="explorer-inline-input"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') handleCancelRename();
                    }}
                    autoFocus
                  />
                  <div className="explorer-inline-actions">
                    <button type="submit" className="inline-action-btn check" title="Save">
                      ✓
                    </button>
                    <button type="button" className="inline-action-btn cancel" onClick={handleCancelRename} title="Cancel">
                      ✕
                    </button>
                  </div>
                </form>
              );
            }

            return (
              <div
                key={file._id}
                className={`explorer-file-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelectFile(file._id)}
                title={file.path || file.name}
              >
                <span
                  className="file-badge"
                  style={{ backgroundColor: fileInfo.color + '22', color: fileInfo.color }}
                >
                  {fileInfo.label}
                </span>

                <span className="file-name">{file.name}</span>

                <div className="file-item-actions">
                  <button
                    className="file-action-btn"
                    onClick={(e) => handleStartRename(file, e)}
                    title="Rename file"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 20h9"></path>
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                    </svg>
                  </button>

                  <button
                    className="file-action-btn danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`Delete ${file.name}?`)) {
                        onDeleteFile(file._id);
                      }
                    }}
                    title="Delete file"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default FileExplorer;
