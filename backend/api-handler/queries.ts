import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { buildPK, SK_PREFIX } from '../shared/index.js';

const ddbClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE_NAME = process.env.TABLE_NAME ?? '';

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/**
 * Parses repoIds from query string parameters.
 * Supports `repoIds[]` or `repoIds` as comma-separated values.
 */
function parseRepoIds(event: APIGatewayProxyEventV2): string[] {
  const params = event.queryStringParameters ?? {};
  const raw = params['repoIds[]'] ?? params['repoIds'] ?? '';
  if (!raw) return [];
  return raw.split(',').map((id) => id.trim()).filter(Boolean);
}

/**
 * Parses startDate and endDate from query string parameters.
 * Returns defaults if not provided: startDate = 30 days ago, endDate = today.
 */
function parseDateRange(event: APIGatewayProxyEventV2): { startDate: string; endDate: string } {
  const params = event.queryStringParameters ?? {};
  const now = new Date();
  const defaultEnd = now.toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const defaultStart = thirtyDaysAgo.toISOString().slice(0, 10);

  return {
    startDate: params['startDate'] ?? defaultStart,
    endDate: params['endDate'] ?? defaultEnd,
  };
}

/**
 * Converts a YYYY-MM-DD date string to an approximate ISO week string (YYYY-Www).
 */
function dateToISOWeek(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00Z');
  const dayOfWeek = date.getUTCDay();
  // Adjust to Thursday of the current week (ISO week date algorithm)
  const thursday = new Date(date);
  thursday.setUTCDate(date.getUTCDate() - ((dayOfWeek + 6) % 7) + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
}

/**
 * Queries DynamoDB for records matching a PK and SK range using begins_with + BETWEEN.
 */
async function queryByRange(
  pk: string,
  skPrefix: string,
  startSuffix: string,
  endSuffix: string,
): Promise<Record<string, unknown>[]> {
  const skStart = `${skPrefix}${startSuffix}`;
  const skEnd = `${skPrefix}${endSuffix}`;

  const result = await ddbClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'PK = :pk AND SK BETWEEN :skStart AND :skEnd',
      ExpressionAttributeValues: {
        ':pk': pk,
        ':skStart': skStart,
        ':skEnd': skEnd,
      },
    }),
  );

  return (result.Items ?? []) as Record<string, unknown>[];
}

/**
 * Extracts the date/week portion from a sort key (everything after the prefix).
 */
function extractSKSuffix(sk: string, prefix: string): string {
  return sk.startsWith(prefix) ? sk.slice(prefix.length) : sk;
}

// ---------------------------------------------------------------------------
// Traffic endpoints
// ---------------------------------------------------------------------------

/** GET /traffic/views */
export async function getViews(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.VIEWS, startDate, endDate);
      return {
        repoId,
        data: items.map((item) => ({
          date: extractSKSuffix(item.SK as string, SK_PREFIX.VIEWS),
          count: item.count ?? 0,
          uniques: item.uniques ?? 0,
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

/** GET /traffic/clones */
export async function getClones(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.CLONES, startDate, endDate);
      return {
        repoId,
        data: items.map((item) => ({
          date: extractSKSuffix(item.SK as string, SK_PREFIX.CLONES),
          count: item.count ?? 0,
          uniques: item.uniques ?? 0,
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

/** GET /traffic/referrers */
export async function getReferrers(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.REFERRERS, startDate, endDate);
      return {
        repoId,
        data: items.map((item) => ({
          date: extractSKSuffix(item.SK as string, SK_PREFIX.REFERRERS),
          referrers: item.referrers ?? [],
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

/** GET /traffic/paths */
export async function getPaths(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.PATHS, startDate, endDate);
      return {
        repoId,
        data: items.map((item) => ({
          date: extractSKSuffix(item.SK as string, SK_PREFIX.PATHS),
          paths: item.paths ?? [],
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

// ---------------------------------------------------------------------------
// Stats endpoints
// ---------------------------------------------------------------------------

/** GET /stats/commits */
export async function getCommitActivity(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);
  const startWeek = dateToISOWeek(startDate);
  const endWeek = dateToISOWeek(endDate);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.COMMITS, startWeek, endWeek);
      return {
        repoId,
        data: items.map((item) => ({
          weekStart: item.weekStart ?? extractSKSuffix(item.SK as string, SK_PREFIX.COMMITS),
          totalCommits: item.totalCommits ?? 0,
          days: item.days ?? [],
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

/** GET /stats/code-frequency */
export async function getCodeFrequency(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);
  const startWeek = dateToISOWeek(startDate);
  const endWeek = dateToISOWeek(endDate);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.CODE_FREQ, startWeek, endWeek);
      return {
        repoId,
        data: items.map((item) => ({
          weekStart: item.weekStart ?? extractSKSuffix(item.SK as string, SK_PREFIX.CODE_FREQ),
          additions: item.additions ?? 0,
          deletions: item.deletions ?? 0,
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

/** GET /stats/contributors */
export async function getContributors(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);
  const startWeek = dateToISOWeek(startDate);
  const endWeek = dateToISOWeek(endDate);

  const results = await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);
      const items = await queryByRange(pk, SK_PREFIX.CONTRIBUTORS, startWeek, endWeek);
      return {
        repoId,
        data: items.map((item) => ({
          weekStart: item.weekStart ?? extractSKSuffix(item.SK as string, SK_PREFIX.CONTRIBUTORS),
          contributors: item.contributors ?? [],
        })),
      };
    }),
  );

  return jsonResponse(200, results);
}

// ---------------------------------------------------------------------------
// Summary endpoint
// ---------------------------------------------------------------------------

/** GET /summary */
export async function getSummary(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const repoIds = parseRepoIds(event);
  if (repoIds.length === 0) {
    return jsonResponse(400, { error: 'MissingParams', message: 'repoIds[] query parameter is required' });
  }
  const { startDate, endDate } = parseDateRange(event);

  let totalViews = 0;
  let totalClones = 0;
  let totalUniqueVisitors = 0;
  let totalUniqueCloners = 0;

  await Promise.all(
    repoIds.map(async (repoId) => {
      const [owner, repo] = repoId.split('/');
      const pk = buildPK(owner, repo);

      const [viewItems, cloneItems] = await Promise.all([
        queryByRange(pk, SK_PREFIX.VIEWS, startDate, endDate),
        queryByRange(pk, SK_PREFIX.CLONES, startDate, endDate),
      ]);

      for (const item of viewItems) {
        totalViews += (item.count as number) ?? 0;
        totalUniqueVisitors += (item.uniques as number) ?? 0;
      }
      for (const item of cloneItems) {
        totalClones += (item.count as number) ?? 0;
        totalUniqueCloners += (item.uniques as number) ?? 0;
      }
    }),
  );

  return jsonResponse(200, {
    totalViews,
    totalClones,
    totalUniqueVisitors,
    totalUniqueCloners,
  });
}

// Export dateToISOWeek for testing
export { dateToISOWeek, parseRepoIds, parseDateRange };
