import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  DeleteCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  SecretsManagerClient,
  CreateSecretCommand,
  UpdateSecretCommand,
  DeleteSecretCommand,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

// Set env vars before importing handler
vi.stubEnv('TABLE_NAME', 'TestTable');
vi.stubEnv('INGESTION_FUNCTION_NAME', 'TestIngestionFn');

const ddbMock = mockClient(DynamoDBDocumentClient);
const smMock = mockClient(SecretsManagerClient);
const lambdaMock = mockClient(LambdaClient);

let addRepo: typeof import('../repos').addRepo;
let listRepos: typeof import('../repos').listRepos;
let updateRepo: typeof import('../repos').updateRepo;
let deleteRepo: typeof import('../repos').deleteRepo;

beforeEach(async () => {
  ddbMock.reset();
  smMock.reset();
  lambdaMock.reset();
  vi.restoreAllMocks();

  const mod = await import('../repos');
  addRepo = mod.addRepo;
  listRepos = mod.listRepos;
  updateRepo = mod.updateRepo;
  deleteRepo = mod.deleteRepo;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function makeEvent(overrides: {
  method?: string;
  path?: string;
  body?: string;
  groups?: string[];
}): APIGatewayProxyEventV2 {
  const { method = 'POST', path = '/repos', body = '{}', groups = ['admin'] } = overrides;
  const claims: Record<string, string> = {};
  if (groups.length > 0) {
    claims['cognito:groups'] = JSON.stringify(groups);
  }
  return {
    requestContext: {
      authorizer: { jwt: { claims, scopes: [] } },
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'test' },
      accountId: '123',
      apiId: 'api',
      domainName: 'test',
      domainPrefix: 'test',
      requestId: 'req',
      routeKey: `${method} ${path}`,
      stage: '$default',
      time: '',
      timeEpoch: 0,
    },
    rawPath: path,
    rawQueryString: '',
    headers: {},
    body,
    isBase64Encoded: false,
    version: '2.0',
    routeKey: `${method} ${path}`,
  } as APIGatewayProxyEventV2;
}

/** Cast the union result to a structured response and parse body */
function resp(raw: unknown): { statusCode: number; body: Record<string, unknown> } {
  const r = raw as { statusCode: number; body?: string };
  return { statusCode: r.statusCode, body: JSON.parse(r.body ?? '{}') };
}

// ---------------------------------------------------------------------------
// POST /repos (addRepo)
// ---------------------------------------------------------------------------
describe('addRepo', () => {
  it('returns 400 for invalid JSON body', async () => {
    const event = makeEvent({ body: 'not json' });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.error).toBe('InvalidBody');
  });

  it('returns 400 when repoUrl is missing', async () => {
    const event = makeEvent({ body: JSON.stringify({ pat: 'ghp_test1234' }) });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.error).toBe('MissingFields');
  });

  it('returns 400 when pat is missing', async () => {
    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.error).toBe('MissingFields');
  });

  it('returns 400 for invalid GitHub URL', async () => {
    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://gitlab.com/owner/repo', pat: 'ghp_test1234' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.message).toContain('Invalid repository URL format');
  });

  it('returns 400 when GitHub API returns 401 (invalid token)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Unauthorized', { status: 401 }),
    );
    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo', pat: 'ghp_bad' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.message).toBe('Invalid GitHub token — authentication failed');
  });

  it('returns 400 when GitHub API returns 404 (repo not found)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Not Found', { status: 404 }),
    );
    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo', pat: 'ghp_bad' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.message).toBe('Repository not found or token lacks access');
  });

  it('returns 400 when GitHub API returns 403 (insufficient permissions)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Forbidden', { status: 403 }),
    );
    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo', pat: 'ghp_bad' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(400);
    expect(r.body.message).toBe("Insufficient permissions — token requires 'repo' scope");
  });

  it('returns 500 when Secrets Manager fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{}', { status: 200 }),
    );
    smMock.on(CreateSecretCommand).rejects(new Error('SM failure'));
    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo', pat: 'ghp_test1234' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(500);
    expect(r.body.message).toBe('Failed to store credentials — please retry');
  });

  it('creates repo config successfully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{}', { status: 200 }),
    );
    smMock.on(CreateSecretCommand).resolves({ ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:test' });
    ddbMock.on(PutCommand).resolves({});
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/myowner/myrepo', pat: 'ghp_abcd1234' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(201);
    expect(r.body.repoId).toBe('myowner/myrepo');
    expect(r.body.owner).toBe('myowner');
    expect(r.body.repo).toBe('myrepo');
    expect(r.body.maskedPat).toBe('********1234');
    expect(r.body.createdAt).toBeDefined();
    expect(r.body.updatedAt).toBeDefined();
  });

  it('triggers initial ingestion asynchronously', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{}', { status: 200 }),
    );
    smMock.on(CreateSecretCommand).resolves({ ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:test' });
    ddbMock.on(PutCommand).resolves({});
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo', pat: 'ghp_test1234' }),
    });
    await addRepo(event);

    const calls = lambdaMock.commandCalls(InvokeCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input.InvocationType).toBe('Event');
    expect(calls[0].args[0].input.FunctionName).toBe('TestIngestionFn');
  });

  it('handles ResourceExistsException by updating secret', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{}', { status: 200 }),
    );
    const existsError = new Error('Secret already exists');
    (existsError as unknown as { name: string }).name = 'ResourceExistsException';
    smMock.on(CreateSecretCommand).rejects(existsError);
    smMock.on(UpdateSecretCommand).resolves({ ARN: 'arn:aws:secretsmanager:us-east-1:123:secret:test' });
    ddbMock.on(PutCommand).resolves({});
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({
      body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo', pat: 'ghp_test1234' }),
    });
    const r = resp(await addRepo(event));
    expect(r.statusCode).toBe(201);
  });
});

