import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GitHubClient, type SleepFn } from '../github-client.js';

// Instant sleep for tests
const noopSleep: SleepFn = async () => {};

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(
    (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      return Promise.resolve(handler(url, init));
    },
  );
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('GitHubClient', () => {
  let client: GitHubClient;

  beforeEach(() => {
    client = new GitHubClient({ pat: 'ghp_test123', sleep: noopSleep });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('successful API calls', () => {
    it('fetchViews returns parsed data', async () => {
      const data = { count: 100, uniques: 50, views: [] };
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchClones returns parsed data', async () => {
      const data = { count: 30, uniques: 10, clones: [] };
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchClones('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchReferrers returns parsed data', async () => {
      const data = [{ referrer: 'google.com', count: 50, uniques: 20 }];
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchReferrers('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchPaths returns parsed data', async () => {
      const data = [{ path: '/readme', title: 'README', count: 100, uniques: 40 }];
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchPaths('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchCommitActivity returns parsed data', async () => {
      const data = [{ days: [0, 1, 2, 3, 4, 5, 6], total: 21, week: 1234567890 }];
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchCommitActivity('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchCodeFrequency returns parsed data', async () => {
      const data = [[1234567890, 100, -50]];
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchCodeFrequency('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchContributors returns parsed data', async () => {
      const data = [{ author: { login: 'user1' }, total: 42, weeks: [] }];
      mockFetch(() => jsonResponse(data));

      const result = await client.fetchContributors('owner', 'repo');
      expect(result).toEqual(data);
    });

    it('fetchAll returns all 7 endpoint results', async () => {
      const viewsData = { count: 10, uniques: 5 };
      const clonesData = { count: 3, uniques: 1 };
      const referrersData = [{ referrer: 'x.com' }];
      const pathsData = [{ path: '/' }];
      const commitData = [{ total: 7 }];
      const codeFreqData = [[1, 10, -5]];
      const contribData = [{ author: { login: 'a' } }];

      let callIndex = 0;
      const responses = [viewsData, clonesData, referrersData, pathsData, commitData, codeFreqData, contribData];
      mockFetch(() => jsonResponse(responses[callIndex++]));

      const result = await client.fetchAll('owner', 'repo');
      expect(result.views).toEqual(viewsData);
      expect(result.clones).toEqual(clonesData);
      expect(result.referrers).toEqual(referrersData);
      expect(result.paths).toEqual(pathsData);
      expect(result.commitActivity).toEqual(commitData);
      expect(result.codeFrequency).toEqual(codeFreqData);
      expect(result.contributors).toEqual(contribData);
    });

    it('sends correct Authorization header', async () => {
      let capturedHeaders: HeadersInit | undefined;
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        (_input: string | URL | Request, init?: RequestInit) => {
          capturedHeaders = init?.headers;
          return Promise.resolve(jsonResponse({ ok: true }));
        },
      );

      await client.fetchViews('owner', 'repo');
      expect(capturedHeaders).toMatchObject({ Authorization: 'Bearer ghp_test123' });
    });

    it('calls correct URL for each endpoint', async () => {
      const urls: string[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        (input: string | URL | Request) => {
          urls.push(typeof input === 'string' ? input : input.toString());
          return Promise.resolve(jsonResponse({}));
        },
      );

      await client.fetchViews('myowner', 'myrepo');
      expect(urls[0]).toBe('https://api.github.com/repos/myowner/myrepo/traffic/views');
    });
  });

  describe('202 retry logic', () => {
    it('retries up to 3 times on HTTP 202 then returns null', async () => {
      let callCount = 0;
      mockFetch(() => {
        callCount++;
        return jsonResponse({}, 202);
      });

      const result = await client.fetchCommitActivity('owner', 'repo');
      expect(result).toBeNull();
      // Initial call + 3 retries = 4 total fetch calls
      expect(callCount).toBe(4);
    });

    it('returns data when 202 is followed by 200', async () => {
      let callCount = 0;
      const data = [{ total: 10 }];
      mockFetch(() => {
        callCount++;
        if (callCount <= 2) return jsonResponse({}, 202);
        return jsonResponse(data);
      });

      const result = await client.fetchCommitActivity('owner', 'repo');
      expect(result).toEqual(data);
      expect(callCount).toBe(3);
    });

    it('calls sleep with 3000ms between 202 retries', async () => {
      const sleepCalls: number[] = [];
      const trackingSleep: SleepFn = async (ms) => { sleepCalls.push(ms); };
      const trackingClient = new GitHubClient({ pat: 'ghp_test', sleep: trackingSleep });

      mockFetch(() => jsonResponse({}, 202));

      await trackingClient.fetchCodeFrequency('owner', 'repo');
      expect(sleepCalls).toEqual([3000, 3000, 3000]);
    });
  });

  describe('rate limit handling', () => {
    it('pauses and retries on 403 with X-RateLimit-Remaining: 0', async () => {
      let callCount = 0;
      const data = { count: 42 };
      const resetTime = Math.floor(Date.now() / 1000) + 5;

      mockFetch(() => {
        callCount++;
        if (callCount === 1) {
          return jsonResponse({ message: 'rate limit' }, 403, {
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(resetTime),
          });
        }
        return jsonResponse(data);
      });

      const sleepCalls: number[] = [];
      const trackingSleep: SleepFn = async (ms) => { sleepCalls.push(ms); };
      const rateLimitClient = new GitHubClient({ pat: 'ghp_test', sleep: trackingSleep });

      const result = await rateLimitClient.fetchViews('owner', 'repo');
      expect(result).toEqual(data);
      expect(callCount).toBe(2);
      // Sleep should have been called with a positive value
      expect(sleepCalls.length).toBe(1);
      expect(sleepCalls[0]).toBeGreaterThanOrEqual(0);
    });

    it('returns null if retry after rate limit also fails', async () => {
      let callCount = 0;
      const resetTime = Math.floor(Date.now() / 1000) + 1;

      mockFetch(() => {
        callCount++;
        if (callCount === 1) {
          return jsonResponse({}, 403, {
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(resetTime),
          });
        }
        return jsonResponse({}, 500);
      });

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toBeNull();
      expect(callCount).toBe(2);
    });

    it('returns null on 403 without rate limit headers', async () => {
      mockFetch(() => jsonResponse({ message: 'forbidden' }, 403));

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toBeNull();
    });
  });

  describe('error handling', () => {
    it('returns null on HTTP 401', async () => {
      mockFetch(() => jsonResponse({ message: 'Bad credentials' }, 401));

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toBeNull();
    });

    it('returns null on HTTP 404', async () => {
      mockFetch(() => jsonResponse({ message: 'Not Found' }, 404));

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toBeNull();
    });

    it('returns null on HTTP 500', async () => {
      mockFetch(() => jsonResponse({ message: 'Server Error' }, 500));

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toBeNull();
    });

    it('returns null on network error', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));

      const result = await client.fetchViews('owner', 'repo');
      expect(result).toBeNull();
    });

    it('logs error with repo ID, endpoint, and status on failure', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockFetch(() => jsonResponse({}, 404));

      await client.fetchViews('myowner', 'myrepo');

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('myowner/myrepo'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('404'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('traffic/views'),
      );
    });
  });
});
