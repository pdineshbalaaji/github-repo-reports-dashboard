// Frontend API types — mirrors backend/shared/types.ts response shapes

// -- Repo configuration ----------------------------------------------------

export interface RepoResponse {
  repoId: string;
  repoUrl: string;
  owner: string;
  repo: string;
  maskedPat: string;
  visibleTo: string[];
  createdAt: string;
  updatedAt: string;
}

export interface RepoListResponse {
  repos: RepoResponse[];
}

// -- Refresh ---------------------------------------------------------------

export interface RefreshResponse {
  message: string;
}

// -- Traffic ---------------------------------------------------------------

export interface ReferrerEntry {
  referrer: string;
  count: number;
  uniques: number;
}

export interface PathEntry {
  path: string;
  title: string;
  count: number;
  uniques: number;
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

// -- Stats -----------------------------------------------------------------

export interface ContributorEntry {
  author: string;
  totalCommits: number;
  weeks: unknown[];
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

// -- Summary ---------------------------------------------------------------

export interface SummaryResponse {
  totalViews: number;
  totalClones: number;
  totalUniqueVisitors: number;
  totalUniqueCloners: number;
}

// -- Issues ----------------------------------------------------------------

export interface IssueLabel {
  name: string;
  color: string;
}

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

export interface IssuesResponse {
  repoId: string;
  issues: IssueItem[];
  page: number;
  perPage: number;
  totalCount: number;
}

// -- Error -----------------------------------------------------------------

export interface ApiErrorResponse {
  error: string;
  message: string;
}
