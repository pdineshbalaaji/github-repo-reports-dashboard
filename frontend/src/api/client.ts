import type {
  RepoListResponse,
  RepoResponse,
  RefreshResponse,
  TrafficResponse,
  ViewsRecord,
  ClonesRecord,
  ReferrersRecord,
  PathsRecord,
  StatsResponse,
  CommitsRecord,
  CodeFrequencyRecord,
  ContributorsRecord,
  SummaryResponse,
  IssuesResponse,
} from './types';

const API_BASE = import.meta.env.VITE_API_URL ?? '';
const TOKENS_KEY = 'github_reports_tokens';

function getIdToken(): string | null {
  const raw = sessionStorage.getItem(TOKENS_KEY);
  if (!raw) return null;
  try {
    const tokens = JSON.parse(raw);
    return tokens.idToken ?? null;
  } catch {
    return null;
  }
}

function redirectToLogin(): void {
  sessionStorage.removeItem(TOKENS_KEY);
  window.location.href = '/login';
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getIdToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new Error('Connection error — please check your network');
  }

  if (response.status === 401) {
    redirectToLogin();
    throw new Error('Unauthorized');
  }

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const body = await response.json();
      if (body.message) message = body.message;
      else if (body.error) message = body.error;
    } catch {
      // use default message
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

function buildQueryString(params: Record<string, string | string[] | undefined>): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((v) => searchParams.append(key, v));
    } else {
      searchParams.set(key, value);
    }
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

// -- Repo configuration endpoints ------------------------------------------

export function listRepos(): Promise<RepoListResponse> {
  return request<RepoListResponse>('/repos');
}

export function addRepo(repoUrl: string, pat: string, visibleTo?: string[]): Promise<RepoResponse> {
  return request<RepoResponse>('/repos', {
    method: 'POST',
    body: JSON.stringify({ repoUrl, pat, visibleTo }),
  });
}

export function updateRepo(
  owner: string,
  repo: string,
  data: { repoUrl?: string; pat?: string; visibleTo?: string[] },
): Promise<RepoResponse> {
  return request<RepoResponse>(`/repos/${owner}/${repo}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export function deleteRepo(owner: string, repo: string): Promise<void> {
  return request<void>(`/repos/${owner}/${repo}`, { method: 'DELETE' });
}

// -- Refresh endpoints -----------------------------------------------------

export function refreshRepo(owner: string, repo: string): Promise<RefreshResponse> {
  return request<RefreshResponse>(`/repos/${owner}/${repo}/refresh`, { method: 'POST' });
}

export function refreshAll(): Promise<RefreshResponse> {
  return request<RefreshResponse>('/repos/refresh-all', { method: 'POST' });
}

// -- Traffic query endpoints -----------------------------------------------

function trafficQuery<T>(
  endpoint: string,
  repoIds?: string[],
  startDate?: string,
  endDate?: string,
): Promise<TrafficResponse<T>[]> {
  const qs = buildQueryString({ 'repoIds[]': repoIds, startDate, endDate });
  return request<TrafficResponse<T>[]>(`${endpoint}${qs}`);
}

export function getViews(repoIds?: string[], startDate?: string, endDate?: string) {
  return trafficQuery<ViewsRecord>('/traffic/views', repoIds, startDate, endDate);
}

export function getClones(repoIds?: string[], startDate?: string, endDate?: string) {
  return trafficQuery<ClonesRecord>('/traffic/clones', repoIds, startDate, endDate);
}

export function getReferrers(repoIds?: string[], startDate?: string, endDate?: string) {
  return trafficQuery<ReferrersRecord>('/traffic/referrers', repoIds, startDate, endDate);
}

export function getPaths(repoIds?: string[], startDate?: string, endDate?: string) {
  return trafficQuery<PathsRecord>('/traffic/paths', repoIds, startDate, endDate);
}

// -- Stats query endpoints -------------------------------------------------

function statsQuery<T>(
  endpoint: string,
  repoIds?: string[],
  startDate?: string,
  endDate?: string,
): Promise<StatsResponse<T>[]> {
  const qs = buildQueryString({ 'repoIds[]': repoIds, startDate, endDate });
  return request<StatsResponse<T>[]>(`${endpoint}${qs}`);
}

export function getCommitActivity(repoIds?: string[], startDate?: string, endDate?: string) {
  return statsQuery<CommitsRecord>('/stats/commits', repoIds, startDate, endDate);
}

export function getCodeFrequency(repoIds?: string[], startDate?: string, endDate?: string) {
  return statsQuery<CodeFrequencyRecord>('/stats/code-frequency', repoIds, startDate, endDate);
}

export function getContributors(repoIds?: string[], startDate?: string, endDate?: string) {
  return statsQuery<ContributorsRecord>('/stats/contributors', repoIds, startDate, endDate);
}

// -- Summary endpoint ------------------------------------------------------

export function getSummary(
  repoIds?: string[],
  startDate?: string,
  endDate?: string,
): Promise<SummaryResponse> {
  const qs = buildQueryString({ 'repoIds[]': repoIds, startDate, endDate });
  return request<SummaryResponse>(`/summary${qs}`);
}

// -- Issues endpoint -------------------------------------------------------

export function getIssues(
  owner: string,
  repo: string,
  params?: { labels?: string; page?: number; perPage?: number; includePrs?: boolean },
): Promise<IssuesResponse> {
  const qs = buildQueryString({
    labels: params?.labels,
    page: params?.page?.toString(),
    per_page: params?.perPage?.toString(),
    include_prs: params?.includePrs ? 'true' : undefined,
  });
  return request<IssuesResponse>(`/repos/${owner}/${repo}/issues${qs}`);
}
