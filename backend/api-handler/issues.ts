import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { buildPK, SK_PREFIX } from '../shared/index.js';
import type { RepoConfig, IssueItem, IssueLabel, IssuesResponse } from '../shared/index.js';

const ddbClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const smClient = new SecretsManagerClient({});

const TABLE_NAME = process.env.TABLE_NAME ?? '';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function jsonResponse(
  statusCode: number,
  body: unknown,
  headers?: Record<string, string>,
): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

/** Shape of a GitHub issue from the REST API (relevant fields). */
interface GitHubIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  labels: Array<{ name: string; color: string }>;
  assignee: { login: string } | null;
  pull_request?: unknown;
}

/** Transform a raw GitHub issue into our API response shape. */
function transformIssue(gh: GitHubIssue): IssueItem {
  return {
    number: gh.number,
    title: gh.title,
    state: gh.state,
    htmlUrl: gh.html_url,
    createdAt: gh.created_at,
    updatedAt: gh.updated_at,
    labels: gh.labels.map((l): IssueLabel => ({ name: l.name, color: l.color })),
    assignee: gh.assignee?.login ?? null,
    isPullRequest: !!gh.pull_request,
  };
}

/** Parse pagination / filter query params with defaults and clamping. */
function parseQueryParams(event: APIGatewayProxyEventV2) {
  const qs = event.queryStringParameters ?? {};

  const labels = qs.labels ?? undefined;
  const includePrs = qs.include_prs === 'true';

  let page = parseInt(qs.page ?? '', 10);
  if (!Number.isFinite(page) || page < 1) page = 1;

  let perPage = parseInt(qs.per_page ?? '', 10);
  if (!Number.isFinite(perPage) || perPage < 1) perPage = 30;
  if (perPage > 100) perPage = 100;

  return { labels, includePrs, page, perPage };
}

// ---------------------------------------------------------------------------
// GET /repos/{owner}/{repo}/issues
// ---------------------------------------------------------------------------

export async function getIssues(
  event: APIGatewayProxyEventV2,
  owner: string,
  repo: string,
): Promise<APIGatewayProxyResultV2> {
  // 1. Look up repo config in DynamoDB
  const pk = buildPK(owner, repo);
  const configResult = await ddbClient.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: SK_PREFIX.CONFIG },
    }),
  );

  if (!configResult.Item) {
    return jsonResponse(404, {
      error: 'NotConfigured',
      message: 'Repository not configured',
    });
  }

  const config = configResult.Item as unknown as RepoConfig;

  // 2. Retrieve PAT from Secrets Manager
  let pat: string;
  try {
    const secret = await smClient.send(
      new GetSecretValueCommand({ SecretId: config.secretArn }),
    );
    const parsed = JSON.parse(secret.SecretString ?? '{}');
    pat = parsed.pat ?? '';
  } catch {
    return jsonResponse(500, {
      error: 'InternalError',
      message: 'Failed to retrieve credentials — please retry',
    });
  }

  // 3. Parse query params
  const { labels, includePrs, page, perPage } = parseQueryParams(event);

  // 4. Build GitHub Issues API URL
  const url = new URL(`https://api.github.com/repos/${owner}/${repo}/issues`);
  url.searchParams.set('state', 'open');
  url.searchParams.set('page', String(page));
  url.searchParams.set('per_page', String(perPage));
  if (labels) {
    url.searchParams.set('labels', labels);
  }

  // 5. Call GitHub Issues API
  let ghResponse: Response;
  try {
    ghResponse = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'github-reports-dashboard',
      },
    });
  } catch {
    return jsonResponse(502, {
      error: 'GitHubConnectionError',
      message: 'Failed to connect to GitHub API',
    });
  }

  // 6. Handle GitHub error responses
  if (!ghResponse.ok) {
    return handleGitHubError(ghResponse);
  }

  // 7. Parse response and optionally filter out pull requests
  const ghIssues = (await ghResponse.json()) as GitHubIssue[];
  const filtered = includePrs ? ghIssues : ghIssues.filter((item) => !item.pull_request);

  // 8. Get total count from a separate repo call or response
  let totalCount = 0;
  try {
    const repoResponse = await fetch(
      `https://api.github.com/repos/${owner}/${repo}`,
      {
        headers: {
          Authorization: `Bearer ${pat}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'github-reports-dashboard',
        },
      },
    );
    if (repoResponse.ok) {
      const repoData = (await repoResponse.json()) as { open_issues_count?: number };
      totalCount = repoData.open_issues_count ?? 0;
    }
  } catch {
    // Fallback: use the length of the current page
    totalCount = filtered.length;
  }

  // 9. Transform and return
  const issues = filtered.map(transformIssue);

  const response: IssuesResponse = {
    repoId: `${owner}/${repo}`,
    issues,
    page,
    perPage,
    totalCount,
  };

  return jsonResponse(200, response);
}

// ---------------------------------------------------------------------------
// GitHub error mapping
// ---------------------------------------------------------------------------

function handleGitHubError(response: Response): APIGatewayProxyResultV2 {
  const status = response.status;

  if (status === 401) {
    return jsonResponse(502, {
      error: 'GitHubAuthError',
      message: 'GitHub authentication failed — the stored token may be invalid',
    });
  }

  if (status === 403) {
    const remaining = response.headers.get('X-RateLimit-Remaining');
    if (remaining === '0') {
      const resetEpoch = parseInt(response.headers.get('X-RateLimit-Reset') ?? '0', 10);
      const nowSeconds = Math.floor(Date.now() / 1000);
      const retryAfter = Math.max(resetEpoch - nowSeconds, 0);

      return jsonResponse(
        429,
        {
          error: 'RateLimitExceeded',
          message: 'GitHub API rate limit exceeded — please try again later',
        },
        { 'Retry-After': String(retryAfter) },
      );
    }

    return jsonResponse(502, {
      error: 'GitHubForbidden',
      message: 'GitHub API access forbidden',
    });
  }

  if (status === 404) {
    return jsonResponse(404, {
      error: 'GitHubRepoNotFound',
      message: 'Repository not found on GitHub or token lacks access',
    });
  }

  // 5xx or other unexpected statuses
  return jsonResponse(502, {
    error: 'GitHubServerError',
    message: 'GitHub API returned an error — please try again later',
  });
}
