import { describe, it, expect } from 'vitest';
import { maskPat, calculateTtl, buildPK, buildTrafficSK, buildStatsSK } from '../utils.js';

describe('maskPat', () => {
  it('masks a typical PAT showing only last 4 characters', () => {
    expect(maskPat('ghp_abc123xyz789')).toBe('************z789');
  });

  it('shows all 4 characters when input is exactly 4 characters', () => {
    expect(maskPat('abcd')).toBe('abcd');
  });

  it('fully masks a 3-character string', () => {
    expect(maskPat('abc')).toBe('***');
  });

  it('fully masks a 1-character string', () => {
    expect(maskPat('x')).toBe('*');
  });

  it('returns empty string for empty input', () => {
    expect(maskPat('')).toBe('');
  });
});

describe('calculateTtl', () => {
  it('returns the correct TTL for a known date', () => {
    // 2024-01-01T00:00:00.000Z → epoch 1704067200
    const ingestionDate = new Date('2024-01-01T00:00:00.000Z');
    const expectedTtl = 1704067200 + 63_072_000; // 1767139200
    expect(calculateTtl(ingestionDate)).toBe(expectedTtl);
  });

  it('returns a TTL exactly 730 days (63,072,000 seconds) after the input date', () => {
    const ingestionDate = new Date('2023-06-15T12:30:00.000Z');
    const ingestionEpochSeconds = Math.floor(ingestionDate.getTime() / 1000);
    expect(calculateTtl(ingestionDate)).toBe(ingestionEpochSeconds + 63_072_000);
  });
});

describe('buildPK', () => {
  it('builds a partition key with REPO# prefix', () => {
    expect(buildPK('octocat', 'hello-world')).toBe('REPO#octocat/hello-world');
  });

  it('handles owner/repo with hyphens and dots', () => {
    expect(buildPK('my-org', 'my.repo')).toBe('REPO#my-org/my.repo');
  });
});

describe('buildTrafficSK', () => {
  it('builds a sort key for views with date', () => {
    expect(buildTrafficSK('VIEWS', '2024-01-15')).toBe('VIEWS#2024-01-15');
  });

  it('builds a sort key for clones with date', () => {
    expect(buildTrafficSK('CLONES', '2024-06-30')).toBe('CLONES#2024-06-30');
  });

  it('builds a sort key for referrers with date', () => {
    expect(buildTrafficSK('REFERRERS', '2024-03-01')).toBe('REFERRERS#2024-03-01');
  });

  it('builds a sort key for paths with date', () => {
    expect(buildTrafficSK('PATHS', '2024-12-25')).toBe('PATHS#2024-12-25');
  });
});

describe('buildStatsSK', () => {
  it('builds a sort key for commits with ISO week', () => {
    expect(buildStatsSK('COMMITS', '2024-W03')).toBe('COMMITS#2024-W03');
  });

  it('builds a sort key for code frequency with ISO week', () => {
    expect(buildStatsSK('CODE_FREQ', '2024-W52')).toBe('CODE_FREQ#2024-W52');
  });

  it('builds a sort key for contributors with ISO week', () => {
    expect(buildStatsSK('CONTRIBUTORS', '2024-W01')).toBe('CONTRIBUTORS#2024-W01');
  });
});
