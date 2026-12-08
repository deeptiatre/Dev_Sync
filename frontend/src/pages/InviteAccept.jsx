import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../services/api';
import { useAuth } from '../contexts/authContext';

// Deduplicate React StrictMode double-mounts for one-time invite requests
const inFlightInvites = new Map();

const acceptInviteOnce = (token) => {
  if (!inFlightInvites.has(token)) {
    const promise = api.post('/invites/accept', { token }).finally(() => {
      setTimeout(() => inFlightInvites.delete(token), 5000);
    });
    inFlightInvites.set(token, promise);
  }
  return inFlightInvites.get(token);
};

const InviteAccept = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const [errorMessage, setErrorMessage] = useState('');
  const [isDone, setIsDone] = useState(false);

  const missingToken = !token;
  const needsAuth = !authLoading && !missingToken && !user;

  useEffect(() => {
    if (authLoading || missingToken || !user) return;

    let cancelled = false;
    acceptInviteOnce(token)
      .then((res) => {
        if (cancelled) return;
        setIsDone(true);
        toast.success(res.data.message || 'Joined project!', { id: 'invite-joined' });
        navigate(`/projects/${res.data.projectId}`, { replace: true });
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMessage(err.response?.data?.message || 'Unable to accept invitation.');
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, missingToken, user, token, navigate]);

  const encodedRedirect = encodeURIComponent(`/invite?token=${token}`);

  let subtitle = 'Verifying your invitation...';
  if (missingToken) {
    subtitle = 'Invitation token is missing from the link.';
  } else if (needsAuth) {
    subtitle = 'Sign in or create an account with the invited email to join this project.';
  } else if (errorMessage) {
    subtitle = errorMessage;
  }

  const isChecking = !missingToken && !needsAuth && !errorMessage && !isDone;

  return (
    <div className="auth-container">
      <div className="auth-card" style={{ textAlign: 'center' }}>
        <div className="auth-header">
          <div className="auth-logo">D</div>
          <h2 className="auth-title">Project Invitation</h2>
          <p className="auth-subtitle">{subtitle}</p>
        </div>

        {(authLoading || isChecking) && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '1rem' }}>
            <span className="spinner" style={{ width: '24px', height: '24px' }}></span>
          </div>
        )}

        {needsAuth && (
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', marginTop: '1rem' }}>
            <Link to={`/login?redirect=${encodedRedirect}`} className="btn btn-primary">
              Sign In
            </Link>
            <Link to={`/register?redirect=${encodedRedirect}`} className="btn btn-secondary">
              Create Account
            </Link>
          </div>
        )}

        {(missingToken || errorMessage) && (
          <div style={{ marginTop: '1rem' }}>
            <Link to="/dashboard" className="btn btn-secondary">
              Back to Dashboard
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default InviteAccept;