// ---------------------------------------------------------------------------
// GET /repos (listRepos)
// ---------------------------------------------------------------------------
describe('listRepos', () => {
  it('returns empty list when no repos configured', async () => {
    ddbMock.on(ScanCommand).resolves({ Items: [] });
    const r = resp(await listRepos());
    expect(r.statusCode).toBe(200);
    expect(r.body.repos).toEqual([]);
  });

  it('returns repos with masked PATs', async () => {
    ddbMock.on(ScanCommand).resolves({
      Items: [
        {
          PK: 'REPO#owner/repo',
          SK: 'CONFIG',
          repoUrl: 'https://github.com/owner/repo',
          owner: 'owner',
          repo: 'repo',
          secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    });
    smMock.on(GetSecretValueCommand).resolves({
      SecretString: JSON.stringify({ pat: 'ghp_abcdefgh1234' }),
    });

    const r = resp(await listRepos());
    expect(r.statusCode).toBe(200);
    const repos = r.body.repos as Array<Record<string, unknown>>;
    expect(repos).toHaveLength(1);
    expect(repos[0].repoId).toBe('owner/repo');
    expect(repos[0].maskedPat).toBe('************1234');
    expect(repos[0].owner).toBe('owner');
  });

  it('handles Secrets Manager errors gracefully', async () => {
    ddbMock.on(ScanCommand).resolves({
      Items: [
        {
          PK: 'REPO#owner/repo',
          SK: 'CONFIG',
          repoUrl: 'https://github.com/owner/repo',
          owner: 'owner',
          repo: 'repo',
          secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    });
    smMock.on(GetSecretValueCommand).rejects(new Error('Access denied'));

    const r = resp(await listRepos());
    expect(r.statusCode).toBe(200);
    const repos = r.body.repos as Array<Record<string, unknown>>;
    expect(repos).toHaveLength(1);
    expect(repos[0].maskedPat).toBe('');
  });
});

// ---------------------------------------------------------------------------
// PUT /repos/{repoId} (updateRepo)
// ---------------------------------------------------------------------------
describe('updateRepo', () => {
  it('returns 404 when repo does not exist', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    const event = makeEvent({
      method: 'PUT',
      path: '/repos/owner/repo',
      body: JSON.stringify({ pat: 'ghp_new1234' }),
    });
    const r = resp(await updateRepo(event, 'owner', 'repo'));
    expect(r.statusCode).toBe(404);
    expect(r.body.error).toBe('NotFound');
  });

  it('returns 400 for invalid JSON body', async () => {
    const event = makeEvent({
      method: 'PUT',
      path: '/repos/owner/repo',
      body: 'not json',
    });
    const r = resp(await updateRepo(event, 'owner', 'repo'));
    expect(r.statusCode).toBe(400);
    expect(r.body.error).toBe('InvalidBody');
  });

  it('updates PAT successfully', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'REPO#owner/repo', SK: 'CONFIG',
        repoUrl: 'https://github.com/owner/repo',
        owner: 'owner', repo: 'repo',
        secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 200 }));
    smMock.on(UpdateSecretCommand).resolves({});
    ddbMock.on(PutCommand).resolves({});
    smMock.on(GetSecretValueCommand).resolves({
      SecretString: JSON.stringify({ pat: 'ghp_newtoken1' }),
    });

    const event = makeEvent({
      method: 'PUT',
      path: '/repos/owner/repo',
      body: JSON.stringify({ pat: 'ghp_newtoken1' }),
    });
    const r = resp(await updateRepo(event, 'owner', 'repo'));
    expect(r.statusCode).toBe(200);
    expect(r.body.repoId).toBe('owner/repo');
    expect(r.body.maskedPat).toBe('*********ken1');
  });

  it('returns 400 when new URL is invalid', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'REPO#owner/repo', SK: 'CONFIG',
        repoUrl: 'https://github.com/owner/repo',
        owner: 'owner', repo: 'repo',
        secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      },
    });
    const event = makeEvent({
      method: 'PUT',
      path: '/repos/owner/repo',
      body: JSON.stringify({ repoUrl: 'https://invalid.com/bad' }),
    });
    const r = resp(await updateRepo(event, 'owner', 'repo'));
    expect(r.statusCode).toBe(400);
    expect(r.body.message).toContain('Invalid repository URL format');
  });

  it('returns 500 when Secrets Manager update fails', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'REPO#owner/repo', SK: 'CONFIG',
        repoUrl: 'https://github.com/owner/repo',
        owner: 'owner', repo: 'repo',
        secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 200 }));
    smMock.on(UpdateSecretCommand).rejects(new Error('SM failure'));

    const event = makeEvent({
      method: 'PUT',
      path: '/repos/owner/repo',
      body: JSON.stringify({ pat: 'ghp_newtoken1' }),
    });
    const r = resp(await updateRepo(event, 'owner', 'repo'));
    expect(r.statusCode).toBe(500);
    expect(r.body.message).toBe('Failed to store credentials — please retry');
  });
});

