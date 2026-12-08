import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import api from '../services/api';
import { useAuth } from './authContext';
import { useSocket } from './SocketContext';

const NotificationContext = createContext({
  notifications: [],
  unreadCount: 0,
  markAsRead: async () => {},
  markAllAsRead: async () => {},
  refreshNotifications: async () => {}
});

export const NotificationProvider = ({ children }) => {
  const { user, loading } = useAuth();
  const { socket } = useSocket();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get('/notifications');
      setNotifications(res.data.notifications || []);
      setUnreadCount(res.data.unreadCount || 0);
    } catch {
      // Ignore background fetch failures
    }
  }, [user]);

  useEffect(() => {
    if (loading) return;
    if (!user) return;

    let cancelled = false;
    api.get('/notifications')
      .then((res) => {
        if (cancelled) return;
        setNotifications(res.data.notifications || []);
        setUnreadCount(res.data.unreadCount || 0);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [user, loading]);

  useEffect(() => {
    if (!socket || !user) return;

    const handleNewNotification = (notif) => {
      if (!notif?._id) return;
      setNotifications((prev) => {
        if (prev.some((n) => n._id === notif._id)) return prev;
        return [notif, ...prev].slice(0, 50);
      });
      setUnreadCount((c) => c + 1);
      toast(notif.message || notif.title || 'New notification', {
        id: `notif-${notif._id}`,
        duration: 3500
      });
    };

    socket.on('new_notification', handleNewNotification);
    return () => {
      socket.off('new_notification', handleNewNotification);
    };
  }, [socket, user]);

  const markAsRead = useCallback(async (notifId) => {
    if (!notifId) return;
    const target = notifications.find((n) => n._id === notifId);
    if (!target || target.isRead) return;

    setNotifications((prev) =>
      prev.map((n) => (n._id === notifId ? { ...n, isRead: true } : n))
    );
    setUnreadCount((c) => Math.max(0, c - 1));

    try {
      await api.put(`/notifications/${notifId}/read`);
    } catch {
      // Silently recover on next refresh
    }
  }, [notifications]);

  const markAllAsRead = useCallback(async () => {
    if (unreadCount === 0) return;

    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);

    try {
      await api.put('/notifications/read-all');
    } catch {
      toast.error('Failed to mark notifications as read');
      refreshNotifications();
    }
  }, [unreadCount, refreshNotifications]);

  const visibleNotifications = user ? notifications : [];
  const visibleUnread = user ? unreadCount : 0;

  return (
    <NotificationContext.Provider
      value={{
        notifications: visibleNotifications,
        unreadCount: visibleUnread,
        markAsRead,
        markAllAsRead,
        refreshNotifications
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useNotifications = () => useContext(NotificationContext);
