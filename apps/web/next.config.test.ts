import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from 'next/constants';
import { describe, expect, it, vi } from 'vitest';
import config, { securityHeaders } from './next.config.ts';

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

describe('Scenario: Every page is served with security headers (AIV-P1-092)', () => {
  // SAFETY: mutation check: removed frame-ancestors 'none' from the policy -> this test failed
  // SAFETY: mutation check: removed X-Frame-Options and frame-ancestors from securityHeaders -> this test failed
  it.each([PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER])(
    '%s: refuses framing, sniffing and referrers',
    (phase) => {
      expect(value(phase, 'Content-Security-Policy')).toContain("frame-ancestors 'none'");
      expect(value(phase, 'Content-Security-Policy')).toContain("object-src 'none'");
      expect(value(phase, 'X-Frame-Options')).toBe('DENY');
      expect(value(phase, 'X-Content-Type-Options')).toBe('nosniff');
      expect(value(phase, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    },
  );

  // SAFETY: mutation check: removed headers() in next.config.ts -> this test failed
  it('applies to every route through next.config headers()', async () => {
    expect(await config(PHASE_PRODUCTION_BUILD).headers?.()).toEqual([
      { source: '/:path*', headers: securityHeaders(PHASE_PRODUCTION_BUILD) },
    ]);
  });

  it('denies camera, microphone and geolocation, and allows sign-in redirects and Blob uploads only', () => {
    const csp = value(PHASE_PRODUCTION_BUILD, 'Content-Security-Policy');
    expect(value(PHASE_PRODUCTION_BUILD, 'Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');
    expect(csp).toContain(
      "form-action 'self' https://*.ciamlogin.com https://accounts.google.com https://chatgpt.com https://claude.ai;",
    );
    expect(csp).toContain("connect-src 'self' https://*.blob.core.windows.net;");
  });

  // SAFETY: mutation check: dropped `dev &&` from the emulator origin -> this test failed (the build allowed http Azurite)
  it('allows the storage emulator origin under next dev only, when it is on (AIV-P1-214)', () => {
    vi.stubEnv('AZURE_STORAGE_EMULATOR', 'on');
    vi.stubEnv('AZURE_STORAGE_BLOB_URL', 'http://127.0.0.1:10000/devstoreaccount1');
    try {
      expect(value(PHASE_DEVELOPMENT_SERVER, 'Content-Security-Policy')).toContain(
        "connect-src 'self' https://*.blob.core.windows.net http://127.0.0.1:10000;",
      );
      expect(value(PHASE_PRODUCTION_BUILD, 'Content-Security-Policy')).toContain(
        "connect-src 'self' https://*.blob.core.windows.net;",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  // `next start` serves the headers the build wrote to routes-manifest.json, so the build phase must carry HSTS.
  it('sets HSTS in the production build only, and eval and localhost only in dev', () => {
    expect(value(PHASE_PRODUCTION_BUILD, 'Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
    expect(value(PHASE_DEVELOPMENT_SERVER, 'Strict-Transport-Security')).toBeUndefined();
    expect(value(PHASE_PRODUCTION_BUILD, 'Content-Security-Policy')).not.toMatch(/unsafe-eval|localhost/);
    expect(value(PHASE_DEVELOPMENT_SERVER, 'Content-Security-Policy')).toContain('unsafe-eval');
  });
});
