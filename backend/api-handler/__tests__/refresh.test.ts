import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

// Set env vars before importing handler
vi.stubEnv('TABLE_NAME', 'TestTable');
vi.stubEnv('INGESTION_FUNCTION_NAME', 'TestIngestionFn');

const lambdaMock = mockClient(LambdaClient);

let refreshRepo: typeof import('../refresh').refreshRepo;
let refreshAll: typeof import('../refresh').refreshAll;
let handler: typeof import('../index').handler;

beforeEach(async () => {
  lambdaMock.reset();
  vi.restoreAllMocks();

  const refreshMod = await import('../refresh');
  refreshRepo = refreshMod.refreshRepo;
  refreshAll = refreshMod.refreshAll;

  const indexMod = await import('../index');
  handler = indexMod.handler;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function makeEvent(overrides: {
  method?: string;
  path?: string;
  groups?: string[];
}): APIGatewayProxyEventV2 {
  const { method = 'POST', path = '/repos/refresh-all', groups = ['viewer'] } = overrides;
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
    isBase64Encoded: false,
    version: '2.0',
    routeKey: `${method} ${path}`,
  } as APIGatewayProxyEventV2;
}

function resp(raw: unknown): { statusCode: number; body: Record<string, unknown> } {
  const r = raw as { statusCode: number; body?: string };
  return { statusCode: r.statusCode, body: JSON.parse(r.body ?? '{}') };
}

// ---------------------------------------------------------------------------
// refreshRepo (POST /repos/{owner}/{repo}/refresh)
// ---------------------------------------------------------------------------
describe('refreshRepo', () => {
  it('returns 202 and invokes Ingestion Lambda with specific repoId', async () => {
    lambdaMock.on(InvokeCommand).resolves({});

    const r = resp(await refreshRepo('myowner', 'myrepo'));
    expect(r.statusCode).toBe(202);
    expect(r.body.message).toBe('Refresh initiated');

    const calls = lambdaMock.commandCalls(InvokeCommand);
    expect(calls).toHaveLength(1);

    const input = calls[0].args[0].input;
    expect(input.FunctionName).toBe('TestIngestionFn');
    expect(input.InvocationType).toBe('Event');

    const payload = JSON.parse(Buffer.from(input.Payload as Uint8Array).toString());
    expect(payload).toEqual({
      type: 'on-demand',
      repoIds: ['myowner/myrepo'],
    });
  });

  it('propagates Lambda invocation errors', async () => {
    lambdaMock.on(InvokeCommand).rejects(new Error('Lambda error'));
    await expect(refreshRepo('owner', 'repo')).rejects.toThrow('Lambda error');
  });
});

// ---------------------------------------------------------------------------
// refreshAll (POST /repos/refresh-all)
// ---------------------------------------------------------------------------
describe('refreshAll', () => {
  it('returns 202 and invokes Ingestion Lambda without repoIds', async () => {
    lambdaMock.on(InvokeCommand).resolves({});

    const r = resp(await refreshAll());
    expect(r.statusCode).toBe(202);
    expect(r.body.message).toBe('Refresh initiated');

    const calls = lambdaMock.commandCalls(InvokeCommand);
    expect(calls).toHaveLength(1);

    const input = calls[0].args[0].input;
    expect(input.FunctionName).toBe('TestIngestionFn');
    expect(input.InvocationType).toBe('Event');

    const payload = JSON.parse(Buffer.from(input.Payload as Uint8Array).toString());
    expect(payload).toEqual({ type: 'on-demand' });
  });

  it('propagates Lambda invocation errors', async () => {
    lambdaMock.on(InvokeCommand).rejects(new Error('Lambda error'));
    await expect(refreshAll()).rejects.toThrow('Lambda error');
  });
});

// ---------------------------------------------------------------------------
// Router integration (handler)
// ---------------------------------------------------------------------------
describe('handler routing for refresh endpoints', () => {
  it('routes POST /repos/refresh-all to refreshAll', async () => {
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({ method: 'POST', path: '/repos/refresh-all' });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(202);
    expect(r.body.message).toBe('Refresh initiated');
  });

  it('routes POST /repos/{owner}/{repo}/refresh to refreshRepo', async () => {
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({ method: 'POST', path: '/repos/myowner/myrepo/refresh' });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(202);
    expect(r.body.message).toBe('Refresh initiated');

    const calls = lambdaMock.commandCalls(InvokeCommand);
    const payload = JSON.parse(Buffer.from(calls[0].args[0].input.Payload as Uint8Array).toString());
    expect(payload.repoIds).toEqual(['myowner/myrepo']);
  });

  it('allows viewer group to access refresh endpoints', async () => {
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({ method: 'POST', path: '/repos/refresh-all', groups: ['viewer'] });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(202);
  });

  it('allows admin group to access refresh endpoints', async () => {
    lambdaMock.on(InvokeCommand).resolves({});

    const event = makeEvent({ method: 'POST', path: '/repos/refresh-all', groups: ['admin'] });
    const r = resp(await handler(event));
    expect(r.statusCode).toBe(202);
  });
});
