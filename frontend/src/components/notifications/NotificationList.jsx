const formatRelativeTime = (iso) => {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
};

const getTypeMeta = (type) => {
  switch (type) {
    case 'mention': return { label: 'Mention', cls: 'mention' };
    case 'task_update': return { label: 'Task', cls: 'task' };
    case 'file_upload': return { label: 'File', cls: 'file' };
    case 'invite': return { label: 'Invite', cls: 'invite' };
    default: return { label: 'Alert', cls: 'task' };
  }
};

const NotificationList = ({
  notifications = [],
  unreadCount = 0,
  onSelectNotification,
  onMarkAllRead
}) => {
  return (
    <div className="notif-dropdown">
      <div className="notif-dropdown-header">
        <span>Notifications</span>
        {unreadCount > 0 && (
          <button
            type="button"
            className="notif-mark-all-btn"
            onClick={onMarkAllRead}
          >
            Mark all read
          </button>
        )}
      </div>

      <div className="notif-dropdown-list">
        {notifications.length === 0 ? (
          <div className="notif-empty">
            <p>You're all caught up!</p>
            <span>Mentions, task updates, and file uploads appear here.</span>
          </div>
        ) : (
          notifications.map((n) => {
            const meta = getTypeMeta(n.type);
            return (
              <button
                key={n._id}
                type="button"
                className={`notif-item ${n.isRead ? '' : 'unread'}`}
                onClick={() => onSelectNotification(n)}
              >
                <div className="notif-item-top">
                  <span className={`notif-type-badge ${meta.cls}`}>{meta.label}</span>
                  <span className="notif-time">{formatRelativeTime(n.createdAt)}</span>
                  {!n.isRead && <span className="notif-unread-dot"></span>}
                </div>
                <p className="notif-message">{n.message}</p>
                {n.type === 'invite' ? (
                  <span className="notif-project-tag" style={{ color: '#fbbf24', fontWeight: 600 }}>
                    Click to accept &amp; join →
                  </span>
                ) : n.project?.name ? (
                  <span className="notif-project-tag">in {n.project.name}</span>
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

export default NotificationList;
