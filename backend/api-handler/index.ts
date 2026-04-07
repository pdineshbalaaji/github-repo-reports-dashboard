import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { authorize } from './auth.js';
import { addRepo, listRepos, updateRepo, deleteRepo } from './repos.js';
import { refreshRepo, refreshAll } from './refresh.js';
import { getIssues } from './issues.js';
import {
  getViews,
  getClones,
  getReferrers,
  getPaths,
  getCommitActivity,
  getCodeFrequency,
  getContributors,
  getSummary,
} from './queries.js';

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/**
 * Extracts {owner}/{repo} from a path like /repos/{owner}/{repo} or /repos/{owner}/{repo}/refresh
 * Returns [owner, repo] or null if the path doesn't match.
 */
function extractRepoId(path: string): [string, string] | null {
  const match = path.match(/^\/repos\/([^/]+)\/([^/]+?)(?:\/refresh)?$/);
  if (!match) return null;
  return [decodeURIComponent(match[1]), decodeURIComponent(match[2])];
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext?.http?.method?.toUpperCase() ?? '';
  const path = event.rawPath ?? '';

  // Authorization check
  const authResult = authorize(event);
  if (authResult) {
    return authResult;
  }

  // --- Repo configuration routes ---

  // POST /repos
  if (method === 'POST' && path === '/repos') {
    return addRepo(event);
  }

  // POST /repos/refresh-all
  if (method === 'POST' && path === '/repos/refresh-all') {
    return refreshAll();
  }

  // POST /repos/{owner}/{repo}/refresh
  if (method === 'POST' && path.endsWith('/refresh') && path.startsWith('/repos/')) {
    const repoId = extractRepoId(path);
    if (!repoId) {
      return jsonResponse(400, { error: 'InvalidPath', message: 'Invalid repo path' });
    }
    return refreshRepo(repoId[0], repoId[1]);
  }

  // GET /repos
  if (method === 'GET' && path === '/repos') {
    return listRepos(event);
  }

  // GET /repos/{owner}/{repo}/issues
  if (method === 'GET' && path.match(/^\/repos\/[^/]+\/[^/]+\/issues$/)) {
    const match = path.match(/^\/repos\/([^/]+)\/([^/]+)\/issues$/);
    if (match) {
      return getIssues(event, decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    }
  }

  // PUT /repos/{owner}/{repo}
  if (method === 'PUT' && path.startsWith('/repos/')) {
    const repoId = extractRepoId(path);
    if (!repoId) {
      return jsonResponse(400, { error: 'InvalidPath', message: 'Invalid repo path' });
    }
    return updateRepo(event, repoId[0], repoId[1]);
  }

  // DELETE /repos/{owner}/{repo}
  if (method === 'DELETE' && path.startsWith('/repos/')) {
    const repoId = extractRepoId(path);
    if (!repoId) {
      return jsonResponse(400, { error: 'InvalidPath', message: 'Invalid repo path' });
    }
    return deleteRepo(repoId[0], repoId[1]);
  }

  // --- Traffic query routes ---

  if (method === 'GET' && path === '/traffic/views') {
    return getViews(event);
  }

  if (method === 'GET' && path === '/traffic/clones') {
    return getClones(event);
  }

  if (method === 'GET' && path === '/traffic/referrers') {
    return getReferrers(event);
  }

  if (method === 'GET' && path === '/traffic/paths') {
    return getPaths(event);
  }

  // --- Stats query routes ---

  if (method === 'GET' && path === '/stats/commits') {
    return getCommitActivity(event);
  }

  if (method === 'GET' && path === '/stats/code-frequency') {
    return getCodeFrequency(event);
  }

  if (method === 'GET' && path === '/stats/contributors') {
    return getContributors(event);
  }

  // --- Summary route ---

  if (method === 'GET' && path === '/summary') {
    return getSummary(event);
  }

  return jsonResponse(404, { error: 'NotFound', message: `Route not found: ${method} ${path}` });
}
