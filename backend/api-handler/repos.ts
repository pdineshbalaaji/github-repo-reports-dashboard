import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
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
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractGroups } from './auth.js';
import {
  validateGitHubUrl,
  maskPat,
  buildPK,
  SK_PREFIX,
} from '../shared/index.js';
import type {
  RepoConfig,
  AddRepoRequest,
  UpdateRepoRequest,
  RepoResponse,
} from '../shared/index.js';

const ddbClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const smClient = new SecretsManagerClient({});
const lambdaClient = new LambdaClient({});

const TABLE_NAME = process.env.TABLE_NAME ?? '';
const INGESTION_FUNCTION_NAME = process.env.INGESTION_FUNCTION_NAME ?? '';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function toRepoResponse(config: RepoConfig, pat: string): RepoResponse {
  return {
    repoId: `${config.owner}/${config.repo}`,
    repoUrl: config.repoUrl,
    owner: config.owner,
    repo: config.repo,
    maskedPat: maskPat(pat),
    visibleTo: config.visibleTo ?? [],
    createdAt: config.createdAt,
    updatedAt: config.updatedAt,
  };
}

/**
 * Tests GitHub API access by making a GET request to /repos/{owner}/{repo}.
 * Returns null on success, or an error response on failure.
 */
async function testGitHubAccess(
  owner: string,
  repo: string,
  pat: string,
): Promise<APIGatewayProxyResultV2 | null> {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'github-reports-dashboard',
      },
    });
  } catch {
    return jsonResponse(400, {
      error: 'GitHubAccessError',
      message: 'Failed to reach GitHub API — please check your network and retry',
    });
  }

  if (response.ok) {
    return null;
  }

  if (response.status === 401) {
    return jsonResponse(400, {
      error: 'InvalidToken',
      message: 'Invalid GitHub token — authentication failed',
    });
  }

  if (response.status === 404) {
    return jsonResponse(400, {
      error: 'RepoNotFound',
      message: 'Repository not found or token lacks access',
    });
  }

  if (response.status === 403) {
    return jsonResponse(400, {
      error: 'InsufficientPermissions',
      message: "Insufficient permissions — token requires 'repo' scope",
    });
  }

  return jsonResponse(400, {
    error: 'GitHubAccessError',
    message: `GitHub API returned unexpected status ${response.status}`,
  });
}

// ---------------------------------------------------------------------------
// POST /repos
// ---------------------------------------------------------------------------

export async function addRepo(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  let body: AddRepoRequest;
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    return jsonResponse(400, { error: 'InvalidBody', message: 'Invalid JSON body' });
  }

  if (!body.repoUrl || !body.pat) {
    return jsonResponse(400, {
      error: 'MissingFields',
      message: 'Both repoUrl and pat are required',
    });
  }

  const validation = validateGitHubUrl(body.repoUrl);
  if (!validation.valid) {
    return jsonResponse(400, {
      error: 'InvalidUrl',
      message: validation.error!,
    });
  }

  const { owner, repo } = validation as { owner: string; repo: string };

  // Test GitHub API access
  const accessError = await testGitHubAccess(owner, repo, body.pat);
  if (accessError) {
    return accessError;
  }

  // Store PAT in Secrets Manager
  const secretName = `github-reports/${owner}/${repo}`;
  let secretArn: string;
  try {
    const result = await smClient.send(
      new CreateSecretCommand({
        Name: secretName,
        SecretString: JSON.stringify({ pat: body.pat }),
      }),
    );
    secretArn = result.ARN!;
  } catch (err: unknown) {
    // If secret already exists, update it
    if ((err as { name?: string }).name === 'ResourceExistsException') {
      try {
        const result = await smClient.send(
          new UpdateSecretCommand({
            SecretId: secretName,
            SecretString: JSON.stringify({ pat: body.pat }),
          }),
        );
        secretArn = result.ARN!;
      } catch {
        return jsonResponse(500, {
          error: 'SecretsManagerError',
          message: 'Failed to store credentials — please retry',
        });
      }
    } else {
      return jsonResponse(500, {
        error: 'SecretsManagerError',
        message: 'Failed to store credentials — please retry',
      });
    }
  }

  // Save config to DynamoDB
  const now = new Date().toISOString();
  const config: RepoConfig = {
    PK: buildPK(owner, repo),
    SK: SK_PREFIX.CONFIG as 'CONFIG',
    repoUrl: body.repoUrl,
    owner,
    repo,
    secretArn: secretArn!,
    visibleTo: body.visibleTo ?? [],
    createdAt: now,
    updatedAt: now,
  };

  await ddbClient.send(
    new PutCommand({ TableName: TABLE_NAME, Item: config }),
  );

  // Trigger initial ingestion asynchronously
  try {
    await lambdaClient.send(
      new InvokeCommand({
        FunctionName: INGESTION_FUNCTION_NAME,
        InvocationType: 'Event',
        Payload: Buffer.from(
          JSON.stringify({ type: 'on-demand', repoIds: [`${owner}/${repo}`] }),
        ),
      }),
    );
  } catch {
    // Non-fatal: config is saved, ingestion will run on next schedule
  }

  return jsonResponse(201, toRepoResponse(config, body.pat));
}

// ---------------------------------------------------------------------------
// GET /repos
// ---------------------------------------------------------------------------

