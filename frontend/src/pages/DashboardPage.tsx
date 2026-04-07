import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import DateRangeFilter from '../components/DateRangeFilter';
import RepoFilter from '../components/RepoFilter';
import SummaryCards from '../components/SummaryCards';
import RefreshButton from '../components/RefreshButton';
import IssuesPanel from '../components/IssuesPanel';
import ViewsChart from '../components/charts/ViewsChart';
import ClonesChart from '../components/charts/ClonesChart';
import ReferrersChart from '../components/charts/ReferrersChart';
import PathsChart from '../components/charts/PathsChart';
import CommitActivityChart from '../components/charts/CommitActivityChart';
import CodeFrequencyChart from '../components/charts/CodeFrequencyChart';
import ContributorsChart from '../components/charts/ContributorsChart';
import {
  listRepos,
  getSummary,
  getViews,
  getClones,
  getReferrers,
  getPaths,
  getCommitActivity,
  getCodeFrequency,
  getContributors,
} from '../api/client';
import type { RepoResponse, SummaryResponse, TrafficResponse, ViewsRecord, ClonesRecord, ReferrersRecord, PathsRecord, StatsResponse, CommitsRecord, CodeFrequencyRecord, ContributorsRecord } from '../api/types';

function defaultStartDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 14);
  return d.toISOString().slice(0, 10);
}

function defaultEndDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function DashboardPage() {
  const { user, isAdmin, logout } = useAuth();
  const [repos, setRepos] = useState<RepoResponse[]>([]);
  const [selectedRepos, setSelectedRepos] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [views, setViews] = useState<TrafficResponse<ViewsRecord>[]>([]);
  const [clones, setClones] = useState<TrafficResponse<ClonesRecord>[]>([]);
  const [referrers, setReferrers] = useState<TrafficResponse<ReferrersRecord>[]>([]);
  const [paths, setPaths] = useState<TrafficResponse<PathsRecord>[]>([]);
  const [commits, setCommits] = useState<StatsResponse<CommitsRecord>[]>([]);
  const [codeFreq, setCodeFreq] = useState<StatsResponse<CodeFrequencyRecord>[]>([]);
  const [contribs, setContribs] = useState<StatsResponse<ContributorsRecord>[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showIssuesPanel, setShowIssuesPanel] = useState(false);

  const fetchData = useCallback(async () => {
    if (selectedRepos.length === 0 && repos.length === 0) {
      setSummary(null);
      setViews([]);
      setClones([]);
      setReferrers([]);
      setPaths([]);
      setCommits([]);
      setCodeFreq([]);
      setContribs([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const repoIds = selectedRepos.length > 0 ? selectedRepos : repos.map((r) => `${r.owner}/${r.repo}`);
    try {
      const [summaryRes, viewsRes, clonesRes, referrersRes, pathsRes, commitsRes, codeFreqRes, contribsRes] =
        await Promise.all([
          getSummary(repoIds, startDate, endDate),
          getViews(repoIds, startDate, endDate),
          getClones(repoIds, startDate, endDate),
          getReferrers(repoIds, startDate, endDate),
          getPaths(repoIds, startDate, endDate),
          getCommitActivity(repoIds, startDate, endDate),
          getCodeFrequency(repoIds, startDate, endDate),
          getContributors(repoIds, startDate, endDate),
        ]);
      setSummary(summaryRes);
      setViews(viewsRes);
      setClones(clonesRes);
      setReferrers(referrersRes);
      setPaths(pathsRes);
      setCommits(commitsRes);
      setCodeFreq(codeFreqRes);
      setContribs(contribsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [selectedRepos, startDate, endDate, repos]);

  useEffect(() => {
    listRepos()
      .then((res) => setRepos(res.repos))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleDateChange = (start: string, end: string) => {
    setStartDate(start);
    setEndDate(end);
  };

  const singleRepoSelected = selectedRepos.length === 1;
  const selectedOwner = singleRepoSelected ? selectedRepos[0].split('/')[0] : '';
  const selectedRepo = singleRepoSelected ? selectedRepos[0].split('/')[1] : '';

  // Hide issues panel when repo selection changes away from a single repo
  useEffect(() => {
    if (!singleRepoSelected) {
      setShowIssuesPanel(false);
    }
  }, [singleRepoSelected]);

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
        <h1 style={{ margin: 0 }}>GitHub Repo Reports</h1>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <RefreshButton />
          {isAdmin && (
            <Link to="/config" style={{ padding: '4px 12px' }}>
              Config
            </Link>
          )}
          <span>
            {user?.email} ({isAdmin ? 'admin' : 'viewer'})
          </span>
          <button onClick={logout}>Sign out</button>
        </div>
      </header>

      <main style={{ padding: '16px' }}>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '16px' }}>
          <DateRangeFilter startDate={startDate} endDate={endDate} onChange={handleDateChange} />
          <RepoFilter repos={repos} selected={selectedRepos} onChange={setSelectedRepos} />
          {singleRepoSelected && !showIssuesPanel && (
            <button onClick={() => setShowIssuesPanel(true)} style={{ padding: '4px 12px' }}>
              Issues &amp; PRs
            </button>
          )}
        </div>

        {error && (
          <div style={{ padding: '16px', background: '#fee', borderRadius: '8px', marginBottom: '16px' }}>
            <p style={{ margin: 0 }}>{error}</p>
            <button onClick={fetchData} style={{ marginTop: '8px' }}>
              Retry
            </button>
          </div>
        )}

        <SummaryCards data={summary} loading={loading} />

        {!loading && !error && (
          <div style={{ marginTop: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <ViewsChart data={views} />
            <ClonesChart data={clones} />
            <ReferrersChart data={referrers} />
            <PathsChart data={paths} />
            <CommitActivityChart data={commits} />
            <CodeFrequencyChart data={codeFreq} />
            <ContributorsChart data={contribs} />
          </div>
        )}

        {showIssuesPanel && singleRepoSelected && (
          <IssuesPanel owner={selectedOwner} repo={selectedRepo} onClose={() => setShowIssuesPanel(false)} />
        )}
      </main>
    </div>
  );
}
