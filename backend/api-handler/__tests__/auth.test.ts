import { describe, it, expect } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { extractGroups, isWriteOperation, authorize } from '../auth';

function makeEvent(overrides: {
  method?: string;
  path?: string;
  groups?: string | string[] | null;
}): APIGatewayProxyEventV2 {
  const { method = 'GET', path = '/', groups = null } = overrides;

  const claims: Record<string, string> = {};
  if (groups !== null) {
    if (Array.isArray(groups)) {
      claims['cognito:groups'] = JSON.stringify(groups);
    } else {
      claims['cognito:groups'] = groups;
    }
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

// ---------------------------------------------------------------------------
// extractGroups
// ---------------------------------------------------------------------------
describe('extractGroups', () => {
  it('returns empty array when no authorizer context', () => {
    const event = { requestContext: {} } as unknown as APIGatewayProxyEventV2;
    expect(extractGroups(event)).toEqual([]);
  });

  it('returns empty array when cognito:groups claim is missing', () => {
    const event = makeEvent({ groups: null });
    expect(extractGroups(event)).toEqual([]);
  });

  it('parses JSON array groups claim', () => {
    const event = makeEvent({ groups: ['admin', 'viewer'] });
    expect(extractGroups(event)).toEqual(['admin', 'viewer']);
  });

  it('parses comma-separated groups claim', () => {
    const event = makeEvent({ groups: 'admin,viewer' });
    expect(extractGroups(event)).toEqual(['admin', 'viewer']);
  });

  it('parses single group string', () => {
    const event = makeEvent({ groups: 'admin' });
    expect(extractGroups(event)).toEqual(['admin']);
  });

  it('handles whitespace in comma-separated groups', () => {
    const event = makeEvent({ groups: ' admin , viewer ' });
    expect(extractGroups(event)).toEqual(['admin', 'viewer']);
  });
});

// ---------------------------------------------------------------------------
// isWriteOperation
// ---------------------------------------------------------------------------
describe('isWriteOperation', () => {
  it('POST /repos is a write operation', () => {
    expect(isWriteOperation('POST', '/repos')).toBe(true);
  });

  it('PUT /repos/{repoId} is a write operation', () => {
    expect(isWriteOperation('PUT', '/repos/owner/repo')).toBe(true);
  });

  it('DELETE /repos/{repoId} is a write operation', () => {
    expect(isWriteOperation('DELETE', '/repos/owner/repo')).toBe(true);
  });

  it('POST /repos/{repoId}/refresh is NOT a write operation', () => {
    expect(isWriteOperation('POST', '/repos/owner/repo/refresh')).toBe(false);
  });

  it('POST /repos/refresh-all is NOT a write operation', () => {
    expect(isWriteOperation('POST', '/repos/refresh-all')).toBe(false);
  });

  it('GET /repos is NOT a write operation', () => {
    expect(isWriteOperation('GET', '/repos')).toBe(false);
  });

  it('GET /traffic/views is NOT a write operation', () => {
    expect(isWriteOperation('GET', '/traffic/views')).toBe(false);
  });

  it('GET /stats/commits is NOT a write operation', () => {
    expect(isWriteOperation('GET', '/stats/commits')).toBe(false);
  });

  it('GET /summary is NOT a write operation', () => {
    expect(isWriteOperation('GET', '/summary')).toBe(false);
  });

  it('is case-insensitive for HTTP method', () => {
    expect(isWriteOperation('post', '/repos')).toBe(true);
    expect(isWriteOperation('Post', '/repos')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// authorize
// ---------------------------------------------------------------------------
describe('authorize', () => {
  // --- Admin access ---
  it('allows admin to POST /repos', () => {
    const event = makeEvent({ method: 'POST', path: '/repos', groups: ['admin'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows admin to PUT /repos/{repoId}', () => {
    const event = makeEvent({ method: 'PUT', path: '/repos/owner/repo', groups: ['admin'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows admin to DELETE /repos/{repoId}', () => {
    const event = makeEvent({ method: 'DELETE', path: '/repos/owner/repo', groups: ['admin'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows admin to GET /repos', () => {
    const event = makeEvent({ method: 'GET', path: '/repos', groups: ['admin'] });
    expect(authorize(event)).toBeNull();
  });

  // --- Viewer access ---
  it('allows viewer to GET /repos', () => {
    const event = makeEvent({ method: 'GET', path: '/repos', groups: ['viewer'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows viewer to GET /traffic/views', () => {
    const event = makeEvent({ method: 'GET', path: '/traffic/views', groups: ['viewer'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows viewer to GET /summary', () => {
    const event = makeEvent({ method: 'GET', path: '/summary', groups: ['viewer'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows viewer to POST /repos/refresh-all', () => {
    const event = makeEvent({ method: 'POST', path: '/repos/refresh-all', groups: ['viewer'] });
    expect(authorize(event)).toBeNull();
  });

  it('allows viewer to POST /repos/{repoId}/refresh', () => {
    const event = makeEvent({ method: 'POST', path: '/repos/owner/repo/refresh', groups: ['viewer'] });
    expect(authorize(event)).toBeNull();
  });

  it('returns 403 when viewer tries POST /repos', () => {
    const event = makeEvent({ method: 'POST', path: '/repos', groups: ['viewer'] });
    const result = authorize(event);
    expect(result).not.toBeNull();
    expect(typeof result).toBe('object');
    const resp = result as { statusCode: number; body: string };
    expect(resp.statusCode).toBe(403);
    expect(JSON.parse(resp.body).message).toBe('Forbidden — admin access required');
  });

  it('returns 403 when viewer tries PUT /repos/{repoId}', () => {
    const event = makeEvent({ method: 'PUT', path: '/repos/owner/repo', groups: ['viewer'] });
    const result = authorize(event);
    expect(result).not.toBeNull();
    const resp = result as { statusCode: number };
    expect(resp.statusCode).toBe(403);
  });

  it('returns 403 when viewer tries DELETE /repos/{repoId}', () => {
    const event = makeEvent({ method: 'DELETE', path: '/repos/owner/repo', groups: ['viewer'] });
    const result = authorize(event);
    expect(result).not.toBeNull();
    const resp = result as { statusCode: number };
    expect(resp.statusCode).toBe(403);
  });

  // --- No groups ---
  it('returns 403 for write operations when groups claim is missing', () => {
    const event = makeEvent({ method: 'POST', path: '/repos', groups: null });
    const result = authorize(event);
    expect(result).not.toBeNull();
    const resp = result as { statusCode: number };
    expect(resp.statusCode).toBe(403);
  });

  it('allows read operations when groups claim is missing', () => {
    const event = makeEvent({ method: 'GET', path: '/repos', groups: null });
    expect(authorize(event)).toBeNull();
  });

  // --- User in both groups ---
  it('allows user in both admin and viewer to POST /repos', () => {
    const event = makeEvent({ method: 'POST', path: '/repos', groups: ['admin', 'viewer'] });
    expect(authorize(event)).toBeNull();
  });
});