export async function listRepos(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const userEmail = claims?.email ? String(claims.email) : '';
  const groups = extractGroups(event);
  const isAdmin = groups.includes('admin');

  // Scan for all CONFIG items — configs span multiple PKs
  const scanResult = await ddbClient.send(
    new ScanCommand({
      TableName: TABLE_NAME,
      FilterExpression: 'SK = :sk',
      ExpressionAttributeValues: { ':sk': SK_PREFIX.CONFIG },
    }),
  );

  let configs = (scanResult.Items ?? []) as unknown as RepoConfig[];

  // Viewers only see repos where their email is explicitly in visibleTo
  if (!isAdmin && userEmail) {
    configs = configs.filter((c) => {
      const vt = c.visibleTo ?? [];
      return vt.includes(userEmail);
    });
  }

  // Retrieve PATs to mask them
  const repos: RepoResponse[] = [];
  for (const config of configs) {
    let pat = '';
    try {
      const secret = await smClient.send(
        new GetSecretValueCommand({ SecretId: config.secretArn }),
      );
      const parsed = JSON.parse(secret.SecretString ?? '{}');
      pat = parsed.pat ?? '';
    } catch {
      // If we can't retrieve the secret, show empty masked PAT
    }
    repos.push(toRepoResponse(config, pat));
  }

  return jsonResponse(200, { repos });
}

// ---------------------------------------------------------------------------
// PUT /repos/{repoId}
// ---------------------------------------------------------------------------

export async function updateRepo(
  event: APIGatewayProxyEventV2,
  owner: string,
  repo: string,
): Promise<APIGatewayProxyResultV2> {
  let body: UpdateRepoRequest;
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    return jsonResponse(400, { error: 'InvalidBody', message: 'Invalid JSON body' });
  }

  // Fetch existing config
  const pk = buildPK(owner, repo);
  const existing = await ddbClient.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: SK_PREFIX.CONFIG },
    }),
  );

  if (!existing.Item) {
    return jsonResponse(404, {
      error: 'NotFound',
      message: `Repository ${owner}/${repo} not found`,
    });
  }

  const config = existing.Item as unknown as RepoConfig;
  let newOwner = config.owner;
  let newRepo = config.repo;
  let newRepoUrl = config.repoUrl;

  // Validate new URL if provided
  if (body.repoUrl) {
    const validation = validateGitHubUrl(body.repoUrl);
    if (!validation.valid) {
      return jsonResponse(400, {
        error: 'InvalidUrl',
        message: validation.error!,
      });
    }
    newOwner = validation.owner!;
    newRepo = validation.repo!;
    newRepoUrl = body.repoUrl;
  }

  // Test GitHub access if PAT is being updated
  if (body.pat) {
    const accessError = await testGitHubAccess(newOwner, newRepo, body.pat);
    if (accessError) {
      return accessError;
    }

    // Update PAT in Secrets Manager
    try {
      await smClient.send(
        new UpdateSecretCommand({
          SecretId: config.secretArn,
          SecretString: JSON.stringify({ pat: body.pat }),
        }),
      );
    } catch {
      return jsonResponse(500, {
        error: 'SecretsManagerError',
        message: 'Failed to store credentials — please retry',
      });
    }
  }

  // Update config in DynamoDB
  const now = new Date().toISOString();
  const updatedConfig: RepoConfig = {
    ...config,
    repoUrl: newRepoUrl,
    owner: newOwner,
    repo: newRepo,
    visibleTo: body.visibleTo !== undefined ? body.visibleTo : (config.visibleTo ?? []),
    updatedAt: now,
  };

  await ddbClient.send(
    new PutCommand({ TableName: TABLE_NAME, Item: updatedConfig }),
  );

  // Retrieve current PAT for response masking
  let currentPat = '';
  try {
    const secret = await smClient.send(
      new GetSecretValueCommand({ SecretId: config.secretArn }),
    );
    const parsed = JSON.parse(secret.SecretString ?? '{}');
    currentPat = parsed.pat ?? '';
  } catch {
    // fallback
  }

  return jsonResponse(200, toRepoResponse(updatedConfig, currentPat));
}

// ---------------------------------------------------------------------------
// DELETE /repos/{repoId}
// ---------------------------------------------------------------------------

export async function deleteRepo(
  owner: string,
  repo: string,
): Promise<APIGatewayProxyResultV2> {
  const pk = buildPK(owner, repo);

  // Fetch existing config to get secretArn
  const existing = await ddbClient.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: SK_PREFIX.CONFIG },
    }),
  );

  if (!existing.Item) {
    return jsonResponse(404, {
      error: 'NotFound',
      message: `Repository ${owner}/${repo} not found`,
    });
  }

  const config = existing.Item as unknown as RepoConfig;

  // Delete secret from Secrets Manager
  try {
    await smClient.send(
      new DeleteSecretCommand({
        SecretId: config.secretArn,
        ForceDeleteWithoutRecovery: true,
      }),
    );
  } catch {
    // Non-fatal: continue with DynamoDB deletion
  }

  // Delete config from DynamoDB
  await ddbClient.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk, SK: SK_PREFIX.CONFIG },
    }),
  );

  return jsonResponse(200, { message: `Repository ${owner}/${repo} deleted` });
}
