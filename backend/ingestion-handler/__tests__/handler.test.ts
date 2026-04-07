import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, ScanCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import type { IngestionEvent } from '../index.js';

// Mock GitHubClient before importing handler
const mockFetchAll = vi.fn();
vi.mock('../github-client.js', () => ({
  GitHubClient: vi.fn().mockImplementation(() => ({
    fetchAll: mockFetchAll,
  })),
}));

// Set TABLE_NAME env before importing handler
process.env.TABLE_NAME = 'TestTable';

const ddbMock = mockClient(DynamoDBDocumentClient);
const smMock = mockClient(SecretsManagerClient);

// Import handler after mocks are set up
const { handler, _resetClients } = await import('../index.js');

function makeConfig(owner: string, repo: string, secretArn = 'arn:aws:secretsmanager:us-east-1:123:secret:test') {
  return {
    PK: `REPO#${owner}/${repo}`,
    SK: 'CONFIG',
    repoUrl: `https://github.com/${owner}/${repo}`,
    owner,
    repo,
    secretArn,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
  };
}

function makeFetchAllResult() {
  return {
    views: { views: [{ timestamp: '2024-06-01T00:00:00Z', count: 10, uniques: 5 }], count: 10, uniques: 5 },
    clones: { clones: [{ timestamp: '2024-06-01T00:00:00Z', count: 3, uniques: 1 }], count: 3, uniques: 1 },
    referrers: [{ referrer: 'google.com', count: 20, uniques: 10 }],
    paths: [{ path: '/readme', title: 'README', count: 50, uniques: 25 }],
    commitActivity: [{ days: [0, 1, 2, 3, 4, 5, 6], total: 21, week: 1717200000 }],
    codeFrequency: [[1717200000, 100, -50]],
    contributors: [{ author: { login: 'user1' }, total: 42, weeks: [] }],
  };
}

