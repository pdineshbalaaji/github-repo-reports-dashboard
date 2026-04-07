import React, { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { cognitoConfig, getTokenEndpoint, getLoginUrl, getLogoutUrl } from './cognitoConfig';

interface AuthUser {
  email: string;
  sub: string;
  groups: string[];
}

interface AuthTokens {
  idToken: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface AuthState {
  user: AuthUser | null;
  tokens: AuthTokens | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  login: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

function parseJwt(token: string): Record<string, unknown> {
  const base64Url = token.split('.')[1];
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(base64)
      .split('')
      .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
      .join('')
  );
  return JSON.parse(json);
}

function extractUser(idToken: string): AuthUser {
  const claims = parseJwt(idToken);
  return {
    email: (claims.email as string) ?? '',
    sub: (claims.sub as string) ?? '',
    groups: (claims['cognito:groups'] as string[]) ?? [],
  };
}

const TOKENS_KEY = 'github_reports_tokens';

function storeTokens(tokens: AuthTokens): void {
  sessionStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

function loadTokens(): AuthTokens | null {
  const raw = sessionStorage.getItem(TOKENS_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthTokens;
  } catch {
    return null;
  }
}

function clearTokens(): void {
  sessionStorage.removeItem(TOKENS_KEY);
}

async function exchangeCodeForTokens(code: string): Promise<AuthTokens> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cognitoConfig.clientId,
    redirect_uri: cognitoConfig.redirectUri,
    code,
  });

  const response = await fetch(getTokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`Token exchange failed: ${response.status}`);
  }

  const data = await response.json();
  return {
    idToken: data.id_token,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

function isTokenExpired(tokens: AuthTokens): boolean {
  return Date.now() >= tokens.expiresAt;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tokens, setTokens] = useState<AuthTokens | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const login = useCallback(() => {
    window.location.href = getLoginUrl();
  }, []);

  const logout = useCallback(() => {
    clearTokens();
    setUser(null);
    setTokens(null);
    window.location.href = getLogoutUrl();
  }, []);

  const setAuth = useCallback((newTokens: AuthTokens) => {
    storeTokens(newTokens);
    setTokens(newTokens);
    setUser(extractUser(newTokens.idToken));
  }, []);

  useEffect(() => {
    const init = async () => {
      // Check for auth code in URL (callback from Cognito)
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');

      if (code) {
        try {
          const newTokens = await exchangeCodeForTokens(code);
          setAuth(newTokens);
          // Clean up URL
          window.history.replaceState({}, '', window.location.pathname);
        } catch {
          clearTokens();
        }
        setIsLoading(false);
        return;
      }

      // Check for existing tokens in session storage
      const stored = loadTokens();
      if (stored && !isTokenExpired(stored)) {
        setAuth(stored);
      } else if (stored) {
        // Token expired — clear and redirect to login
        clearTokens();
      }
      setIsLoading(false);
    };

    init();
  }, [setAuth]);

  // Check token expiration periodically
  useEffect(() => {
    if (!tokens) return;

    const interval = setInterval(() => {
      if (isTokenExpired(tokens)) {
        clearTokens();
        setUser(null);
        setTokens(null);
        login();
      }
    }, 60_000); // Check every minute

    return () => clearInterval(interval);
  }, [tokens, login]);

  const isAuthenticated = user !== null && tokens !== null;
  const isAdmin = user?.groups.includes('admin') ?? false;

  return (
    <AuthContext.Provider
      value={{ user, tokens, isAuthenticated, isAdmin, isLoading, login, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
