// ---------------------------------------------------------------------------
// DynamoDB Entity Interfaces
// ---------------------------------------------------------------------------

/** Repository configuration stored in DynamoDB (SK = CONFIG) */
export interface RepoConfig {
  PK: string;           // REPO#{owner}/{repo}
  SK: 'CONFIG';
  repoUrl: string;
  owner: string;
  repo: string;
  secretArn: string;
  visibleTo: string[];   // emails allowed to view; empty = all viewers
  createdAt: string;    // ISO 8601
  updatedAt: string;    // ISO 8601
}

/** Referrer entry within a REFERRERS traffic record */
export interface ReferrerEntry {
  referrer: string;
  count: number;
  uniques: number;
}

/** Path entry within a PATHS traffic record */
export interface PathEntry {
  path: string;
  title: string;
  count: number;
  uniques: number;
}

/** Traffic data stored in DynamoDB (SK = VIEWS#|CLONES#|REFERRERS#|PATHS# + date) */
export interface TrafficData {
  PK: string;           // REPO#{owner}/{repo}
  SK: string;           // e.g. VIEWS#2024-01-15
  count?: number;
  uniques?: number;
  referrers?: ReferrerEntry[];
  paths?: PathEntry[];
  ttl: number;          // Unix epoch (ingestion date + 730 days)
  ingestedAt: string;   // ISO 8601
}

/** Contributor entry within a CONTRIBUTORS stats record */
export interface ContributorEntry {
  author: string;
  totalCommits: number;
  weeks: unknown[];
}

/** Statistics data stored in DynamoDB (SK = COMMITS#|CODE_FREQ#|CONTRIBUTORS# + week) */
export interface StatsData {
  PK: string;           // REPO#{owner}/{repo}
  SK: string;           // e.g. COMMITS#2024-W03
  weekStart?: string;   // ISO 8601 date (Sunday)
  totalCommits?: number;
  days?: number[];      // 7 daily commit counts (Sun–Sat)
  additions?: number;
  deletions?: number;
  contributors?: ContributorEntry[];
  ttl: number;          // Unix epoch (ingestion date + 730 days)
  ingestedAt: string;   // ISO 8601
}


// ---------------------------------------------------------------------------
// Ingestion Event
// ---------------------------------------------------------------------------

/** Event payload for the ingestion Lambda (EventBridge or async invoke) */
export interface IngestionEvent {
  type: 'scheduled' | 'on-demand';
  repoIds?: string[];
}

// ---------------------------------------------------------------------------
// API Request / Response Types
// ---------------------------------------------------------------------------

// -- Repo configuration endpoints ------------------------------------------

export interface AddRepoRequest {
  repoUrl: string;
  pat: string;
  visibleTo?: string[];
}

export interface UpdateRepoRequest {
  repoUrl?: string;
  pat?: string;
  visibleTo?: string[];
}

export interface RepoResponse {
  repoId: string;       // {owner}/{repo}
  repoUrl: string;
  owner: string;
  repo: string;
  maskedPat: string;     // last 4 chars visible
  visibleTo: string[];   // emails allowed to view; empty = all
  createdAt: string;
  updatedAt: string;
}

export interface RepoListResponse {
  repos: RepoResponse[];
}

// -- Refresh endpoints -----------------------------------------------------

export interface RefreshResponse {
  message: string;
}

// -- Traffic query endpoints -----------------------------------------------

export interface TrafficQuery {
  repoIds?: string[];
  startDate?: string;    // YYYY-MM-DD
  endDate?: string;      // YYYY-MM-DD
}

export interface ViewsRecord {
  date: string;
  count: number;
  uniques: number;
}

export interface ClonesRecord {
  date: string;
  count: number;
  uniques: number;
}

export interface ReferrersRecord {
  date: string;
  referrers: ReferrerEntry[];
}

export interface PathsRecord {
  date: string;
  paths: PathEntry[];
}

export interface TrafficResponse<T> {
  repoId: string;
  data: T[];
}

// -- Stats query endpoints -------------------------------------------------

export interface StatsQuery {
  repoIds?: string[];
  startDate?: string;
  endDate?: string;
}

export interface CommitsRecord {
  weekStart: string;
  totalCommits: number;
  days: number[];
}

export interface CodeFrequencyRecord {
  weekStart: string;
  additions: number;
  deletions: number;
}

export interface ContributorsRecord {
  weekStart: string;
  contributors: ContributorEntry[];
}

export interface StatsResponse<T> {
  repoId: string;
  data: T[];
}

// -- Summary endpoint ------------------------------------------------------

export interface SummaryResponse {
  totalViews: number;
  totalClones: number;
  totalUniqueVisitors: number;
  totalUniqueCloners: number;
}

// -- Issues endpoints ------------------------------------------------------

/** Label attached to a GitHub issue */
export interface IssueLabel {
  name: string;
  color: string;
}

/** Single GitHub issue item in the API response */
export interface IssueItem {
  number: number;
  title: string;
  state: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  labels: IssueLabel[];
  assignee: string | null;
  isPullRequest: boolean;
}

/** Response from GET /repos/{owner}/{repo}/issues */
export interface IssuesResponse {
  repoId: string;
  issues: IssueItem[];
  page: number;
  perPage: number;
  totalCount: number;
}

// -- Error response --------------------------------------------------------

export interface ApiErrorResponse {
  error: string;
  message: string;
}
