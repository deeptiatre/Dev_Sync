import { createContext, useContext, useEffect, useState } from 'react';
import socket from '../services/socket';
import api from '../services/api';
import { useAuth } from './authContext';

const SocketContext = createContext({
  socket: null,
  isConnected: false
});

export const SocketProvider = ({ children }) => {
  const { user, loading } = useAuth();
  const [isConnected, setIsConnected] = useState(socket.connected);

  useEffect(() => {
    if (loading) return;

    let cancelled = false;
    const handleConnect = () => setIsConnected(true);
    const handleDisconnect = () => setIsConnected(false);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);

    const connectWithToken = async () => {
      try {
        const { data } = await api.get('/auth/socket-token');
        if (!cancelled && data?.token) {
          socket.auth = { token: data.token };
          if (!socket.connected) {
            socket.connect();
          }
        }
      } catch {
        // Session invalid/expired; keep socket disconnected
      }
    };

    if (user) {
      if (!socket.connected) {
        connectWithToken();
      }
    } else {
      socket.auth = {};
      if (socket.connected) {
        socket.disconnect();
      }
    }

    return () => {
      cancelled = true;
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
    };
  }, [user, loading]);

  const effectiveConnected = Boolean(user) && isConnected;

  return (
    <SocketContext.Provider value={{ socket, isConnected: effectiveConnected }}>
      {children}
    </SocketContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSocket = () => useContext(SocketContext);
