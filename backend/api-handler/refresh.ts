import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import type { APIGatewayProxyResultV2 } from 'aws-lambda';
import type { IngestionEvent } from '../shared/index.js';

const lambdaClient = new LambdaClient({});
const INGESTION_FUNCTION_NAME = process.env.INGESTION_FUNCTION_NAME ?? '';

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/**
 * POST /repos/{owner}/{repo}/refresh
 * Invokes the Ingestion Lambda asynchronously for a specific repo.
 */
export async function refreshRepo(
  owner: string,
  repo: string,
): Promise<APIGatewayProxyResultV2> {
  const payload: IngestionEvent = {
    type: 'on-demand',
    repoIds: [`${owner}/${repo}`],
  };

  await lambdaClient.send(
    new InvokeCommand({
      FunctionName: INGESTION_FUNCTION_NAME,
      InvocationType: 'Event',
      Payload: Buffer.from(JSON.stringify(payload)),
    }),
  );

  return jsonResponse(202, { message: 'Refresh initiated' });
}

/**
 * POST /repos/refresh-all
 * Invokes the Ingestion Lambda asynchronously for all repos.
 */
export async function refreshAll(): Promise<APIGatewayProxyResultV2> {
  const payload: IngestionEvent = { type: 'on-demand' };

  await lambdaClient.send(
    new InvokeCommand({
      FunctionName: INGESTION_FUNCTION_NAME,
      InvocationType: 'Event',
      Payload: Buffer.from(JSON.stringify(payload)),
    }),
  );

  return jsonResponse(202, { message: 'Refresh initiated' });
}
