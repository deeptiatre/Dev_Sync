import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../../services/api';
import { useNotifications } from '../../contexts/NotificationContext';
import NotificationList from './NotificationList';

const NotificationBell = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const wrapperRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const handleSelectNotification = async (notif) => {
    await markAsRead(notif._id);
    setIsOpen(false);

    // If invite has explicit /invite?token=... URL, follow it directly
    if (notif.actionUrl && notif.actionUrl.startsWith('/')) {
      navigate(notif.actionUrl);
      return;
    }

    const targetProjectId = notif.project?._id || notif.project;
    if (!targetProjectId) return;

    // Fallback for invite notifications without actionUrl: accept active invite directly
    if (notif.type === 'invite') {
      try {
        const res = await api.post('/invites/accept-project', { projectId: targetProjectId });
        toast.success(res.data.message || 'Joined project!', { id: 'invite-joined' });
        navigate(`/projects/${res.data.projectId || targetProjectId}`);
      } catch (err) {
        toast.error(err.response?.data?.message || 'Unable to accept project invite');
      }
      return;
    }

    navigate(`/projects/${targetProjectId}`);
  };

  return (
    <div className="notif-bell-wrapper" ref={wrapperRef}>
      <button
        type="button"
        className={`notif-bell-btn ${isOpen ? 'active' : ''}`}
        onClick={() => setIsOpen((prev) => !prev)}
        title="Notifications"
        aria-label="Notifications"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
        {unreadCount > 0 && (
          <span className="notif-bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {isOpen && (
        <NotificationList
          notifications={notifications}
          unreadCount={unreadCount}
          onSelectNotification={handleSelectNotification}
          onMarkAllRead={markAllAsRead}
        />
      )}
    </div>
  );
};

export default NotificationBell;
