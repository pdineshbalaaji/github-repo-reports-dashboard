/**
 * GitHub API client with retry (HTTP 202) and rate-limit (HTTP 403) handling.
 * Uses native fetch (Node.js 18+).
 */

const GITHUB_API_BASE = 'https://api.github.com';
const MAX_202_RETRIES = 3;
const RETRY_DELAY_MS = 3000;

export type SleepFn = (ms: number) => Promise<void>;

export const defaultSleep: SleepFn = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface GitHubClientOptions {
  pat: string;
  sleep?: SleepFn;
}

export interface FetchAllResult {
  views: unknown | null;
  clones: unknown | null;
  referrers: unknown | null;
  paths: unknown | null;
  commitActivity: unknown | null;
  codeFrequency: unknown | null;
  contributors: unknown | null;
}

export class GitHubClient {
  private readonly pat: string;
  private readonly sleep: SleepFn;

  constructor(options: GitHubClientOptions) {
    this.pat = options.pat;
    this.sleep = options.sleep ?? defaultSleep;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.pat}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  }

  /**
   * Core request method with 202 retry and rate-limit handling.
   * Returns parsed JSON on success, or null on failure.
   */
  private async request(
    owner: string,
    repo: string,
    endpoint: string,
  ): Promise<unknown | null> {
    const url = `${GITHUB_API_BASE}/repos/${owner}/${repo}/${endpoint}`;

    for (let attempt = 0; attempt <= MAX_202_RETRIES; attempt++) {
      let response: Response;
      try {
        response = await fetch(url, { headers: this.headers() });
      } catch (err) {
        console.error(
          `[GitHubClient] Network error for ${owner}/${repo} endpoint=${endpoint}: ${err}`,
        );
        return null;
      }

      // Rate limit handling: 403 with X-RateLimit-Remaining: 0
      if (response.status === 403) {
        const remaining = response.headers.get('X-RateLimit-Remaining');
        if (remaining === '0') {
          const resetHeader = response.headers.get('X-RateLimit-Reset');
          if (resetHeader) {
            const resetEpoch = parseInt(resetHeader, 10);
            const nowSec = Math.floor(Date.now() / 1000);
            const waitMs = Math.max((resetEpoch - nowSec) * 1000, 0);
            console.warn(
              `[GitHubClient] Rate limited for ${owner}/${repo} endpoint=${endpoint}. Waiting ${waitMs}ms until reset.`,
            );
            await this.sleep(waitMs);
            // Retry once after waiting
            try {
              response = await fetch(url, { headers: this.headers() });
            } catch (err) {
              console.error(
                `[GitHubClient] Network error after rate-limit wait for ${owner}/${repo} endpoint=${endpoint}: ${err}`,
              );
              return null;
            }
            if (!response.ok) {
              console.error(
                `[GitHubClient] Error after rate-limit retry for ${owner}/${repo} endpoint=${endpoint} status=${response.status}`,
              );
              return null;
            }
            return await response.json();
          }
        }
        // 403 but not rate-limited
        console.error(
          `[GitHubClient] HTTP 403 for ${owner}/${repo} endpoint=${endpoint}`,
        );
        return null;
      }

      // 202 retry logic (stats endpoints computing data)
      if (response.status === 202) {
        if (attempt < MAX_202_RETRIES) {
          console.warn(
            `[GitHubClient] HTTP 202 for ${owner}/${repo} endpoint=${endpoint}, retry ${attempt + 1}/${MAX_202_RETRIES}`,
          );
          await this.sleep(RETRY_DELAY_MS);
          continue;
        }
        console.error(
          `[GitHubClient] HTTP 202 persisted after ${MAX_202_RETRIES} retries for ${owner}/${repo} endpoint=${endpoint}`,
        );
        return null;
      }

      // Success
      if (response.ok) {
        return await response.json();
      }

      // Other errors
      console.error(
        `[GitHubClient] HTTP ${response.status} for ${owner}/${repo} endpoint=${endpoint}`,
      );
      return null;
    }

    return null;
  }

  // --- Individual endpoint methods ---

  async fetchViews(owner: string, repo: string): Promise<unknown | null> {
    return this.request(owner, repo, 'traffic/views');
  }

  async fetchClones(owner: string, repo: string): Promise<unknown | null> {
    return this.request(owner, repo, 'traffic/clones');
  }

  async fetchReferrers(owner: string, repo: string): Promise<unknown | null> {
    return this.request(owner, repo, 'traffic/popular/referrers');
  }

  async fetchPaths(owner: string, repo: string): Promise<unknown | null> {
    return this.request(owner, repo, 'traffic/popular/paths');
  }

  async fetchCommitActivity(
    owner: string,
    repo: string,
  ): Promise<unknown | null> {
    return this.request(owner, repo, 'stats/commit_activity');
  }

  async fetchCodeFrequency(
    owner: string,
    repo: string,
  ): Promise<unknown | null> {
    return this.request(owner, repo, 'stats/code_frequency');
  }

  async fetchContributors(
    owner: string,
    repo: string,
  ): Promise<unknown | null> {
    return this.request(owner, repo, 'stats/contributors');
  }

  /**
   * Fetches all 7 endpoint types for a given repo.
   * Each endpoint is called independently; failures in one don't block others.
   */
  async fetchAll(owner: string, repo: string): Promise<FetchAllResult> {
    const [views, clones, referrers, paths, commitActivity, codeFrequency, contributors] =
      await Promise.all([
        this.fetchViews(owner, repo),
        this.fetchClones(owner, repo),
        this.fetchReferrers(owner, repo),
        this.fetchPaths(owner, repo),
        this.fetchCommitActivity(owner, repo),
        this.fetchCodeFrequency(owner, repo),
        this.fetchContributors(owner, repo),
      ]);

    return { views, clones, referrers, paths, commitActivity, codeFrequency, contributors };
  }
}
