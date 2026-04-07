import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { listRepos, addRepo, updateRepo, deleteRepo } from '../api/client';
import type { RepoResponse } from '../api/types';

interface RepoFormProps {
  initial?: { repoUrl: string; pat: string; visibleTo: string[] };
  onSubmit: (repoUrl: string, pat: string, visibleTo: string[]) => Promise<void>;
  onCancel?: () => void;
  submitLabel: string;
}

function RepoForm({ initial, onSubmit, onCancel, submitLabel }: RepoFormProps) {
  const [repoUrl, setRepoUrl] = useState(initial?.repoUrl ?? '');
  const [pat, setPat] = useState(initial?.pat ?? '');
  const [viewerInput, setViewerInput] = useState('');
  const [viewers, setViewers] = useState<string[]>(initial?.visibleTo ?? []);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addViewer = () => {
    const email = viewerInput.trim().toLowerCase();
    if (email && !viewers.includes(email)) {
      setViewers([...viewers, email]);
    }
    setViewerInput('');
  };

  const removeViewer = (email: string) => {
    setViewers(viewers.filter((v) => v !== email));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) { setError('Repository URL is required'); return; }
    if (!pat.trim() && !initial) { setError('Personal Access Token is required'); return; }
    setError('');
    setSubmitting(true);
    try {
      await onSubmit(repoUrl.trim(), pat.trim(), viewers);
      if (!initial) { setRepoUrl(''); setPat(''); setViewers([]); }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '600px' }}>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="https://github.com/owner/repo"
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          style={{ padding: '6px 10px', width: '300px' }}
        />
        <input
          type="password"
          placeholder={initial ? 'New PAT (leave blank to keep)' : 'GitHub PAT'}
          value={pat}
          onChange={(e) => setPat(e.target.value)}
          style={{ padding: '6px 10px', width: '240px' }}
        />
      </div>
      <div>
        <label style={{ fontSize: '13px', fontWeight: 600, color: '#586069' }}>
          Restrict to viewers (leave empty for all viewers):
        </label>
        <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
          <input
            type="email"
            placeholder="viewer@example.com"
            value={viewerInput}
            onChange={(e) => setViewerInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addViewer(); } }}
            style={{ padding: '6px 10px', flex: 1 }}
          />
          <button type="button" onClick={addViewer} style={{ padding: '6px 12px' }}>Add Viewer</button>
        </div>
        {viewers.length > 0 && (
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '6px' }}>
            {viewers.map((v) => (
              <span key={v} style={{
                display: 'inline-flex', alignItems: 'center', gap: '4px',
                padding: '2px 8px', borderRadius: '12px', fontSize: '12px',
                backgroundColor: '#ddf4ff', color: '#0969da',
              }}>
                {v}
                <button type="button" onClick={() => removeViewer(v)} style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  fontSize: '14px', color: '#586069', padding: '0 2px',
                }}>×</button>
              </span>
            ))}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button type="submit" disabled={submitting} style={{ padding: '6px 16px' }}>
          {submitting ? 'Saving...' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} style={{ padding: '6px 16px' }}>Cancel</button>
        )}
      </div>
      {error && <div style={{ color: 'red' }}>{error}</div>}
    </form>
  );
}

export default function ConfigPage() {
  const { isAdmin, logout, user } = useAuth();
  const [repos, setRepos] = useState<RepoResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const fetchRepos = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listRepos();
      setRepos(res.repos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load repos');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRepos();
  }, []);

  const handleAdd = async (repoUrl: string, pat: string, visibleTo: string[]) => {
    await addRepo(repoUrl, pat, visibleTo);
    await fetchRepos();
  };

  const handleUpdate = async (owner: string, repo: string, repoUrl: string, pat: string, visibleTo: string[]) => {
    const data: { repoUrl?: string; pat?: string; visibleTo: string[] } = { repoUrl, visibleTo };
    if (pat) data.pat = pat;
    await updateRepo(owner, repo, data);
    setEditingId(null);
    await fetchRepos();
  };

  const handleDelete = async (owner: string, repo: string) => {
    if (!confirm(`Remove ${owner}/${repo}?`)) return;
    try {
      await deleteRepo(owner, repo);
      await fetchRepos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  if (!isAdmin) {
    return (
      <div style={{ padding: '16px' }}>
        <p>You do not have permission to access this page.</p>
        <Link to="/">Back to Dashboard</Link>
      </div>
    );
  }

  return (
    <div>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '16px',
          borderBottom: '1px solid #eee',
        }}
      >
        <h1 style={{ margin: 0 }}>Repository Configuration</h1>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <Link to="/">Dashboard</Link>
          <span>{user?.email}</span>
          <button onClick={logout}>Sign out</button>
        </div>
      </header>

      <main style={{ padding: '16px' }}>
        <h2>Add Repository</h2>
        <RepoForm onSubmit={handleAdd} submitLabel="Add Repository" />

        <h2 style={{ marginTop: '24px' }}>Configured Repositories</h2>

        {loading && <div>Loading...</div>}
        {error && (
          <div style={{ color: 'red', marginBottom: '12px' }}>
            {error}{' '}
            <button onClick={fetchRepos}>Retry</button>
          </div>
        )}

        {!loading && repos.length === 0 && <p>No repositories configured yet.</p>}

        {repos.map((r) => (
          <div
            key={r.repoId}
            style={{
              padding: '12px',
              border: '1px solid #ddd',
              borderRadius: '8px',
              marginBottom: '8px',
            }}
          >
            {editingId === r.repoId ? (
              <RepoForm
                initial={{ repoUrl: r.repoUrl, pat: '', visibleTo: r.visibleTo ?? [] }}
                onSubmit={(url, pat, visibleTo) => handleUpdate(r.owner, r.repo, url, pat, visibleTo)}
                onCancel={() => setEditingId(null)}
                submitLabel="Save"
              />
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{r.owner}/{r.repo}</strong>
                  <div style={{ fontSize: '12px', color: '#666' }}>
                    PAT: {r.maskedPat} · Added: {new Date(r.createdAt).toLocaleDateString()}
                  </div>
                  <div style={{ fontSize: '12px', color: '#586069', marginTop: '2px' }}>
                    Viewers: {(r.visibleTo ?? []).length === 0
                      ? 'All viewers'
                      : (r.visibleTo ?? []).join(', ')}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => setEditingId(r.repoId)}>Edit</button>
                  <button onClick={() => handleDelete(r.owner, r.repo)} style={{ color: 'red' }}>
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </main>
    </div>
  );
}
