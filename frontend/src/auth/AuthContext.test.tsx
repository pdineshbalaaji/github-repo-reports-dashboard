import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';

// Stub env vars
vi.stubEnv('VITE_COGNITO_USER_POOL_ID', 'us-east-1_TestPool');
vi.stubEnv('VITE_COGNITO_CLIENT_ID', 'test-client-id');
vi.stubEnv('VITE_COGNITO_DOMAIN', 'test.auth.us-east-1.amazoncognito.com');

function buildJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = btoa(JSON.stringify(payload));
  return `${header}.${body}.fake-signature`;
}

function TestConsumer() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="authenticated">{String(auth.isAuthenticated)}</span>
      <span data-testid="admin">{String(auth.isAdmin)}</span>
      <span data-testid="loading">{String(auth.isLoading)}</span>
      <span data-testid="email">{auth.user?.email ?? 'none'}</span>
      <span data-testid="groups">{auth.user?.groups.join(',') ?? 'none'}</span>
    </div>
  );
}

describe('AuthContext', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.spyOn(window, 'fetch');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts unauthenticated when no tokens or code present', async () => {
    await act(async () => {
      render(
        <MemoryRouter>
          <AuthProvider>
            <TestConsumer />
          </AuthProvider>
        </MemoryRouter>
      );
    });

    expect(screen.getByTestId('authenticated').textContent).toBe('false');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('restores session from sessionStorage when tokens are valid', async () => {
    const idToken = buildJwt({
      sub: 'user-123',
      email: 'test@example.com',
      'cognito:groups': ['admin'],
    });

    const tokens = {
      idToken,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: Date.now() + 3600_000,
    };
    sessionStorage.setItem('github_reports_tokens', JSON.stringify(tokens));

    await act(async () => {
      render(
        <MemoryRouter>
          <AuthProvider>
            <TestConsumer />
          </AuthProvider>
        </MemoryRouter>
      );
    });

    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('admin').textContent).toBe('true');
    expect(screen.getByTestId('email').textContent).toBe('test@example.com');
    expect(screen.getByTestId('groups').textContent).toBe('admin');
  });

  it('clears expired tokens from sessionStorage', async () => {
    const idToken = buildJwt({
      sub: 'user-123',
      email: 'test@example.com',
      'cognito:groups': ['viewer'],
    });

    const tokens = {
      idToken,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: Date.now() - 1000, // expired
    };
    sessionStorage.setItem('github_reports_tokens', JSON.stringify(tokens));

    await act(async () => {
      render(
        <MemoryRouter>
          <AuthProvider>
            <TestConsumer />
          </AuthProvider>
        </MemoryRouter>
      );
    });

    expect(screen.getByTestId('authenticated').textContent).toBe('false');
    expect(sessionStorage.getItem('github_reports_tokens')).toBeNull();
  });

  it('identifies viewer users as non-admin', async () => {
    const idToken = buildJwt({
      sub: 'user-456',
      email: 'viewer@example.com',
      'cognito:groups': ['viewer'],
    });

    const tokens = {
      idToken,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: Date.now() + 3600_000,
    };
    sessionStorage.setItem('github_reports_tokens', JSON.stringify(tokens));

    await act(async () => {
      render(
        <MemoryRouter>
          <AuthProvider>
            <TestConsumer />
          </AuthProvider>
        </MemoryRouter>
      );
    });

    expect(screen.getByTestId('authenticated').textContent).toBe('true');
    expect(screen.getByTestId('admin').textContent).toBe('false');
    expect(screen.getByTestId('groups').textContent).toBe('viewer');
  });

  it('throws when useAuth is used outside AuthProvider', () => {
    function BadConsumer() {
      useAuth();
      return null;
    }

    expect(() => {
      render(
        <MemoryRouter>
          <BadConsumer />
        </MemoryRouter>
      );
    }).toThrow('useAuth must be used within an AuthProvider');
  });
});
