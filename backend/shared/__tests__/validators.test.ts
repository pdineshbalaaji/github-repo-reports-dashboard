import { describe, it, expect } from 'vitest';
import { validateGitHubUrl } from '../validators.js';

describe('validateGitHubUrl', () => {
  describe('valid URLs', () => {
    it('accepts a standard GitHub URL', () => {
      const result = validateGitHubUrl('https://github.com/octocat/hello-world');
      expect(result).toEqual({ valid: true, owner: 'octocat', repo: 'hello-world' });
    });

    it('accepts single-character owner and repo', () => {
      const result = validateGitHubUrl('https://github.com/a/b');
      expect(result).toEqual({ valid: true, owner: 'a', repo: 'b' });
    });

    it('accepts numeric owner and repo', () => {
      const result = validateGitHubUrl('https://github.com/123/456');
      expect(result).toEqual({ valid: true, owner: '123', repo: '456' });
    });

    it('accepts hyphens in the middle of identifiers', () => {
      const result = validateGitHubUrl('https://github.com/my-org/my-repo');
      expect(result).toEqual({ valid: true, owner: 'my-org', repo: 'my-repo' });
    });

    it('accepts mixed alphanumeric and hyphens', () => {
      const result = validateGitHubUrl('https://github.com/org-123/repo-v2');
      expect(result).toEqual({ valid: true, owner: 'org-123', repo: 'repo-v2' });
    });
  });

  describe('invalid URLs', () => {
    it('rejects empty string', () => {
      const result = validateGitHubUrl('');
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('rejects http protocol', () => {
      const result = validateGitHubUrl('http://github.com/owner/repo');
      expect(result.valid).toBe(false);
    });

    it('rejects wrong domain', () => {
      const result = validateGitHubUrl('https://gitlab.com/owner/repo');
      expect(result.valid).toBe(false);
    });

    it('rejects missing repo', () => {
      const result = validateGitHubUrl('https://github.com/owner');
      expect(result.valid).toBe(false);
    });

    it('rejects missing owner and repo', () => {
      const result = validateGitHubUrl('https://github.com/');
      expect(result.valid).toBe(false);
    });

    it('rejects extra path segments', () => {
      const result = validateGitHubUrl('https://github.com/owner/repo/tree/main');
      expect(result.valid).toBe(false);
    });

    it('rejects trailing slash', () => {
      const result = validateGitHubUrl('https://github.com/owner/repo/');
      expect(result.valid).toBe(false);
    });

    it('rejects query strings', () => {
      const result = validateGitHubUrl('https://github.com/owner/repo?tab=code');
      expect(result.valid).toBe(false);
    });

    it('rejects fragments', () => {
      const result = validateGitHubUrl('https://github.com/owner/repo#readme');
      expect(result.valid).toBe(false);
    });

    it('rejects owner starting with hyphen', () => {
      const result = validateGitHubUrl('https://github.com/-owner/repo');
      expect(result.valid).toBe(false);
    });

    it('rejects owner ending with hyphen', () => {
      const result = validateGitHubUrl('https://github.com/owner-/repo');
      expect(result.valid).toBe(false);
    });

    it('rejects repo starting with hyphen', () => {
      const result = validateGitHubUrl('https://github.com/owner/-repo');
      expect(result.valid).toBe(false);
    });

    it('rejects repo ending with hyphen', () => {
      const result = validateGitHubUrl('https://github.com/owner/repo-');
      expect(result.valid).toBe(false);
    });

    it('rejects random non-URL string', () => {
      const result = validateGitHubUrl('not a url at all');
      expect(result.valid).toBe(false);
    });

    it('rejects owner with special characters', () => {
      const result = validateGitHubUrl('https://github.com/ow@ner/repo');
      expect(result.valid).toBe(false);
    });

    it('rejects repo with special characters', () => {
      const result = validateGitHubUrl('https://github.com/owner/re.po');
      expect(result.valid).toBe(false);
    });
  });
});
