import { createContext, useContext, useState, useEffect } from "react";
import api from "../services/api";

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Normalize user object so both `_id` and `id` are always populated
  const normalizeUser = (userData) => {
    if (!userData) return null;
    const resolvedId = userData._id || userData.id;
    return {
      ...userData,
      _id: resolvedId,
      id: resolvedId,
    };
  };

  // Check authenticated session on initial mount / page refresh
  // Uses secure HTTP-only cookies sent via `withCredentials: true`
  useEffect(() => {
    const checkUser = async () => {
      try {
        const res = await api.get("/auth/me");
        const rawUser = res.data.user || res.data;
        setUser(normalizeUser(rawUser));
      } catch {
        // Not authenticated or session expired
        setUser(null);
      } finally {
        // Purge any legacy token from localStorage to prevent XSS exposure
        localStorage.removeItem("token");
        setLoading(false);
      }
    };

    checkUser();
  }, []);

  // Login action (cookie is set securely by server as httpOnly)
  const login = async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    const rawUser = res.data.user || res.data;
    const authenticatedUser = normalizeUser(rawUser);
    setUser(authenticatedUser);
    localStorage.removeItem("token"); // Ensure localStorage remains clean
    return res.data;
  };

  // Register action (cookie is set securely by server as httpOnly)
  const register = async (name, email, password) => {
    const res = await api.post("/auth/register", { name, email, password });
    const rawUser = res.data.user || res.data;
    const registeredUser = normalizeUser(rawUser);
    setUser(registeredUser);
    localStorage.removeItem("token");
    return res.data;
  };

  // Logout action (calls server to revoke token and clear cookie)
  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } catch (err) {
      console.warn("Logout error:", err);
    } finally {
      localStorage.removeItem("token");
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, login, register, logout, loading, setUser }}>
      {children}
    </AuthContext.Provider>
  );
};

// Custom hook to access authentication
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
