import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

/**
 * Extracts the user's Cognito groups from the JWT claims in the API Gateway event.
 * The `cognito:groups` claim can be a JSON array string or a comma-separated string.
 */
export function extractGroups(event: APIGatewayProxyEventV2): string[] {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  if (!claims) {
    return [];
  }

  const groupsClaim = claims['cognito:groups'];
  if (!groupsClaim) {
    return [];
  }

  const raw = typeof groupsClaim === 'string' ? groupsClaim : String(groupsClaim);

  // Try JSON array first (e.g. '["admin","viewer"]')
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map(String);
      }
    } catch {
      // API Gateway may pass "[admin]" without quotes — strip brackets and split
      return raw.slice(1, -1).split(',').map((g) => g.trim()).filter(Boolean);
    }
  }

  // Comma-separated (e.g. 'admin,viewer')
  return raw.split(',').map((g) => g.trim()).filter(Boolean);
}

/**
 * Determines whether a request targets a write endpoint.
 * Write endpoints are POST/PUT/DELETE on /repos, EXCLUDING refresh endpoints:
 *   - POST /repos/{repoId}/refresh
 *   - POST /repos/refresh-all
 */
export function isWriteOperation(method: string, path: string): boolean {
  const upperMethod = method.toUpperCase();

  // PUT and DELETE on /repos are always write operations
  if (upperMethod === 'PUT' || upperMethod === 'DELETE') {
    return path.startsWith('/repos');
  }

  // POST on /repos is a write operation, UNLESS it's a refresh endpoint
  if (upperMethod === 'POST' && path.startsWith('/repos')) {
    if (path.endsWith('/refresh') || path === '/repos/refresh-all') {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Authorization middleware that checks group-based access.
 * Returns null if the request is authorized, or an HTTP 403 response if not.
 */
export function authorize(
  event: APIGatewayProxyEventV2
): APIGatewayProxyResultV2 | null {
  const method = event.requestContext?.http?.method ?? '';
  const path = event.rawPath ?? '';

  if (!isWriteOperation(method, path)) {
    // Read operations and refresh endpoints are accessible to all authenticated users
    return null;
  }

  const groups = extractGroups(event);

  if (groups.includes('admin')) {
    return null;
  }

  return {
    statusCode: 403,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      error: 'Forbidden',
      message: 'Forbidden — admin access required',
    }),
  };
}
