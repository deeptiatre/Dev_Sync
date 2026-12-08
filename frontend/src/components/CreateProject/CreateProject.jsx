import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../../services/api';

const MAX_NAME_LENGTH = 100;
const MAX_DESC_LENGTH = 500;

const CreateProject = ({ onClose, onCreate }) => {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCancel = () => {
    if (onClose) {
      onClose();
    } else {
      navigate('/dashboard');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();

    if (!trimmedName) {
      setError('Project name is required');
      return;
    }
    if (trimmedName.length > MAX_NAME_LENGTH) {
      setError(`Project name cannot exceed ${MAX_NAME_LENGTH} characters`);
      return;
    }

    try {
      setLoading(true);
      setError('');
      const response = await api.post('/projects/create', {
        name: trimmedName,
        description: trimmedDesc
      });

      if (response.data.success) {
        toast.success(`Project "${trimmedName}" created!`);
        if (onCreate) {
          onCreate(response.data);
        }
        if (onClose) {
          onClose();
        } else if (response.data.project?._id) {
          navigate(`/projects/${response.data.project._id}`);
        } else {
          navigate('/dashboard');
        }
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to create project';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={onClose ? 'create-project-modal-backdrop' : 'auth-container'}>
      <div className="create-project-card">
        <div className="create-project-topbar">
          <button
            type="button"
            className="create-back-btn"
            onClick={handleCancel}
            disabled={loading}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>{onClose ? 'Close' : 'Back to Dashboard'}</span>
          </button>
        </div>

        <div className="create-project-header">
          <div className="create-project-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
              <line x1="12" y1="11" x2="12" y2="17"></line>
              <line x1="9" y1="14" x2="15" y2="14"></line>
            </svg>
          </div>
          <div>
            <h1 className="create-project-title">Create New Project</h1>
            <p className="create-project-subtitle">
              Start an isolated collaborative workspace with live editor, lanes, chat, and tasks.
            </p>
          </div>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="form-group">
            <div className="create-label-row">
              <label className="form-label" htmlFor="project-name-input">
                Project Name
              </label>
              <span className="create-char-hint">
                {name.length}/{MAX_NAME_LENGTH}
              </span>
            </div>
            <input
              id="project-name-input"
              type="text"
              className={`auth-input ${error && !name.trim() ? 'has-error' : ''}`}
              placeholder="e.g. Payments API, DevSync Mobile"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              maxLength={MAX_NAME_LENGTH}
              autoFocus
              disabled={loading}
            />
          </div>

          <div className="form-group">
            <div className="create-label-row">
              <label className="form-label" htmlFor="project-desc-input">
                Description <span className="create-optional">(Optional)</span>
              </label>
              <span className="create-char-hint">
                {description.length}/{MAX_DESC_LENGTH}
              </span>
            </div>
            <textarea
              id="project-desc-input"
              className="auth-input create-textarea"
              placeholder="Briefly describe what your team is building in this workspace..."
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={MAX_DESC_LENGTH}
              disabled={loading}
            />
          </div>

          <div className="create-project-defaults">
            <span>Includes default <strong>Main</strong> lane &amp; starter <code>index.js</code></span>
          </div>

          <div className="create-project-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleCancel}
              disabled={loading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || !name.trim()}
            >
              {loading ? (
                <>
                  <span className="spinner"></span>
                  <span>Creating...</span>
                </>
              ) : (
                'Create Project'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateProject;
