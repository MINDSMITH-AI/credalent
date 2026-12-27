import { describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy } from './csp.ts';

vi.mock('server-only', () => ({}));

const BLOB = 'https://credalentdev.blob.core.windows.net';
const directive = (policy: string, name: string) => policy.split('; ').find((d) => d.startsWith(`${name} `));
const build = (input: Partial<Parameters<typeof contentSecurityPolicy>[0]> = {}) =>
  contentSecurityPolicy({ nonce: 'abc', blobUrl: BLOB, dev: false, ...input });

// AIV-P1-400: injected markup cannot run a script or send data elsewhere.
describe('contentSecurityPolicy', () => {
  // SAFETY: mutation check: 'unsafe-inline' added to script-src -> this test failed
  it('lets scripts run by nonce only, never inline', () => {
    expect(directive(build(), 'script-src')).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
  });

  // SAFETY: mutation check: the blob wildcard added back to connect-src -> this test failed
  it('names only our storage account in connect-src, whatever path the setting has', () => {
    expect(directive(build({ blobUrl: `${BLOB}/` }), 'connect-src')).toBe(`connect-src 'self' ${BLOB}`);
  });

  it.each([undefined, '', 'https://*.blob.core.windows.net'])('refuses a wildcard or no account (%s)', (blobUrl) => {
    expect(directive(build({ blobUrl: blobUrl ?? '' }), 'connect-src')).toBe("connect-src 'self'");
  });

  it('upgrades insecure requests only where the site is served over https', () => {
    expect(build()).toContain('upgrade-insecure-requests');
    expect(build({ dev: true })).not.toContain('upgrade-insecure-requests');
    expect(directive(build({ dev: true }), 'script-src')).toContain("'unsafe-eval'");
  });

  // SAFETY: mutation check: frame-ancestors 'none' removed -> this test failed
  it('refuses framing, plugins and a foreign base, and posts forms only to the sign-in and connector hosts', () => {
    const policy = build();
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(directive(policy, 'form-action')).toBe(
      "form-action 'self' https://*.ciamlogin.com https://accounts.google.com https://chatgpt.com https://claude.ai",
    );
  });

  it('allows eval and localhost under next dev only', () => {
    expect(build()).not.toMatch(/unsafe-eval|localhost/);
    expect(build({ dev: true })).toContain('http://localhost:*');
  });
});
