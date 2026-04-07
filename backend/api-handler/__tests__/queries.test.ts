import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

vi.stubEnv('TABLE_NAME', 'TestTable');
vi.stubEnv('INGESTION_FUNCTION_NAME', 'TestIngestionFn');

const ddbMock = mockClient(DynamoDBDocumentClient);

let getViews: typeof import('../queries').getViews;
let getClones: typeof import('../queries').getClones;
let getReferrers: typeof import('../queries').getReferrers;
let getPaths: typeof import('../queries').getPaths;
let getCommitActivity: typeof import('../queries').getCommitActivity;
let getCodeFrequency: typeof import('../queries').getCodeFrequency;
let getContributors: typeof import('../queries').getContributors;
let getSummary: typeof import('../queries').getSummary;
let handler: typeof import('../index').handler;

beforeEach(async () => {
  ddbMock.reset();
  vi.restoreAllMocks();

  const mod = await import('../queries');
  getViews = mod.getViews;
  getClones = mod.getClones;
  getReferrers = mod.getReferrers;
  getPaths = mod.getPaths;
  getCommitActivity = mod.getCommitActivity;
  getCodeFrequency = mod.getCodeFrequency;
  getContributors = mod.getContributors;
  getSummary = mod.getSummary;

  const indexMod = await import('../index');
  handler = indexMod.handler;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function makeEvent(overrides: {
  method?: string;
  path?: string;
  queryParams?: Record<string, string>;
  groups?: string[];
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', queryParams = {}, groups = ['viewer'] } = overrides;
  const claims: Record<string, string> = {};
  if (groups.length > 0) {
    claims['cognito:groups'] = JSON.stringify(groups);
  }
  return {
    requestContext: {
      authorizer: { jwt: { claims, scopes: [] } },
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'test' },
      accountId: '123', apiId: 'api', domainName: 'test', domainPrefix: 'test',
      requestId: 'req', routeKey: `${method} ${path}`, stage: '$default', time: '', timeEpoch: 0,
    },
    rawPath: path,
    rawQueryString: '',
    headers: {},
    queryStringParameters: Object.keys(queryParams).length > 0 ? queryParams : undefined,
    isBase64Encoded: false,
    version: '2.0',
    routeKey: `${method} ${path}`,
  } as unknown as APIGatewayProxyEventV2;
}

function resp(raw: unknown): { statusCode: number; body: unknown } {
  const r = raw as { statusCode: number; body?: string };
  return { statusCode: r.statusCode, body: JSON.parse(r.body ?? '{}') };
}

// ---------------------------------------------------------------------------
// GET /traffic/views
// ---------------------------------------------------------------------------
describe('getViews', () => {
  it('returns 400 when repoIds is missing', async () => {
    const event = makeEvent({ path: '/traffic/views' });
    const r = resp(await getViews(event));
    expect(r.statusCode).toBe(400);
    expect((r.body as Record<string, unknown>).error).toBe('MissingParams');
  });

  it('returns filtered views for a date range', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { PK: 'REPO#owner/repo', SK: 'VIEWS#2024-01-15', count: 100, uniques: 50 },
        { PK: 'REPO#owner/repo', SK: 'VIEWS#2024-01-16', count: 200, uniques: 80 },
      ],
    });

    const event = makeEvent({
      path: '/traffic/views',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-15', endDate: '2024-01-16' },
    });
    const r = resp(await getViews(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ date: string; count: number; uniques: number }> }>;
    expect(body).toHaveLength(1);
    expect(body[0].repoId).toBe('owner/repo');
    expect(body[0].data).toHaveLength(2);
    expect(body[0].data[0]).toEqual({ date: '2024-01-15', count: 100, uniques: 50 });
    expect(body[0].data[1]).toEqual({ date: '2024-01-16', count: 200, uniques: 80 });
  });

  it('supports multi-repo queries', async () => {
    ddbMock.on(QueryCommand).callsFake((input) => {
      const pk = input.ExpressionAttributeValues?.[':pk'];
      if (pk === 'REPO#owner1/repo1') {
        return { Items: [{ PK: pk, SK: 'VIEWS#2024-01-15', count: 10, uniques: 5 }] };
      }
      return { Items: [{ PK: pk, SK: 'VIEWS#2024-01-15', count: 20, uniques: 8 }] };
    });

    const event = makeEvent({
      path: '/traffic/views',
      queryParams: { 'repoIds[]': 'owner1/repo1,owner2/repo2', startDate: '2024-01-15', endDate: '2024-01-15' },
    });
    const r = resp(await getViews(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: unknown[] }>;
    expect(body).toHaveLength(2);
    expect(body[0].repoId).toBe('owner1/repo1');
    expect(body[1].repoId).toBe('owner2/repo2');
  });

  it('supports repoIds without brackets', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const event = makeEvent({
      path: '/traffic/views',
      queryParams: { repoIds: 'owner/repo', startDate: '2024-01-15', endDate: '2024-01-15' },
    });
    const r = resp(await getViews(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: unknown[] }>;
    expect(body).toHaveLength(1);
    expect(body[0].repoId).toBe('owner/repo');
    expect(body[0].data).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// GET /traffic/clones
// ---------------------------------------------------------------------------
describe('getClones', () => {
  it('returns clone data for a repo', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { PK: 'REPO#owner/repo', SK: 'CLONES#2024-01-15', count: 30, uniques: 12 },
      ],
    });

    const event = makeEvent({
      path: '/traffic/clones',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-15', endDate: '2024-01-15' },
    });
    const r = resp(await getClones(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ date: string; count: number; uniques: number }> }>;
    expect(body[0].data[0]).toEqual({ date: '2024-01-15', count: 30, uniques: 12 });
  });
});

