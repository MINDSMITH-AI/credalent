import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from 'next/constants';
import { describe, expect, it } from 'vitest';
import config, { headerRules, securityHeaders } from './next.config.ts';

describe('Scenario: The gallery is not shipped to production', () => {
  it('only next dev routes page.dev.tsx files', () => {
    expect(config(PHASE_DEVELOPMENT_SERVER).pageExtensions).toContain('dev.tsx');
  });

  // SAFETY: mutation check: added 'dev.tsx' to pageExtensions in every phase -> this test failed
  it.each([PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER])('%s never sees page.dev.tsx', (phase) => {
    expect(config(phase).pageExtensions ?? ['tsx', 'ts', 'jsx', 'js']).not.toContain('dev.tsx');
  });
});

describe('Scenario: No framework badge (AIV-P1-384)', () => {
  // SAFETY: mutation check: removed devIndicators: false -> this test failed
  it.each([PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD])('%s: the dev indicator is off', (phase) => {
    expect(config(phase).devIndicators).toBe(false);
  });
});

const value = (phase: string, key: string) => securityHeaders(phase).find((h) => h.key === key)?.value;

// The Content Security Policy has a per-request nonce: proxy.ts sets it (server/csp.test.ts).
describe('Scenario: Every page is served with security headers (AIV-P1-092, AIV-P1-400)', () => {
  // SAFETY: mutation check: X-Frame-Options removed from securityHeaders -> this test failed
  it.each([PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER])(
    '%s: refuses framing, sniffing, referrers and another origin',
    (phase) => {
      expect(value(phase, 'X-Frame-Options')).toBe('DENY');
      expect(value(phase, 'X-Content-Type-Options')).toBe('nosniff');
      expect(value(phase, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
      expect(value(phase, 'Cross-Origin-Opener-Policy')).toBe('same-origin');
      expect(value(phase, 'Cross-Origin-Resource-Policy')).toBe('same-origin');
    },
  );

  // SAFETY: mutation check: removed headers() in next.config.ts -> this test failed
  it('applies to every route through next.config headers()', async () => {
    const rules = await config(PHASE_PRODUCTION_BUILD).headers?.();
    expect(rules).toEqual(headerRules(PHASE_PRODUCTION_BUILD));
    expect(rules?.[0]).toEqual({ source: '/:path*', headers: securityHeaders(PHASE_PRODUCTION_BUILD) });
  });

  it('relaxes only the email logos and the OAuth popup chain', () => {
    const relaxed = headerRules(PHASE_PRODUCTION_BUILD)
      .slice(1)
      .map(({ source, headers }) => `${source} ${headers.map((h) => `${h.key}=${h.value}`).join()}`);
    expect(relaxed).toEqual([
      '/brand/:path* Cross-Origin-Resource-Policy=cross-origin',
      '/l/logo/:path* Cross-Origin-Resource-Policy=cross-origin',
      '/oauth/:path* Cross-Origin-Opener-Policy=unsafe-none',
      '/sign-in Cross-Origin-Opener-Policy=unsafe-none',
      '/signup/:path* Cross-Origin-Opener-Policy=unsafe-none',
      '/api/auth/:path* Cross-Origin-Opener-Policy=unsafe-none',
      '/dev/mcp-widgets Cross-Origin-Opener-Policy=unsafe-none',
    ]);
  });

  it('denies every powerful feature the app does not use', () => {
    const policy = value(PHASE_PRODUCTION_BUILD, 'Permissions-Policy');
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb'])
      expect(policy).toContain(`${feature}=()`);
  });

  // `next start` serves the headers the build wrote to routes-manifest.json, so the build phase must carry HSTS.
  it('sets HSTS in the production build only', () => {
    expect(value(PHASE_PRODUCTION_BUILD, 'Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
    expect(value(PHASE_DEVELOPMENT_SERVER, 'Strict-Transport-Security')).toBeUndefined();
  });
});
