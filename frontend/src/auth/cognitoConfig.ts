export const cognitoConfig = {
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID ?? '',
  clientId: import.meta.env.VITE_COGNITO_CLIENT_ID ?? '',
  domain: import.meta.env.VITE_COGNITO_DOMAIN ?? '',
  redirectUri: `${window.location.origin}/`,
  logoutUri: `${window.location.origin}/login`,
};

export function getLoginUrl(): string {
  const { domain, clientId, redirectUri } = cognitoConfig;
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'openid profile email',
  });
  return `https://${domain}/login?${params.toString()}`;
}

export function getLogoutUrl(): string {
  const { domain, clientId, logoutUri } = cognitoConfig;
  const params = new URLSearchParams({
    client_id: clientId,
    logout_uri: logoutUri,
  });
  return `https://${domain}/logout?${params.toString()}`;
}

export function getTokenEndpoint(): string {
  return `https://${cognitoConfig.domain}/oauth2/token`;
}