// ---------------------------------------------------------------------------
// DELETE /repos/{repoId} (deleteRepo)
// ---------------------------------------------------------------------------
describe('deleteRepo', () => {
  it('returns 404 when repo does not exist', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    const r = resp(await deleteRepo('owner', 'repo'));
    expect(r.statusCode).toBe(404);
    expect(r.body.error).toBe('NotFound');
  });

  it('deletes repo config and secret successfully', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'REPO#owner/repo', SK: 'CONFIG',
        repoUrl: 'https://github.com/owner/repo',
        owner: 'owner', repo: 'repo',
        secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      },
    });
    smMock.on(DeleteSecretCommand).resolves({});
    ddbMock.on(DeleteCommand).resolves({});

    const r = resp(await deleteRepo('owner', 'repo'));
    expect(r.statusCode).toBe(200);
    expect(r.body.message).toBe('Repository owner/repo deleted');

    const smCalls = smMock.commandCalls(DeleteSecretCommand);
    expect(smCalls).toHaveLength(1);
    expect(smCalls[0].args[0].input.ForceDeleteWithoutRecovery).toBe(true);
  });

  it('continues DynamoDB deletion even if Secrets Manager fails', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        PK: 'REPO#owner/repo', SK: 'CONFIG',
        repoUrl: 'https://github.com/owner/repo',
        owner: 'owner', repo: 'repo',
        secretArn: 'arn:aws:secretsmanager:us-east-1:123:secret:test',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-01T00:00:00.000Z',
      },
    });
    smMock.on(DeleteSecretCommand).rejects(new Error('SM failure'));
    ddbMock.on(DeleteCommand).resolves({});

    const r = resp(await deleteRepo('owner', 'repo'));
    expect(r.statusCode).toBe(200);

    const ddbCalls = ddbMock.commandCalls(DeleteCommand);
    expect(ddbCalls).toHaveLength(1);
  });
});
