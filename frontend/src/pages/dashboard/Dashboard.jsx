

import { useState, useEffect } from 'react';
import ProjectCard from './ProjectCard';
import api from '../../services/api';
import { useAuth } from '../../contexts/authContext';
import { toast } from 'react-hot-toast';
import CreateProject from '../../components/CreateProject/CreateProject';
import NotificationBell from '../../components/notifications/NotificationBell';
import { useNavigate } from 'react-router-dom';

const Dashboard = () => {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [projects, setProjects] = useState([]);
  const { user, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    toast.success("Logged out successfully");
    navigate("/login");
  };

  const filteredProjects = projects
    .filter((project) =>
      project.name.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .filter((project) => {
      if (activeTab === "all") return true;
      if (activeTab === "created") return project.role === "owner";
      if (activeTab === "joined") return project.role !== "owner";
      return true;
    });

  const [createProjectModel, setCreateProjectModel] = useState(false);

  useEffect(() => {
    const getall = async () => {
      try {
        const response = await api.get('/projects/get');
        const data = response.data;
        if (data.success) {
          const currentUserId = user?._id || user?.id;
          const projectWithRole = data.myprojects.map((project) => {
            const member = project.members?.find((mem) => {
              const memUserId = mem.user?._id || mem.user;
              return memUserId === currentUserId;
            });
            return {
              ...project,
              role: member?.role || (project.owner?._id === currentUserId || project.owner === currentUserId ? "owner" : "member")
            };
          });
          setProjects(projectWithRole);
        }
      } catch (error) {
        console.error("Error fetching projects:", error.message);
      }
    };
    getall();
  }, [user]);


  const handleDelete = async (projectId) => {
    try {
      const response = await api.delete(`/projects/${projectId}/delete`);
      const data = response.data;
      if(data.success){
        toast.success(data.message);
        setProjects((prev) => prev.filter((project) => project._id !== projectId));
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to delete project");
    }
  }


   const handleLeave = async (projectId) => {
    try {
      const response = await api.put(`/projects/${projectId}/leave`);
      const data = response.data;
      if(data.success){
        toast.success(data.message);
        setProjects((prev) => prev.filter((project) => project._id !== projectId));
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to leave project");
    }
  }

 return (
  <div className="dashboard-container">
    {/* Top Header Section */}
    <header className="dashboard-header">
      <div className="brand-section">
        <div className="brand-logo">D</div>
        <h1 className="brand-title">DevSync</h1>
      </div>
      <div className="header-actions">
        <NotificationBell />
        {user && (
          <div className="user-badge" title={user.email}>
            <img
              src={user.avatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(user.name || 'User')}`}
              alt={user.name}
              className="user-badge-avatar"
            />
            <span className="user-badge-name">{user.name}</span>
          </div>
        )}
        <button className="btn btn-primary" onClick={() => navigate('/create-project')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '4px' }}>
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          New Project
        </button>
        <button className="btn-logout" onClick={handleLogout} title="Log out of DevSync">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
            <polyline points="16 17 21 12 16 7"></polyline>
            <line x1="21" y1="12" x2="9" y2="12"></line>
          </svg>
          Logout
        </button>
      </div>
    </header>
{
  createProjectModel && <CreateProject
  onClose = {()=>setCreateProjectModel(false)}
  onCreate = {(data) => {
     const newProject = {
    ...data.project,
    role: "owner"
  }
    setProjects([...projects , newProject]);
    setCreateProjectModel(false);
   
  }}
  />
}
    {/* Search and Tab Filters toolbar */}
    <div className="toolbar">
      <div className="search-wrapper">
        <svg className="search-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input
          type="text"
          className="search-input"
          placeholder="Search projects..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div className="tabs-container">
        <button 
          className={`tab-btn ${activeTab === "all" ? "active" : ""}`}
          onClick={() => setActiveTab("all")}
        >
          All Projects
        </button>
        <button 
          className={`tab-btn ${activeTab === "created" ? "active" : ""}`}
          onClick={() => setActiveTab("created")}
        >
          Created by me
        </button>
        <button 
          className={`tab-btn ${activeTab === "joined" ? "active" : ""}`}
          onClick={() => setActiveTab("joined")}
        >
          Joined
        </button>
      </div>
    </div>

    {/* Projects Grid */}
    {filteredProjects.length === 0 ? (
      <div className="empty-state">
        <svg className="empty-state-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        </svg>
        <h3 className="empty-state-title">No projects found</h3>
        <p className="empty-state-desc">Try search terms or filters to find other collaborative code spaces.</p>
      </div>
    ) : (
      <div className="projects-grid">
        {filteredProjects.map((project) => (
          <ProjectCard key={project._id} project={project} onDelete={handleDelete} onLeave={handleLeave}   />
        ))}
      </div>
    )}
  </div>
)
}

export default Dashboard