describe('Ingestion Handler', () => {
  beforeEach(() => {
    ddbMock.reset();
    smMock.reset();
    mockFetchAll.mockReset();
    _resetClients();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    // Only clear mock call data, don't restore prototypes (would undo aws-sdk-client-mock patches)
    vi.clearAllMocks();
  });

  describe('loading configs from DynamoDB', () => {
    it('scans DynamoDB for all configs when no repoIds provided', async () => {
      const config = makeConfig('owner1', 'repo1');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      await handler({ type: 'scheduled' });

      const scanCalls = ddbMock.commandCalls(ScanCommand);
      expect(scanCalls.length).toBeGreaterThanOrEqual(1);
      expect(scanCalls[0].args[0].input).toMatchObject({
        TableName: 'TestTable',
        FilterExpression: 'SK = :sk',
        ExpressionAttributeValues: { ':sk': 'CONFIG' },
      });
    });

    it('filters configs by repoIds when provided', async () => {
      const config1 = makeConfig('owner1', 'repo1');
      const config2 = makeConfig('owner2', 'repo2');
      ddbMock.on(ScanCommand).resolves({ Items: [config1, config2] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      await handler({ type: 'on-demand', repoIds: ['owner1/repo1'] });

      // Only owner1/repo1 should have records written
      const putCalls = ddbMock.commandCalls(PutCommand);
      for (const call of putCalls) {
        expect((call.args[0].input.Item as Record<string, unknown>).PK).toBe('REPO#owner1/repo1');
      }
    });
  });

  describe('retrieving PATs from Secrets Manager', () => {
    it('retrieves PAT from Secrets Manager for each repo', async () => {
      const config = makeConfig('owner1', 'repo1', 'arn:aws:secretsmanager:us-east-1:123:secret:my-secret');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_abcd1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      await handler({ type: 'scheduled' });

      const smCalls = smMock.commandCalls(GetSecretValueCommand);
      expect(smCalls.length).toBe(1);
      expect(smCalls[0].args[0].input).toMatchObject({
        SecretId: 'arn:aws:secretsmanager:us-east-1:123:secret:my-secret',
      });
    });
  });

  describe('writing records to DynamoDB', () => {
    it('writes records with correct keys and TTL', async () => {
      const config = makeConfig('owner1', 'repo1');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      await handler({ type: 'scheduled' });

      const putCalls = ddbMock.commandCalls(PutCommand);
      // 1 view + 1 clone + 1 referrer + 1 path + 1 commit + 1 code_freq + 1 contributor = 7
      expect(putCalls.length).toBe(7);

      // Check views record
      const viewsItem = putCalls.find(
        (c) => ((c.args[0].input.Item as Record<string, unknown>).SK as string).startsWith('VIEWS#'),
      );
      expect(viewsItem).toBeDefined();
      const viewsRecord = viewsItem!.args[0].input.Item as Record<string, unknown>;
      expect(viewsRecord.PK).toBe('REPO#owner1/repo1');
      expect(viewsRecord.SK).toBe('VIEWS#2024-06-01');
      expect(viewsRecord.count).toBe(10);
      expect(viewsRecord.uniques).toBe(5);
      expect(viewsRecord.ttl).toBeTypeOf('number');
      expect(viewsRecord.ingestedAt).toBeTypeOf('string');

      // Check clones record
      const clonesItem = putCalls.find(
        (c) => ((c.args[0].input.Item as Record<string, unknown>).SK as string).startsWith('CLONES#'),
      );
      expect(clonesItem).toBeDefined();
      expect((clonesItem!.args[0].input.Item as Record<string, unknown>).SK).toBe('CLONES#2024-06-01');

      // Check all 7 record types present
      const skPrefixes = ['VIEWS#', 'CLONES#', 'REFERRERS#', 'PATHS#', 'COMMITS#', 'CODE_FREQ#', 'CONTRIBUTORS#'];
      for (const prefix of skPrefixes) {
        const found = putCalls.find(
          (c) => ((c.args[0].input.Item as Record<string, unknown>).SK as string).startsWith(prefix),
        );
        expect(found, `Expected record with SK prefix ${prefix}`).toBeDefined();
      }
    });

    it('sets TTL as ingestion date + 730 days', async () => {
      const config = makeConfig('owner1', 'repo1');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      await handler({ type: 'scheduled' });

      const putCalls = ddbMock.commandCalls(PutCommand);
      for (const call of putCalls) {
        const item = call.args[0].input.Item as Record<string, unknown>;
        const ttl = item.ttl as number;
        const nowEpoch = Math.floor(Date.now() / 1000);
        // TTL should be roughly now + 730 days (63072000 seconds), within 10s tolerance
        expect(ttl).toBeGreaterThanOrEqual(nowEpoch + 63072000 - 10);
        expect(ttl).toBeLessThanOrEqual(nowEpoch + 63072000 + 10);
      }
    });
  });

  describe('summary logging', () => {
    it('logs summary with repos processed, records stored, and errors', async () => {
      const config = makeConfig('owner1', 'repo1');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      const logSpy = vi.spyOn(console, 'log');
      await handler({ type: 'scheduled' });

      const summaryCall = logSpy.mock.calls.find(
        (args) => typeof args[0] === 'string' && args[0].includes('Summary'),
      );
      expect(summaryCall).toBeDefined();
      const summaryMsg = summaryCall![0] as string;
      expect(summaryMsg).toContain('repos_processed=1');
      expect(summaryMsg).toContain('records_stored=7');
      expect(summaryMsg).toContain('errors=0');
    });
  });

  describe('error handling', () => {
    it('continues processing other repos when one fails', async () => {
      const config1 = makeConfig('owner1', 'repo1', 'arn:secret:bad');
      const config2 = makeConfig('owner2', 'repo2', 'arn:secret:good');

      ddbMock.on(ScanCommand).resolves({ Items: [config1, config2] });

      smMock
        .on(GetSecretValueCommand, { SecretId: 'arn:secret:bad' })
        .rejects(new Error('Secret not found'));
      smMock
        .on(GetSecretValueCommand, { SecretId: 'arn:secret:good' })
        .resolves({ SecretString: '{"pat":"ghp_good1234"}' });

      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      const logSpy = vi.spyOn(console, 'log');
      await handler({ type: 'scheduled' });

      // Second repo should still be processed
      const putCalls = ddbMock.commandCalls(PutCommand);
      expect(putCalls.length).toBe(7);

      // Summary should show 1 processed, 1 error
      const summaryCall = logSpy.mock.calls.find(
        (args) => typeof args[0] === 'string' && args[0].includes('Summary'),
      );
      expect(summaryCall).toBeDefined();
      const summaryMsg = summaryCall![0] as string;
      expect(summaryMsg).toContain('repos_processed=1');
      expect(summaryMsg).toContain('errors=1');
    });

    it('logs error details when a repo fails', async () => {
      const config = makeConfig('owner1', 'repo1');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).rejects(new Error('Access denied'));
      ddbMock.on(PutCommand).resolves({});

      const errorSpy = vi.spyOn(console, 'error');
      await handler({ type: 'scheduled' });

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('owner1/repo1'),
        expect.any(Error),
      );
    });
  });

  describe('event types', () => {
    it('handles scheduled event type', async () => {
      ddbMock.on(ScanCommand).resolves({ Items: [] });

      await handler({ type: 'scheduled' });

      const scanCalls = ddbMock.commandCalls(ScanCommand);
      expect(scanCalls.length).toBe(1);
    });

    it('handles on-demand event type with specific repoIds', async () => {
      const config1 = makeConfig('owner1', 'repo1');
      const config2 = makeConfig('owner2', 'repo2');
      ddbMock.on(ScanCommand).resolves({ Items: [config1, config2] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue(makeFetchAllResult());
      ddbMock.on(PutCommand).resolves({});

      await handler({ type: 'on-demand', repoIds: ['owner2/repo2'] });

      const putCalls = ddbMock.commandCalls(PutCommand);
      for (const call of putCalls) {
        expect((call.args[0].input.Item as Record<string, unknown>).PK).toBe('REPO#owner2/repo2');
      }
    });
  });

  describe('null data handling', () => {
    it('writes no records when all GitHub API responses are null', async () => {
      const config = makeConfig('owner1', 'repo1');
      ddbMock.on(ScanCommand).resolves({ Items: [config] });
      smMock.on(GetSecretValueCommand).resolves({ SecretString: '{"pat":"ghp_test1234"}' });
      mockFetchAll.mockResolvedValue({
        views: null,
        clones: null,
        referrers: null,
        paths: null,
        commitActivity: null,
        codeFrequency: null,
        contributors: null,
      });
      ddbMock.on(PutCommand).resolves({});

      const logSpy = vi.spyOn(console, 'log');
      await handler({ type: 'scheduled' });

      const putCalls = ddbMock.commandCalls(PutCommand);
      expect(putCalls.length).toBe(0);

      // Repo should still count as processed (no error thrown)
      const summaryCall = logSpy.mock.calls.find(
        (args) => typeof args[0] === 'string' && args[0].includes('Summary'),
      );
      expect(summaryCall).toBeDefined();
      expect(summaryCall![0]).toContain('repos_processed=1');
      expect(summaryCall![0]).toContain('records_stored=0');
      expect(summaryCall![0]).toContain('errors=0');
    });
  });
});
