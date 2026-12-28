import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

// Local development keeps one .env.local at the repository root (runbook); Next.js only reads apps/web by itself.
const rootEnv = join(import.meta.dirname, '..', '..', '.env.local');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  // Set only by the e2e configs (tests/e2e): the second `next dev` (no candidate sign-in) and the production build each need their own folder.
  distDir: process.env['NEXT_DIST_DIR'] ?? '.next',
  poweredByHeader: false,
  // `next dev` would print every server action's arguments, a search term or an email among them (AGENTS.md 1.2).
  logging: { serverFunctions: false },
  // The framework's dev badge covers "Sign out" in dev builds, including the Azure dev environment (AIV-P1-384).
  devIndicators: false,
  typedRoutes: true,
  // Workspace packages ship TypeScript source (ADR-002).
  transpilePackages: [
    '@credalent/ui',
    '@credalent/tokens',
    '@credalent/i18n',
    '@credalent/db',
    '@credalent/documents',
    '@credalent/identity',
    '@credalent/jobs',
    '@credalent/candidates',
    '@credalent/intake',
    '@credalent/interviews',
    '@credalent/evidence',
    '@credalent/candidate-accounts',
    '@credalent/workspaces',
    '@credalent/audit',
    '@credalent/assessment',
    '@credalent/notifications',
    '@credalent/support',
    '@credalent/files',
    '@credalent/observability',
  ],
  // The distro patches Node modules at runtime and reads files next to itself; bundled, it never starts (AIV-P0-018).
  // pdfkit reads its own font data from beside its files (AIV-P5-050).
  serverExternalPackages: ['@azure/monitor-opentelemetry', 'pdfkit'],
  // `forbidden()` and app/forbidden.tsx: a refused request context renders a 403 page (AIV-P0-010).
  // `serverActions.bodySizeLimit`: a job description file (5 MB, AIV-P1-670) is posted to a server action, whose default is 1 MB.
  // shortcut: the 6 MB limit applies to every server action in the app, not only Add a job; move the upload to a route handler with its own limit when another action must keep the 1 MB cap.
  experimental: { authInterrupts: true, serverActions: { bodySizeLimit: '6mb' } },
  // The container image runs the standalone server; trace from the repo root so workspace packages are included.
  output: 'standalone',
  outputFileTracingRoot: join(import.meta.dirname, '..', '..'),
  // An invoice's PDF embeds these; they are read at run time, so tracing cannot see them (server/invoicePdf.ts).
  outputFileTracingIncludes: { '/ops/billing/**': ['./src/app/fonts/inter-*.ttf'] },
};

type Header = { key: string; value: string };

// Every powerful browser feature the app does not use.
const DENIED = ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'serial', 'bluetooth', 'display-capture'];

/**
 * The security headers that are the same on every request (AIV-P1-092, AIV-P1-400); the Content Security Policy has a
 * per-request nonce, so proxy.ts sets it. X-Frame-Options DENY stays beside its frame-ancestors for browsers that
 * ignore it.
 */
export function securityHeaders(phase: string): Header[] {
  const dev = phase === PHASE_DEVELOPMENT_SERVER;
  return [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: DENIED.map((feature) => `${feature}=()`).join(', ') },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
    // Not in dev: it is served over http, and browsers would pin http://localhost to https for a year.
    // shortcut: no `preload` until the custom domain exists (the owner's step).
    ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
  ];
}

/** Every page's headers, then the paths that need another value: a later match wins. */
export const headerRules = (phase: string) => [
  { source: '/:path*', headers: securityHeaders(phase) },
  // Webmail loads these into an email from its own origin (the logo), and the email preview from a sandboxed frame.
  ...['/brand/:path*', '/l/logo/:path*'].map((source) => ({
    source,
    headers: [{ key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' }],
  })),
  // The connector's consent and the sign-in behind it may open as ChatGPT's or Claude's popup, which needs its opener.
  // shortcut: exempt until each client's flow is tried with `same-origin` on dev.
  // `/dev/mcp-widgets` is the development-only harness, whose test opens another origin's window that writes to it.
  ...['/oauth/:path*', '/sign-in', '/signup/:path*', '/api/auth/:path*', '/dev/mcp-widgets'].map((source) => ({
    source,
    headers: [{ key: 'Cross-Origin-Opener-Policy', value: 'unsafe-none' }],
  })),
];

// `page.dev.tsx` routes (the /dev/gallery component gallery) exist only under `next dev`: a build never sees them, so
// none of their code or demo text reaches a production bundle.
export default (phase: string): NextConfig => {
  const withHeaders: NextConfig = {
    ...config,
    headers: async () => headerRules(phase),
    // The catalogue became master data: old bookmarks still work.
    redirects: async () => [
      { source: '/ops/catalogue/:path*', destination: '/ops/master-data/:path*', permanent: true },
    ],
  };
  return phase === PHASE_DEVELOPMENT_SERVER
    ? { ...withHeaders, pageExtensions: ['dev.tsx', 'tsx', 'ts', 'jsx', 'js'] }
    : withHeaders;
};
