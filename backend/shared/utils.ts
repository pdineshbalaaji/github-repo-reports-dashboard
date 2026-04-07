import { PK_PREFIX } from './constants.js';

/**
 * Masks a GitHub PAT, showing only the last 4 characters.
 * Strings shorter than 4 characters are fully masked.
 * Empty string returns empty string.
 */
export function maskPat(pat: string): string {
  if (pat.length === 0) {
    return '';
  }
  if (pat.length < 4) {
    return '*'.repeat(pat.length);
  }
  return '*'.repeat(pat.length - 4) + pat.slice(-4);
}

/**
 * Calculates a DynamoDB TTL value for a record.
 * Returns the Unix epoch (in seconds) of the ingestion date plus 730 days (63,072,000 seconds).
 */
export function calculateTtl(ingestionDate: Date): number {
  return Math.floor(ingestionDate.getTime() / 1000) + 63_072_000;
}

/**
 * Builds a DynamoDB partition key for a repository.
 * Format: REPO#{owner}/{repo}
 */
export function buildPK(owner: string, repo: string): string {
  return `${PK_PREFIX}${owner}/${repo}`;
}

/**
 * Builds a DynamoDB sort key for traffic data records.
 * Format: {TYPE}#{YYYY-MM-DD}
 */
export function buildTrafficSK(type: string, date: string): string {
  return `${type}#${date}`;
}

/**
 * Builds a DynamoDB sort key for statistics data records.
 * Format: {TYPE}#{YYYY-Www}
 */
export function buildStatsSK(type: string, week: string): string {
  return `${type}#${week}`;
}
