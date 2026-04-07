import { useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useNavigate } from 'react-router-dom';

export default function LoginPage() {
  const { isAuthenticated, isLoading, login } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, isLoading, navigate]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
      <h1>GitHub Repo Reports Dashboard</h1>
      <p>Sign in to access your repository reports.</p>
      <button
        onClick={login}
        disabled={isLoading}
        style={{ padding: '12px 24px', fontSize: '16px', cursor: isLoading ? 'not-allowed' : 'pointer' }}
      >
        {isLoading ? 'Loading...' : 'Sign in with Cognito'}
      </button>
    </div>
  );
}
