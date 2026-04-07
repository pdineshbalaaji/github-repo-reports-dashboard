import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock import.meta.env before importing the module
vi.stubEnv('VITE_COGNITO_USER_POOL_ID', 'us-east-1_TestPool');
vi.stubEnv('VITE_COGNITO_CLIENT_ID', 'test-client-id');
vi.stubEnv('VITE_COGNITO_DOMAIN', 'test.auth.us-east-1.amazoncognito.com');

describe('cognitoConfig', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('getLoginUrl returns correct Cognito hosted UI URL', async () => {
    const { getLoginUrl } = await import('./cognitoConfig');
    const url = getLoginUrl();
    expect(url).toContain('https://test.auth.us-east-1.amazoncognito.com/login');
    expect(url).toContain('response_type=code');
    expect(url).toContain('client_id=test-client-id');
    expect(url).toContain('scope=openid+profile+email');
  });

  it('getLogoutUrl returns correct Cognito logout URL', async () => {
    const { getLogoutUrl } = await import('./cognitoConfig');
    const url = getLogoutUrl();
    expect(url).toContain('https://test.auth.us-east-1.amazoncognito.com/logout');
    expect(url).toContain('client_id=test-client-id');
  });

  it('getTokenEndpoint returns correct token URL', async () => {
    const { getTokenEndpoint } = await import('./cognitoConfig');
    const endpoint = getTokenEndpoint();
    expect(endpoint).toBe('https://test.auth.us-east-1.amazoncognito.com/oauth2/token');
  });
});
