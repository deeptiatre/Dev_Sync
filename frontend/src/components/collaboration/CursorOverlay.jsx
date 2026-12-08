/**
 * Collaborator Presence & Cursor Overlay Bar
 * Displays live connected teammates, their assigned cursor colors,
 * active feature lane, active file, and current cursor coordinates.
 */
const CursorOverlay = ({
  collaborators = [],
  selfSocketId,
  isConnected,
  files = [],
  lanes = [],
  activeLaneKey = 'main',
  activeFileId,
  onJumpToPeer
}) => {
  // Remote peers (excluding current client)
  const remotePeers = collaborators.filter((c) => c.socketId !== selfSocketId);

  const getFileName = (fileId) => {
    if (!fileId) return null;
    const match = files.find((f) => f._id === fileId);
    return match ? match.name : null;
  };

  const getLaneName = (laneKey) => {
    if (!laneKey || laneKey === 'main') return 'Main';
    const match = lanes.find((l) => l.key === laneKey);
    return match ? match.name : 'Lane';
  };

  return (
    <div className="collab-presence-bar" aria-label="Live collaborators">
      <div
        className={`collab-status-pill ${isConnected ? 'connected' : 'offline'}`}
        title={isConnected ? 'Real-time Yjs sync active' : 'Reconnecting to collaboration server...'}
      >
        <span className="collab-pulse-dot"></span>
        <span>{isConnected ? 'Live Sync' : 'Offline'}</span>
      </div>

      {remotePeers.length > 0 && (
        <div className="collab-peers-list">
          {remotePeers.map((peer) => {
            const colorHex = peer.color?.hex || '#10b981';
            const peerLaneKey = peer.activeLane || 'main';
            const isSameLane = peerLaneKey === activeLaneKey;
            const peerFileName = isSameLane ? getFileName(peer.activeFileId) : getLaneName(peerLaneKey);
            const isSameFile = isSameLane && peer.activeFileId && peer.activeFileId === activeFileId;
            const cursorText = isSameFile && peer.cursor
              ? `Ln ${peer.cursor.lineNumber}:${peer.cursor.column}`
              : peerFileName || 'Viewing project';

            return (
              <button
                key={peer.socketId}
                type="button"
                className={`collab-peer-badge ${isSameFile ? 'same-file' : ''}`}
                style={{
                  borderColor: `${colorHex}55`,
                  backgroundColor: `${colorHex}14`
                }}
                onClick={() => {
                  if (onJumpToPeer) {
                    onJumpToPeer(peer);
                  }
                }}
                title={
                  isSameLane
                    ? `${peer.user?.name} is in ${getLaneName(peerLaneKey)} — click to follow`
                    : `${peer.user?.name} is in lane "${getLaneName(peerLaneKey)}" — click to switch lane`
                }
              >
                <span
                  className="collab-peer-dot"
                  style={{ backgroundColor: colorHex }}
                ></span>
                <span className="collab-peer-name">{peer.user?.name || 'Developer'}</span>
                <span className="collab-peer-meta">{cursorText}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CursorOverlay;
