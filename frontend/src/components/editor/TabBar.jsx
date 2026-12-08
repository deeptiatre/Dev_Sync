import { getFileInfo } from '../../utils/languageDetector';

const TabBar = ({
  openFiles = [],
  activeFileId,
  onSelectTab,
  onCloseTab,
  unsavedFiles = new Set(),
  saveStatus = 'saved'
}) => {
  if (openFiles.length === 0) {
    return null;
  }

  return (
    <div className="tabbar-container">
      <div className="tabbar-tabs">
        {openFiles.map((file) => {
          const isActive = file._id === activeFileId;
          const isUnsaved = unsavedFiles.has(file._id);
          const fileInfo = getFileInfo(file.name);

          return (
            <div
              key={file._id}
              className={`tab-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(file._id)}
              title={file.path || file.name}
            >
              <span 
                className="tab-lang-badge" 
                style={{ backgroundColor: fileInfo.color + '22', color: fileInfo.color }}
              >
                {fileInfo.label}
              </span>
              <span className="tab-name">{file.name}</span>
              
              {isUnsaved ? (
                <span className="tab-unsaved-dot" title="Unsaved changes"></span>
              ) : null}

              <button
                className="tab-close-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(file._id);
                }}
                title="Close tab"
                aria-label={`Close ${file.name}`}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
          );
        })}
      </div>

      {/* Save Status Indicator */}
      <div className="tabbar-status">
        {saveStatus === 'saving' && (
          <span className="status-badge saving">
            <span className="status-spinner"></span>
            <span>Saving...</span>
          </span>
        )}
        {saveStatus === 'unsaved' && (
          <span className="status-badge unsaved">
            <span className="status-dot"></span>
            <span>Unsaved</span>
          </span>
        )}
        {saveStatus === 'saved' && (
          <span className="status-badge saved">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>Saved</span>
          </span>
        )}
      </div>
    </div>
  );
};

export default TabBar;
