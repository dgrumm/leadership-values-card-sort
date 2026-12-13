/** F10: without the token secret, the API stops with a message naming the setting and the fix. */
import { describe, expect, it } from 'vitest';
import worker from './index';
import { MISSING_SECRET_MESSAGE, missingSecret } from './env';

describe('missing SESSION_TOKEN_SECRET (F10)', () => {
  it('treats an unset, empty or too-short secret as missing', () => {
    expect(missingSecret({})).toBe(true);
    expect(missingSecret({ SESSION_TOKEN_SECRET: '' })).toBe(true);
    expect(missingSecret({ SESSION_TOKEN_SECRET: 'short' })).toBe(true);
    expect(missingSecret({ SESSION_TOKEN_SECRET: 'a-long-enough-random-value-123' })).toBe(false);
  });

  it('refuses to create a session and says exactly what to set and how', async () => {
    const env = { SESSION_TOKEN_SECRET: undefined, ASSETS: { fetch: async () => new Response('page') }, Session: undefined } as never;
    const response = await worker.fetch(new Request('http://test/api/session', { method: 'POST', body: '{}' }), env);
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).toBe(MISSING_SECRET_MESSAGE);
    expect(text).toContain('SESSION_TOKEN_SECRET');
    expect(text).toContain('pnpm secret:local');
    expect(text).toContain('wrangler secret put SESSION_TOKEN_SECRET');
  });
});
