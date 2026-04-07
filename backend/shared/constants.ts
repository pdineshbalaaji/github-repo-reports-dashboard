// DynamoDB key prefixes
export const SK_PREFIX = {
  CONFIG: 'CONFIG',
  VIEWS: 'VIEWS#',
  CLONES: 'CLONES#',
  REFERRERS: 'REFERRERS#',
  PATHS: 'PATHS#',
  COMMITS: 'COMMITS#',
  CODE_FREQ: 'CODE_FREQ#',
  CONTRIBUTORS: 'CONTRIBUTORS#',
} as const;

export const PK_PREFIX = 'REPO#' as const;
