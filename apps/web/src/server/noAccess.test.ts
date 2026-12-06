import { describe, expect, it } from 'vitest';
import { refusedToNoAccess } from './noAccess.ts';

describe('refusedToNoAccess (AIV-P1-301)', () => {
  // SAFETY: mutation check: made refusedToNoAccess a no-op -> this test failed (the 403 digest was not turned into a redirect)
  it('turns the 403 that inActiveWorkspace raised into a redirect to /no-access', () => {
    const refused = Object.assign(new Error('x'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
    expect(() => refusedToNoAccess(refused)).toThrow(
      expect.objectContaining({ digest: expect.stringContaining(';/no-access;') }),
    );
  });

  it('lets any other error pass', () => {
    expect(() => refusedToNoAccess(new Error('connection lost'))).not.toThrow();
    expect(() => refusedToNoAccess(null)).not.toThrow();
  });
});