// ---------------------------------------------------------------------------
// GET /traffic/referrers
// ---------------------------------------------------------------------------
describe('getReferrers', () => {
  it('returns referrer data for a repo', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          PK: 'REPO#owner/repo',
          SK: 'REFERRERS#2024-01-15',
          referrers: [{ referrer: 'google.com', count: 50, uniques: 30 }],
        },
      ],
    });

    const event = makeEvent({
      path: '/traffic/referrers',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-15', endDate: '2024-01-15' },
    });
    const r = resp(await getReferrers(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ date: string; referrers: unknown[] }> }>;
    expect(body[0].data[0].referrers).toEqual([{ referrer: 'google.com', count: 50, uniques: 30 }]);
  });
});

// ---------------------------------------------------------------------------
// GET /traffic/paths
// ---------------------------------------------------------------------------
describe('getPaths', () => {
  it('returns paths data for a repo', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          PK: 'REPO#owner/repo',
          SK: 'PATHS#2024-01-15',
          paths: [{ path: '/readme', title: 'README', count: 100, uniques: 60 }],
        },
      ],
    });

    const event = makeEvent({
      path: '/traffic/paths',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-15', endDate: '2024-01-15' },
    });
    const r = resp(await getPaths(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ date: string; paths: unknown[] }> }>;
    expect(body[0].data[0].paths).toEqual([{ path: '/readme', title: 'README', count: 100, uniques: 60 }]);
  });
});

// ---------------------------------------------------------------------------
// GET /stats/commits
// ---------------------------------------------------------------------------
describe('getCommitActivity', () => {
  it('returns commit activity data', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { PK: 'REPO#owner/repo', SK: 'COMMITS#2024-W03', weekStart: '2024-01-14', totalCommits: 15, days: [1, 2, 3, 4, 2, 1, 2] },
      ],
    });

    const event = makeEvent({
      path: '/stats/commits',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-14', endDate: '2024-01-20' },
    });
    const r = resp(await getCommitActivity(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ weekStart: string; totalCommits: number; days: number[] }> }>;
    expect(body[0].data[0].totalCommits).toBe(15);
    expect(body[0].data[0].days).toEqual([1, 2, 3, 4, 2, 1, 2]);
  });
});

// ---------------------------------------------------------------------------
// GET /stats/code-frequency
// ---------------------------------------------------------------------------
describe('getCodeFrequency', () => {
  it('returns code frequency data', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { PK: 'REPO#owner/repo', SK: 'CODE_FREQ#2024-W03', weekStart: '2024-01-14', additions: 500, deletions: 120 },
      ],
    });

    const event = makeEvent({
      path: '/stats/code-frequency',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-14', endDate: '2024-01-20' },
    });
    const r = resp(await getCodeFrequency(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ weekStart: string; additions: number; deletions: number }> }>;
    expect(body[0].data[0].additions).toBe(500);
    expect(body[0].data[0].deletions).toBe(120);
  });
});

// ---------------------------------------------------------------------------
// GET /stats/contributors
// ---------------------------------------------------------------------------
describe('getContributors', () => {
  it('returns contributors data', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        {
          PK: 'REPO#owner/repo',
          SK: 'CONTRIBUTORS#2024-W03',
          weekStart: '2024-01-14',
          contributors: [{ author: 'alice', totalCommits: 10, weeks: [] }],
        },
      ],
    });

    const event = makeEvent({
      path: '/stats/contributors',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-14', endDate: '2024-01-20' },
    });
    const r = resp(await getContributors(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as Array<{ repoId: string; data: Array<{ weekStart: string; contributors: unknown[] }> }>;
    expect(body[0].data[0].contributors).toEqual([{ author: 'alice', totalCommits: 10, weeks: [] }]);
  });
});

