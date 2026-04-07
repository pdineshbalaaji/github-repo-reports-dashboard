import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  ScanCommand,
  PutCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import { GitHubClient, type FetchAllResult } from './github-client.js';
import {
  buildPK,
  buildTrafficSK,
  buildStatsSK,
  calculateTtl,
} from '../shared/index.js';
import type { RepoConfig } from '../shared/types.js';

export interface IngestionEvent {
  type: 'scheduled' | 'on-demand';
  repoIds?: string[];
}

// Lazy-initialized clients for testability
let _ddbDoc: DynamoDBDocumentClient | undefined;
let _sm: SecretsManagerClient | undefined;

function getDdbDoc(): DynamoDBDocumentClient {
  if (!_ddbDoc) {
    _ddbDoc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  }
  return _ddbDoc;
}

function getSmClient(): SecretsManagerClient {
  if (!_sm) {
    _sm = new SecretsManagerClient({});
  }
  return _sm;
}

export async function handler(event: IngestionEvent): Promise<void> {
  const tableName = process.env.TABLE_NAME ?? '';
  console.log('Ingestion event received:', JSON.stringify(event));

  const configs = await loadRepoConfigs(tableName, event.repoIds);
  console.log(`Loaded ${configs.length} repo config(s)`);

  let reposProcessed = 0;
  let recordsStored = 0;
  let errorsEncountered = 0;

  for (const config of configs) {
    try {
      const pat = await retrievePat(config.secretArn);
      const client = new GitHubClient({ pat });
      const data = await client.fetchAll(config.owner, config.repo);
      const now = new Date();
      const stored = await writeRecords(tableName, config, data, now);
      recordsStored += stored;
      reposProcessed++;
    } catch (err) {
      errorsEncountered++;
      console.error(
        `[Ingestion] Error processing ${config.owner}/${config.repo}:`,
        err,
      );
    }
  }

  console.log(
    `[Ingestion] Summary: repos_processed=${reposProcessed}, records_stored=${recordsStored}, errors=${errorsEncountered}`,
  );
}

/**
 * Load repo configs from DynamoDB. If repoIds is provided, filter to those repos only.
 * Uses Scan with a filter on SK = CONFIG since configs span multiple partition keys.
 */
