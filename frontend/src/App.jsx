import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/authContext";
import { SocketProvider } from "./contexts/SocketContext";
import { NotificationProvider } from "./contexts/NotificationContext";
import Login from "./pages/login";
import Register from "./pages/register";
import Dashboard from "./pages/dashboard/Dashboard";
import ProjectRoom from "./pages/ProjectRoom";
import InviteAccept from "./pages/InviteAccept";
import { Toaster } from "react-hot-toast";
import CreateProject from "./components/CreateProject/CreateProject";

// Loading component for smooth transitions
const PageLoader = () => (
  <div style={{
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    height: "100vh",
    backgroundColor: "var(--bg-primary)",
    color: "var(--text-secondary)",
    gap: "0.75rem",
    fontFamily: "var(--font-sans)"
  }}>
    <span className="spinner" style={{ width: "24px", height: "24px", borderWidth: "3px" }}></span>
    <span>Loading DevSync...</span>
  </div>
);

// Protected Route — login ke bina andar nahi
const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
};

// Public Route — already logged-in users are redirected safely (respecting invite redirects)
const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();
  const [searchParams] = useSearchParams();
  if (loading) return <PageLoader />;
  if (user) {
    const raw = searchParams.get("redirect") || "";
    const target = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard";
    return <Navigate to={target} replace />;
  }
  return children;
};

const App = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SocketProvider>
          <NotificationProvider>
            <Toaster
          position="top-right"
          toastOptions={{
            style: {
              background: "#18181b",
              color: "#fafafa",
              border: "1px solid #27272a",
              borderRadius: "10px",
              fontSize: "0.875rem",
            },
            success: {
              iconTheme: {
                primary: "#10b981",
                secondary: "#18181b",
              },
            },
            error: {
              iconTheme: {
                primary: "#ef4444",
                secondary: "#18181b",
              },
            },
          }}
        />
        <Routes>
          <Route
            path="/login"
            element={
              <PublicRoute>
                <Login />
              </PublicRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicRoute>
                <Register />
              </PublicRoute>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/create-project"
            element={
              <ProtectedRoute>
                <CreateProject />
              </ProtectedRoute>
            }
          />
          <Route
            path="/projects/:id"
            element={
              <ProtectedRoute>
                <ProjectRoom />
              </ProtectedRoute>
            }
          />
          <Route
            path="/project/:id"
            element={
              <ProtectedRoute>
                <ProjectRoom />
              </ProtectedRoute>
            }
          />
          <Route path="/invite" element={<InviteAccept />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
          </NotificationProvider>
        </SocketProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;
