import { useState } from 'react';
import { refreshAll, refreshRepo } from '../api/client';

interface RefreshButtonProps {
  repoId?: string;
  owner?: string;
  repo?: string;
}

export default function RefreshButton({ repoId, owner, repo }: RefreshButtonProps) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const handleRefresh = async () => {
    setStatus('loading');
    setMessage('');
    try {
      if (repoId && owner && repo) {
        await refreshRepo(owner, repo);
      } else {
        await refreshAll();
      }
      setStatus('success');
      setMessage('Refresh initiated');
      setTimeout(() => { setStatus('idle'); setMessage(''); }, 3000);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Refresh failed');
      setTimeout(() => { setStatus('idle'); setMessage(''); }, 5000);
    }
  };

  return (
    <span>
      <button onClick={handleRefresh} disabled={status === 'loading'} style={{ padding: '4px 12px' }}>
        {status === 'loading' ? 'Refreshing...' : repoId ? 'Refresh' : 'Refresh All'}
      </button>
      {message && (
        <span style={{ marginLeft: '8px', color: status === 'success' ? 'green' : 'red' }}>
          {message}
        </span>
      )}
    </span>
  );
}
