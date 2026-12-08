import { useNavigate } from 'react-router-dom';

const ProjectCard = ({ project , onDelete ,onLeave }) => {
    const navigate = useNavigate();
    // Dynamic CSS class for role badges
    const getBadgeClass = (role) => {
        if (role === 'owner') return 'badge-owner';
        if (role === 'admin') return 'badge-admin';
        return 'badge-member';
    };

    return (
        <div key={project.id} className="project-card">
            <div>
                {/* Header Row: Title & Badge */}
                <div className="card-header-row">
                    <div className="project-title-wrapper">
                        <div className="project-icon">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                            </svg>
                        </div>
                        <h3 className="project-name" title={project.name}>{project.name}</h3>
                    </div>
                    <span className={`badge ${getBadgeClass(project.role)}`}>
                        {project.role}
                    </span>
                </div>

                {/* Description */}
                <p className="project-desc">{project.description}</p>

                {/* Members Section */}
                <div className="members-section">
                    <h4 className="members-title">Members ({project.members.length})</h4>
                    <div className="members-avatars-list">
                        {project.members.map((member, index) => (
                            <div 
                                key={index} 
                                className="member-avatar-chip" 
                                title={`${member.user?.name || "Unknown"} (${member.role})`}
                            >
                                <span className="avatar-initial">{(member.user?.name || "U").charAt(0)}</span>
                                <span>{member.user?.name || "Unknown"}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div>
                {/* Activity Status */}
                <div className="activity-row">
                    <svg className="activity-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="12 6 12 12 16 14"></polyline>
                    </svg>
                    <span>Active {project.lastActivity}</span>
                </div>

                {/* Buttons Container */}
                <div className="card-actions-wrapper">
                    {/* Primary action for all users */}
                    <button 
                        className="btn btn-primary btn-full"
                        onClick={() => navigate(`/projects/${project._id}`)}
                    >
                        Open Project
                    </button>

                    {/* Secondary Contextual Actions row */}
                    <div className="card-actions-row">
                        {/* Owner + Admin: Add Member */}
                        {(project.role === "owner" || project.role === "admin") && (
                            <button
                                onClick={() => navigate(`/projects/${project._id}`)}
                                className="btn btn-secondary"
                                title="Open workspace to invite members"
                            >
                                Add Member
                            </button>
                        )}

                        {/* Leave Project (for non-owners) */}
                        {project.role !== "owner" && (
                            <button onClick={() => onLeave(project._id)} className="btn btn-secondary">
                                Leave
                            </button>
                        )}

                        {/* Delete Project (for owners) */}
                        {project.role === "owner" && (
                            <button onClick={() => onDelete(project._id)} className="btn btn-danger-outline">
                                Delete
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}

export default ProjectCard