async function loadRepoConfigs(
  tableName: string,
  repoIds?: string[],
): Promise<RepoConfig[]> {
  const ddb = getDdbDoc();
  const items: RepoConfig[] = [];
  let lastKey: Record<string, unknown> | undefined;

  do {
    const result = await ddb.send(
      new ScanCommand({
        TableName: tableName,
        FilterExpression: 'SK = :sk',
        ExpressionAttributeValues: { ':sk': 'CONFIG' },
        ExclusiveStartKey: lastKey,
      }),
    );
    if (result.Items) {
      items.push(...(result.Items as unknown as RepoConfig[]));
    }
    lastKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  if (repoIds && repoIds.length > 0) {
    const idSet = new Set(repoIds);
    return items.filter((c) => idSet.has(`${c.owner}/${c.repo}`));
  }

  return items;
}

/**
 * Retrieve a GitHub PAT from Secrets Manager.
 */
async function retrievePat(secretArn: string): Promise<string> {
  const sm = getSmClient();
  const result = await sm.send(
    new GetSecretValueCommand({ SecretId: secretArn }),
  );
  const parsed = JSON.parse(result.SecretString ?? '{}');
  return parsed.pat;
}

/**
 * Write all fetched data for a single repo to DynamoDB.
 * Returns the number of records written.
 */
async function writeRecords(
  tableName: string,
  config: RepoConfig,
  data: FetchAllResult,
  now: Date,
): Promise<number> {
  const pk = buildPK(config.owner, config.repo);
  const ttl = calculateTtl(now);
  const ingestedAt = now.toISOString();
  let count = 0;

  // --- Traffic data (date-based sort keys) ---

  // Views: { views: [{ timestamp, count, uniques }], count, uniques }
  if (data.views && typeof data.views === 'object') {
    const viewsData = data.views as { views?: Array<{ timestamp: string; count: number; uniques: number }> };
    if (Array.isArray(viewsData.views)) {
      for (const entry of viewsData.views) {
        const date = entry.timestamp.slice(0, 10);
        await putItem(tableName, {
          PK: pk,
          SK: buildTrafficSK('VIEWS', date),
          count: entry.count,
          uniques: entry.uniques,
          ttl,
          ingestedAt,
        });
        count++;
      }
    }
  }

  // Clones: { clones: [{ timestamp, count, uniques }], count, uniques }
  if (data.clones && typeof data.clones === 'object') {
    const clonesData = data.clones as { clones?: Array<{ timestamp: string; count: number; uniques: number }> };
    if (Array.isArray(clonesData.clones)) {
      for (const entry of clonesData.clones) {
        const date = entry.timestamp.slice(0, 10);
        await putItem(tableName, {
          PK: pk,
          SK: buildTrafficSK('CLONES', date),
          count: entry.count,
          uniques: entry.uniques,
          ttl,
          ingestedAt,
        });
        count++;
      }
    }
  }

  // Referrers: [{ referrer, count, uniques }]
  if (Array.isArray(data.referrers)) {
    const date = now.toISOString().slice(0, 10);
    await putItem(tableName, {
      PK: pk,
      SK: buildTrafficSK('REFERRERS', date),
      referrers: data.referrers,
      ttl,
      ingestedAt,
    });
    count++;
  }

  // Paths: [{ path, title, count, uniques }]
  if (Array.isArray(data.paths)) {
    const date = now.toISOString().slice(0, 10);
    await putItem(tableName, {
      PK: pk,
      SK: buildTrafficSK('PATHS', date),
      paths: data.paths,
      ttl,
      ingestedAt,
    });
    count++;
  }

  // --- Stats data (week-based sort keys) ---

  // Commit activity: [{ days: number[], total: number, week: number }]
  if (Array.isArray(data.commitActivity)) {
    for (const entry of data.commitActivity as Array<{ days: number[]; total: number; week: number }>) {
      const weekStr = epochToISOWeek(entry.week);
      await putItem(tableName, {
        PK: pk,
        SK: buildStatsSK('COMMITS', weekStr),
        weekStart: new Date(entry.week * 1000).toISOString().slice(0, 10),
        totalCommits: entry.total,
        days: entry.days,
        ttl,
        ingestedAt,
      });
      count++;
    }
  }

  // Code frequency: [[week_epoch, additions, deletions]]
  if (Array.isArray(data.codeFrequency)) {
    for (const entry of data.codeFrequency as Array<[number, number, number]>) {
      const weekStr = epochToISOWeek(entry[0]);
      await putItem(tableName, {
        PK: pk,
        SK: buildStatsSK('CODE_FREQ', weekStr),
        weekStart: new Date(entry[0] * 1000).toISOString().slice(0, 10),
        additions: entry[1],
        deletions: entry[2],
        ttl,
        ingestedAt,
      });
      count++;
    }
  }

  // Contributors: [{ author: { login }, total, weeks: [...] }]
  if (Array.isArray(data.contributors)) {
    const weekStr = epochToISOWeek(Math.floor(now.getTime() / 1000));
    const contributors = (data.contributors as Array<{ author: { login: string }; total: number; weeks: unknown[] }>).map(
      (c) => ({
        author: c.author.login,
        totalCommits: c.total,
        weeks: c.weeks,
      }),
    );
    await putItem(tableName, {
      PK: pk,
      SK: buildStatsSK('CONTRIBUTORS', weekStr),
      weekStart: now.toISOString().slice(0, 10),
      contributors,
      ttl,
      ingestedAt,
    });
    count++;
  }

  return count;
}

/**
 * Put a single item into DynamoDB.
 */
async function putItem(tableName: string, item: Record<string, unknown>): Promise<void> {
  const ddb = getDdbDoc();
  await ddb.send(
    new PutCommand({
      TableName: tableName,
      Item: item,
    }),
  );
}

/**
 * Convert a Unix epoch (seconds) to an ISO week string (YYYY-Www).
 */
function epochToISOWeek(epoch: number): string {
  const date = new Date(epoch * 1000);
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Reset clients — used in tests to allow mock injection. */
export function _resetClients(): void {
  _ddbDoc = undefined;
  _sm = undefined;
}

export { epochToISOWeek };
