import { useState, useRef, useEffect } from 'react';
import type { RepoResponse } from '../api/types';

interface RepoFilterProps {
  repos: RepoResponse[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

export default function RepoFilter({ repos, selected, onChange }: RepoFilterProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const toggle = (repoId: string) => {
    const next = selected.includes(repoId)
      ? selected.filter((id) => id !== repoId)
      : [...selected, repoId];
    onChange(next);
  };

  const label = selected.length === 0 ? 'All repos' : `${selected.length} repo(s) selected`;

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button onClick={() => setOpen(!open)} style={{ padding: '4px 12px' }}>
        {label} ▾
      </button>
      {open && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            background: '#fff',
            border: '1px solid #ccc',
            borderRadius: '4px',
            zIndex: 10,
            minWidth: '220px',
            maxHeight: '240px',
            overflowY: 'auto',
          }}
        >
          {repos.map((r) => (
            <label
              key={r.repoId}
              style={{ display: 'block', padding: '6px 10px', cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={selected.includes(r.repoId)}
                onChange={() => toggle(r.repoId)}
              />{' '}
              {r.owner}/{r.repo}
            </label>
          ))}
          {repos.length === 0 && <div style={{ padding: '8px' }}>No repos configured</div>}
        </div>
      )}
    </div>
  );
}
