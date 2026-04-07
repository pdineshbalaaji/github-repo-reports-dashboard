import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  listRepos,
  addRepo,
  updateRepo,
  deleteRepo,
  refreshRepo,
  refreshAll,
  getViews,
  getClones,
  getReferrers,
  getPaths,
  getCommitActivity,
  getCodeFrequency,
  getContributors,
  getSummary,
} from './client';

const TOKENS_KEY = 'github_reports_tokens';
const fakeToken = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.test.sig';

function storeToken() {
  sessionStorage.setItem(
    TOKENS_KEY,
    JSON.stringify({ idToken: fakeToken, accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600000 }),
  );
}

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  sessionStorage.clear();
  fetchSpy = vi.fn();
  globalThis.fetch = fetchSpy;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mockResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

describe('API client', () => {
  it('sends Authorization header with stored token', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({ repos: [] }));

    await listRepos();

    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers['Authorization']).toBe(`Bearer ${fakeToken}`);
  });

  it('omits Authorization header when no token stored', async () => {
    fetchSpy.mockReturnValue(mockResponse({ repos: [] }));

    await listRepos();

    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers['Authorization']).toBeUndefined();
  });

  it('redirects to /login on 401 response', async () => {
    storeToken();
    const hrefSetter = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { href: '/', get pathname() { return '/'; } },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window.location, 'href', { set: hrefSetter, get: () => '/', configurable: true });

    fetchSpy.mockReturnValue(mockResponse({ message: 'Unauthorized' }, 401));

    await expect(listRepos()).rejects.toThrow('Unauthorized');
    expect(sessionStorage.getItem(TOKENS_KEY)).toBeNull();
    expect(hrefSetter).toHaveBeenCalledWith('/login');
  });

  it('throws with API error message on non-401 error', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({ message: 'Repo not found' }, 404));

    await expect(listRepos()).rejects.toThrow('Repo not found');
  });

  it('throws connection error on network failure', async () => {
    storeToken();
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(listRepos()).rejects.toThrow('Connection error — please check your network');
  });

  it('listRepos calls GET /repos', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({ repos: [] }));

    const result = await listRepos();

    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/repos$/);
    expect(result).toEqual({ repos: [] });
  });

  it('addRepo calls POST /repos with body', async () => {
    storeToken();
    const repo = { repoId: 'o/r', repoUrl: 'https://github.com/o/r', owner: 'o', repo: 'r', maskedPat: '****1234', createdAt: '', updatedAt: '' };
    fetchSpy.mockReturnValue(mockResponse(repo));

    await addRepo('https://github.com/o/r', 'ghp_test1234');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/repos$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ repoUrl: 'https://github.com/o/r', pat: 'ghp_test1234' });
  });

  it('updateRepo calls PUT /repos/{owner}/{repo}', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({}));

    await updateRepo('owner', 'repo', { pat: 'new-pat' });

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/repos\/owner\/repo$/);
    expect(init.method).toBe('PUT');
  });

  it('deleteRepo calls DELETE /repos/{owner}/{repo}', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({}));

    await deleteRepo('owner', 'repo');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/repos\/owner\/repo$/);
    expect(init.method).toBe('DELETE');
  });

  it('refreshRepo calls POST /repos/{owner}/{repo}/refresh', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({ message: 'ok' }));

    await refreshRepo('owner', 'repo');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/repos\/owner\/repo\/refresh$/);
    expect(init.method).toBe('POST');
  });

  it('refreshAll calls POST /repos/refresh-all', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse({ message: 'ok' }));

    await refreshAll();

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/\/repos\/refresh-all$/);
    expect(init.method).toBe('POST');
  });

  it('getViews passes query params', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));

    await getViews(['o/r'], '2024-01-01', '2024-01-31');

    const url = fetchSpy.mock.calls[0][0] as string;
    expect(url).toContain('/traffic/views');
    expect(url).toContain('repoIds%5B%5D=o%2Fr');
    expect(url).toContain('startDate=2024-01-01');
    expect(url).toContain('endDate=2024-01-31');
  });

  it('getSummary passes query params', async () => {
    storeToken();
    const summary = { totalViews: 10, totalClones: 5, totalUniqueVisitors: 3, totalUniqueCloners: 2 };
    fetchSpy.mockReturnValue(mockResponse(summary));

    const result = await getSummary(['o/r'], '2024-01-01', '2024-01-31');

    expect(result).toEqual(summary);
    const url = fetchSpy.mock.calls[0][0] as string;
    expect(url).toContain('/summary');
  });

  it('getClones calls /traffic/clones', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));
    await getClones();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/traffic\/clones/);
  });

  it('getReferrers calls /traffic/referrers', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));
    await getReferrers();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/traffic\/referrers/);
  });

  it('getPaths calls /traffic/paths', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));
    await getPaths();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/traffic\/paths/);
  });

  it('getCommitActivity calls /stats/commits', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));
    await getCommitActivity();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/stats\/commits/);
  });

  it('getCodeFrequency calls /stats/code-frequency', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));
    await getCodeFrequency();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/stats\/code-frequency/);
  });

  it('getContributors calls /stats/contributors', async () => {
    storeToken();
    fetchSpy.mockReturnValue(mockResponse([]));
    await getContributors();
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/stats\/contributors/);
  });
});
