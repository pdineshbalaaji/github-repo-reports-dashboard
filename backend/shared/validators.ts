/**
 * Validates a GitHub repository URL and extracts owner/repo identifiers.
 *
 * Accepts only URLs matching: https://github.com/{owner}/{repo}
 * - No trailing slashes, extra path segments, query strings, or fragments
 * - Owner and repo must be valid GitHub identifiers:
 *   alphanumeric + hyphens, cannot start/end with hyphen, cannot be empty
 */
export function validateGitHubUrl(url: string): {
  valid: boolean;
  owner?: string;
  repo?: string;
  error?: string;
} {
  if (!url) {
    return { valid: false, error: 'URL must not be empty' };
  }

  // Valid GitHub identifier: alphanumeric + hyphens, no leading/trailing hyphen
  const identifierPattern = '[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?';
  const pattern = new RegExp(
    `^https://github\\.com/(${identifierPattern})/(${identifierPattern})$`,
  );

  const match = url.match(pattern);
  if (!match) {
    return {
      valid: false,
      error:
        'Invalid repository URL format. Expected: https://github.com/{owner}/{repo}',
    };
  }

  return { valid: true, owner: match[1], repo: match[2] };
}