// ---------------------------------------------------------------------------
// GET /summary
// ---------------------------------------------------------------------------
describe('getSummary', () => {
  it('returns 400 when repoIds is missing', async () => {
    const event = makeEvent({ path: '/summary' });
    const r = resp(await getSummary(event));
    expect(r.statusCode).toBe(400);
  });

  it('aggregates totals correctly across records', async () => {
    ddbMock.on(QueryCommand).callsFake((input) => {
      const skStart = input.ExpressionAttributeValues?.[':skStart'] as string;
      if (skStart.startsWith('VIEWS#')) {
        return {
          Items: [
            { PK: 'REPO#owner/repo', SK: 'VIEWS#2024-01-15', count: 100, uniques: 50 },
            { PK: 'REPO#owner/repo', SK: 'VIEWS#2024-01-16', count: 200, uniques: 80 },
          ],
        };
      }
      if (skStart.startsWith('CLONES#')) {
        return {
          Items: [
            { PK: 'REPO#owner/repo', SK: 'CLONES#2024-01-15', count: 30, uniques: 12 },
            { PK: 'REPO#owner/repo', SK: 'CLONES#2024-01-16', count: 40, uniques: 15 },
          ],
        };
      }
      return { Items: [] };
    });

    const event = makeEvent({
      path: '/summary',
      queryParams: { 'repoIds[]': 'owner/repo', startDate: '2024-01-15', endDate: '2024-01-16' },
    });
    const r = resp(await getSummary(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as { totalViews: number; totalClones: number; totalUniqueVisitors: number; totalUniqueCloners: number };
    expect(body.totalViews).toBe(300);
    expect(body.totalClones).toBe(70);
    expect(body.totalUniqueVisitors).toBe(130);
    expect(body.totalUniqueCloners).toBe(27);
  });

  it('aggregates across multiple repos', async () => {
    ddbMock.on(QueryCommand).callsFake((input) => {
      const pk = input.ExpressionAttributeValues?.[':pk'] as string;
      const skStart = input.ExpressionAttributeValues?.[':skStart'] as string;

      if (pk === 'REPO#owner1/repo1' && skStart.startsWith('VIEWS#')) {
        return { Items: [{ PK: pk, SK: 'VIEWS#2024-01-15', count: 10, uniques: 5 }] };
      }
      if (pk === 'REPO#owner1/repo1' && skStart.startsWith('CLONES#')) {
        return { Items: [{ PK: pk, SK: 'CLONES#2024-01-15', count: 3, uniques: 2 }] };
      }
      if (pk === 'REPO#owner2/repo2' && skStart.startsWith('VIEWS#')) {
        return { Items: [{ PK: pk, SK: 'VIEWS#2024-01-15', count: 20, uniques: 8 }] };
      }
      if (pk === 'REPO#owner2/repo2' && skStart.startsWith('CLONES#')) {
        return { Items: [{ PK: pk, SK: 'CLONES#2024-01-15', count: 7, uniques: 4 }] };
      }
      return { Items: [] };
    });

    const event = makeEvent({
      path: '/summary',
      queryParams: { 'repoIds[]': 'owner1/repo1,owner2/repo2', startDate: '2024-01-15', endDate: '2024-01-15' },
    });
    const r = resp(await getSummary(event));
    expect(r.statusCode).toBe(200);

    const body = r.body as { totalViews: number; totalClones: number; totalUniqueVisitors: number; totalUniqueCloners: number };
    expect(body.totalViews).toBe(30);
    expect(body.totalClones).toBe(10);
    expect(body.totalUniqueVisitors).toBe(13);
    expect(body.totalUniqueCloners).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// Router integration
// ---------------------------------------------------------------------------
describe('handler routing for query endpoints', () => {
  it('routes GET /traffic/views', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/traffic/views', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /traffic/clones', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/traffic/clones', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /traffic/referrers', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/traffic/referrers', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /traffic/paths', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/traffic/paths', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /stats/commits', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/stats/commits', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /stats/code-frequency', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/stats/code-frequency', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /stats/contributors', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/stats/contributors', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });

  it('routes GET /summary', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const event = makeEvent({ path: '/summary', queryParams: { 'repoIds[]': 'o/r' } });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(200);
  });
});
