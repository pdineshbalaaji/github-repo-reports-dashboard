import { useState, useEffect, useCallback } from 'react';
import { getIssues } from '../api/client';
import type { IssueItem } from '../api/types';

interface IssuesPanelProps {
  owner: string;
  repo: string;
  onClose: () => void;
}

export default function IssuesPanel({ owner, repo, onClose }: IssuesPanelProps) {
  const [issues, setIssues] = useState<IssueItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage] = useState(30);
  const [labelFilter, setLabelFilter] = useState('');
  const [includePrs, setIncludePrs] = useState(true);
  const [showIssues, setShowIssues] = useState(true);
  const [showPrs, setShowPrs] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetched, setFetched] = useState(false);

  const fetchIssues = useCallback(
    async (p: number, labels: string, withPrs: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const res = await getIssues(owner, repo, {
          labels: labels || undefined,
          page: p,
          perPage,
          includePrs: withPrs,
        });
        setIssues(res.issues);
        setTotalCount(res.totalCount);
        setPage(res.page);
        setFetched(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load issues');
      } finally {
        setLoading(false);
      }
    },
    [owner, repo, perPage],
  );

  useEffect(() => {
    setIssues([]);
    setTotalCount(0);
    setPage(1);
    setLabelFilter('');
    setIncludePrs(true);
    setShowIssues(true);
    setShowPrs(true);
    setError(null);
    setFetched(false);
  }, [owner, repo]);

  // Auto-fetch on mount so the modal opens with data
  useEffect(() => {
    fetchIssues(1, '', true);
  }, [fetchIssues]);

  const handleFilterChange = (value: string) => {
    setLabelFilter(value);
    if (fetched) fetchIssues(1, value, includePrs);
  };

  const handlePrToggle = () => {
    const next = !includePrs;
    setIncludePrs(next);
    // If turning off PRs, also turn off showPrs; if turning on, enable showPrs
    if (!next) setShowPrs(false);
    else setShowPrs(true);
    fetchIssues(1, labelFilter, next);
  };

  const filteredIssues = issues.filter((item) => {
    if (item.isPullRequest && !showPrs) return false;
    if (!item.isPullRequest && !showIssues) return false;
    return true;
  });

  const handlePrevious = () => {
    if (page > 1) fetchIssues(page - 1, labelFilter, includePrs);
  };

  const handleNext = () => {
    const lastPage = Math.ceil(totalCount / perPage);
    if (page < lastPage) fetchIssues(page + 1, labelFilter, includePrs);
  };

  const lastPage = Math.ceil(totalCount / perPage);

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          zIndex: 999,
        }}
      />
      {/* Modal */}
      <div
        role="dialog"
        aria-label={`Issues for ${owner}/${repo}`}
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '90vw',
          maxWidth: '960px',
          maxHeight: '85vh',
          backgroundColor: '#fff',
          borderRadius: '12px',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          zIndex: 1000,
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '16px 20px',
            borderBottom: '1px solid #e1e4e8',
            backgroundColor: '#f6f8fa',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '18px' }}>
            Issues &amp; Pull Requests — {owner}/{repo}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close issues panel"
            style={{
              background: 'none',
              border: 'none',
              fontSize: '22px',
              cursor: 'pointer',
              padding: '4px 8px',
              borderRadius: '4px',
              color: '#586069',
            }}
          >
            ✕
          </button>
        </div>

        {/* Toolbar */}
        <div
          style={{
            display: 'flex',
            gap: '12px',
            alignItems: 'center',
            padding: '12px 20px',
            borderBottom: '1px solid #e1e4e8',
            flexWrap: 'wrap',
          }}
        >
          <input
            type="text"
            placeholder="Filter by label…"
            value={labelFilter}
            onChange={(e) => handleFilterChange(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid #d1d5da',
              fontSize: '14px',
              minWidth: '180px',
            }}
            aria-label="Filter by label"
          />
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '14px',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={showIssues}
              onChange={() => setShowIssues(!showIssues)}
              style={{ cursor: 'pointer' }}
            />
            Issues
          </label>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '14px',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={showPrs}
              onChange={() => setShowPrs(!showPrs)}
              style={{ cursor: 'pointer' }}
            />
            Pull Requests
          </label>
          {totalCount > 0 && (
            <span style={{ fontSize: '13px', color: '#586069', marginLeft: 'auto' }}>
              {filteredIssues.length} of {totalCount} shown
            </span>
          )}
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0' }}>
          {loading && (
            <div style={{ padding: '40px', textAlign: 'center', color: '#586069' }}>
              Loading issues…
            </div>
          )}

          {error && (
            <div
              style={{
                margin: '20px',
                padding: '12px 16px',
                background: '#ffeef0',
                borderRadius: '6px',
                border: '1px solid #fdaeb7',
              }}
            >
              <p style={{ margin: 0, color: '#86181d' }}>{error}</p>
              <button
                onClick={() => fetchIssues(page, labelFilter, includePrs)}
                style={{
                  marginTop: '8px',
                  padding: '4px 12px',
                  borderRadius: '4px',
                  border: '1px solid #d1d5da',
                  background: '#fafbfc',
                  cursor: 'pointer',
                }}
              >
                Retry
              </button>
            </div>
          )}

          {fetched && !loading && !error && filteredIssues.length === 0 && (
            <div style={{ padding: '40px', textAlign: 'center', color: '#586069' }}>
              No open issues or pull requests found
            </div>
          )}

          {!loading && filteredIssues.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid #e1e4e8',
                    textAlign: 'left',
                    backgroundColor: '#fafbfc',
                    fontSize: '13px',
                    color: '#586069',
                  }}
                >
                  <th style={{ padding: '10px 16px', fontWeight: 600 }}>#</th>
                  <th style={{ padding: '10px 8px', fontWeight: 600 }}>Title</th>
                  <th style={{ padding: '10px 8px', fontWeight: 600 }}>Labels</th>
                  <th style={{ padding: '10px 8px', fontWeight: 600 }}>Assignee</th>
                  <th style={{ padding: '10px 16px', fontWeight: 600 }}>Created</th>
                </tr>
              </thead>
              <tbody>
                {filteredIssues.map((issue) => (
                  <tr
                    key={issue.number}
                    style={{ borderBottom: '1px solid #eaecef' }}
                  >
                    <td style={{ padding: '10px 16px', fontSize: '13px', color: '#586069' }}>
                      {issue.number}
                    </td>
                    <td style={{ padding: '10px 8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {issue.isPullRequest && (
                          <span
                            title="Pull Request"
                            style={{
                              display: 'inline-block',
                              fontSize: '11px',
                              padding: '1px 6px',
                              borderRadius: '10px',
                              backgroundColor: '#ddf4ff',
                              color: '#0969da',
                              fontWeight: 600,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            PR
                          </span>
                        )}
                        <a
                          href={issue.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: '#0366d6', textDecoration: 'none', fontWeight: 500 }}
                        >
                          {issue.title}
                        </a>
                      </div>
                    </td>
                    <td style={{ padding: '10px 8px' }}>
                      {issue.labels.map((label) => (
                        <span
                          key={label.name}
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            marginRight: '4px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            backgroundColor: `#${label.color}`,
                            color: isLightColor(label.color) ? '#24292e' : '#fff',
                            fontWeight: 500,
                          }}
                        >
                          {label.name}
                        </span>
                      ))}
                    </td>
                    <td style={{ padding: '10px 8px', fontSize: '13px', color: '#586069' }}>
                      {issue.assignee ?? '—'}
                    </td>
                    <td style={{ padding: '10px 16px', fontSize: '13px', color: '#586069', whiteSpace: 'nowrap' }}>
                      {new Date(issue.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer / Pagination */}
        {fetched && totalCount > perPage && (
          <div
            style={{
              display: 'flex',
              gap: '12px',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px 20px',
              borderTop: '1px solid #e1e4e8',
              backgroundColor: '#f6f8fa',
            }}
          >
            <button
              onClick={handlePrevious}
              disabled={page <= 1}
              style={{
                padding: '4px 14px',
                borderRadius: '4px',
                border: '1px solid #d1d5da',
                background: page <= 1 ? '#f6f8fa' : '#fafbfc',
                cursor: page <= 1 ? 'default' : 'pointer',
                color: page <= 1 ? '#959da5' : '#24292e',
              }}
            >
              Previous
            </button>
            <span style={{ fontSize: '13px', color: '#586069' }}>
              Page {page} of {lastPage}
            </span>
            <button
              onClick={handleNext}
              disabled={page >= lastPage}
              style={{
                padding: '4px 14px',
                borderRadius: '4px',
                border: '1px solid #d1d5da',
                background: page >= lastPage ? '#f6f8fa' : '#fafbfc',
                cursor: page >= lastPage ? 'default' : 'pointer',
                color: page >= lastPage ? '#959da5' : '#24292e',
              }}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** Returns true if a hex color (without #) is light enough to need dark text. */
function isLightColor(hex: string): boolean {
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 128;
}
