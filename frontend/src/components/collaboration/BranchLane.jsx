import { useState, useRef, useEffect } from 'react';
import { toast } from 'react-hot-toast';

const VALID_LANE_REGEX = /^[a-zA-Z0-9 _\-.]+$/;

const BranchLane = ({
  lanes = [],
  activeLaneKey = 'main',
  currentUserId,
  projectOwnerId,
  switching = false,
  onSwitchLane,
  onCreateLane,
  onMergeLane,
  onDeleteLane
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newLaneName, setNewLaneName] = useState('');
  const [cloneCurrent, setCloneCurrent] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const dropdownRef = useRef(null);

  const activeLane = lanes.find((l) => l.key === activeLaneKey) || lanes[0] || { name: 'Main', key: 'main', isDefault: true };

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
        setIsCreating(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsCreating(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  const canManageLane = (lane) => {
    if (!lane || lane.isDefault || lane.key === 'main') return false;
    const creatorId = lane.createdBy?._id || lane.createdBy;
    return (
      (projectOwnerId && currentUserId && projectOwnerId.toString() === currentUserId.toString()) ||
      (creatorId && currentUserId && creatorId.toString() === currentUserId.toString())
    );
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const trimmed = newLaneName.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      toast.error('Lane name must be 2 to 40 characters');
      return;
    }
    if (!VALID_LANE_REGEX.test(trimmed)) {
      toast.error('Use only letters, numbers, spaces, hyphens, underscores, or dots');
      return;
    }

    setBusyAction(true);
    const ok = await onCreateLane(trimmed, !cloneCurrent);
    setBusyAction(false);
    if (ok) {
      setNewLaneName('');
      setIsCreating(false);
      setIsOpen(false);
    }
  };

  return (
    <div className="branch-lane-wrapper" ref={dropdownRef}>
      <button
        type="button"
        className={`branch-lane-trigger ${activeLane.key !== 'main' ? 'isolated' : ''}`}
        onClick={() => setIsOpen((prev) => !prev)}
        disabled={switching}
        title="Switch or create isolated Feature Lane"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="6" y1="3" x2="6" y2="15"></line>
          <circle cx="18" cy="6" r="3"></circle>
          <circle cx="6" cy="18" r="3"></circle>
          <path d="M18 9a9 9 0 0 1-9 9"></path>
        </svg>
        <span className="branch-lane-label">{activeLane.name}</span>
        {activeLane.key !== 'main' && <span className="branch-lane-tag">Isolated</span>}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>

      {isOpen && (
        <div className="branch-lane-menu">
          <div className="branch-lane-menu-header">
            <span>Feature Lanes</span>
            <button
              type="button"
              className="branch-new-toggle"
              onClick={() => setIsCreating((prev) => !prev)}
            >
              {isCreating ? 'Cancel' : '+ New Lane'}
            </button>
          </div>

          {isCreating && (
            <form onSubmit={handleCreateSubmit} className="branch-lane-form">
              <input
                type="text"
                className="branch-lane-input"
                placeholder="e.g. Payment Gateway"
                value={newLaneName}
                onChange={(e) => setNewLaneName(e.target.value)}
                autoFocus
                maxLength={40}
              />
              <label className="branch-lane-checkbox">
                <input
                  type="checkbox"
                  checked={cloneCurrent}
                  onChange={(e) => setCloneCurrent(e.target.checked)}
                />
                <span>Clone files from "{activeLane.name}"</span>
              </label>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                style={{ width: '100%' }}
                disabled={busyAction}
              >
                {busyAction ? 'Creating...' : 'Create & Switch'}
              </button>
            </form>
          )}

          <div className="branch-lane-list">
            {lanes.map((lane) => {
              const isSelected = lane.key === activeLaneKey;
              const manageable = canManageLane(lane);

              return (
                <div
                  key={lane.key}
                  className={`branch-lane-item ${isSelected ? 'active' : ''}`}
                  onClick={() => {
                    if (!isSelected && !switching) {
                      onSwitchLane(lane.key);
                    }
                    setIsOpen(false);
                  }}
                >
                  <div className="branch-lane-item-info">
                    <div className="branch-lane-item-title">
                      <span className={`branch-dot ${lane.isDefault ? 'main' : 'feature'}`}></span>
                      <span className="branch-name">{lane.name}</span>
                      {isSelected && <span className="branch-active-check">Active</span>}
                    </div>
                    <span className="branch-lane-meta">
                      {lane.fileCount ?? 0} file{(lane.fileCount ?? 0) === 1 ? '' : 's'}
                      {lane.createdBy?.name && !lane.isDefault ? ` · by ${lane.createdBy.name}` : ''}
                    </span>
                  </div>

                  {manageable && (
                    <div className="branch-lane-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="branch-action-btn merge"
                        title={`Merge "${lane.name}" into Main`}
                        disabled={busyAction}
                        onClick={async () => {
                          if (!window.confirm(`Merge all files from "${lane.name}" into Main? Existing Main files with matching paths will be updated.`)) {
                            return;
                          }
                          setBusyAction(true);
                          await onMergeLane(lane);
                          setBusyAction(false);
                          setIsOpen(false);
                        }}
                      >
                        Merge
                      </button>
                      <button
                        type="button"
                        className="branch-action-btn danger"
                        title={`Delete "${lane.name}"`}
                        disabled={busyAction}
                        onClick={async () => {
                          if (!window.confirm(`Delete feature lane "${lane.name}" and all its isolated files?`)) {
                            return;
                          }
                          setBusyAction(true);
                          await onDeleteLane(lane);
                          setBusyAction(false);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default BranchLane;
