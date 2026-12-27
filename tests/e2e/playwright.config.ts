import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Not 3000: that is the owner's local preview. `next dev` because the gallery exists only when
// NODE_ENV=development.
const port = 3200;
// A second app with recruiter sign-in but no candidate sign-in settings, as on Azure dev today (AIV-P0-011), and no
// operator list (AIV-P2-035): the unconfigured project's fail-closed checks.
export const unconfiguredPort = 3201;
// AIV-P2-094: a third app as the pilot runs it, PILOT_MODE=on (the default): the candidate site is closed.
const pilotPort = 3203;
const oidcPort = 3299;
const googlePort = 3298;
/** The main app's origin, the one Azurite's CORS rule lets upload (azurite.ts). */
export const mainOrigin = `http://localhost:${port}`;
/**
 * The main app's Blob storage (AIV-P1-214): Azurite's development account, from docker compose locally and the
 * `azurite` service container in CI. Port 10000 is one the SDK reads as path-style (account in the path).
 */
export const blobUrl = process.env['E2E_AZURE_STORAGE_BLOB_URL'] ?? 'http://127.0.0.1:10000/devstoreaccount1';
/** The dev server's database; specs that set up rows directly use it too. */
export const databaseUrl =
  process.env['E2E_DATABASE_URL'] ?? 'postgres://aivera_app:local_dev_only@localhost:5432/aivera';
const oidc = `http://localhost:${oidcPort}`;
const google = `http://localhost:${googlePort}`;
const ci = Boolean(process.env['CI']);
// Which apps this run opens (AIV-P1-729): a run that names projects or spec files starts and warms only theirs. The
// pull request smoke run names files and no project (e2e.yml), so it no longer pays for three dev servers.
const asked = process.argv.flatMap((arg) => (arg.startsWith('--project=') ? [arg.slice('--project='.length)] : []));
const files = process.argv.filter((arg) => arg.endsWith('.spec.ts'));
const runs = (project: string, own: RegExp) =>
  asked.length > 0 ? asked.includes(project) : files.length === 0 || files.some((file) => own.test(file));
// The four projects after the lanes run in order only through their `dependencies`. A run with --no-deps (the pull
// request smoke run) that picks one of their specs has no such order, so it keeps one worker: with two, the spec that
// publishes master data ran beside a spec that reads it (run 51603688044).
const chained = /\.(?:unconfigured|pilot)\.spec\.ts$|(?:apply-link|ops-moderation|ops-catalogue-publish)\.spec\.ts$/;
const unordered =
  process.argv.includes('--no-deps') && (files.length === 0 || files.some((file) => chained.test(file)));
export const opens = {
  // Every project but pilot-mode's own.
  main:
    asked.length > 0
      ? asked.some((name) => name !== 'pilot-mode')
      : !files.length || !files.every((file) => file.endsWith('.pilot.spec.ts')),
  // Its own specs, and the one main-app spec that opens the email-off app.
  unconfigured:
    runs('unconfigured', /\.unconfigured\.spec\.ts$|add-from-candidates\.spec\.ts$/) ||
    (asked.includes('gallery') &&
      (!files.length || files.some((file) => file.endsWith('add-from-candidates.spec.ts')))),
  pilot: runs('pilot-mode', /\.pilot\.spec\.ts$/),
};
/** Test-only session secret for the mocked provider; it opens nothing anywhere else. sign-in.spec.ts reads tokens with it. */
export const e2eAuthSecret = 'e2e-only-not-a-secret-e2e-only-not-a-secret';
// Test-only values for the mocked provider; they open nothing anywhere else.
const recruiterAuth = {
  AUTH_SECRET: e2eAuthSecret,
  AUTH_ENTRA_ISSUER: oidc,
  AUTH_ENTRA_CLIENT_ID: 'credalent-e2e',
  AUTH_ENTRA_CLIENT_SECRET: 'e2e-only',
};

/**
 * The specs that read or write what the seed made (the seeded workspaces and people of seed.ts) or a platform-wide
 * list (the public jobs, the operator console, plans and features): they run one at a time, in the "shared" project.
 * Every other spec works only in a workspace it makes itself (`approvedWorkspace`), so it runs beside them
 * (AGENTS.md 2.8, AIV-P1-729). A new spec that signs in as a seeded person goes here.
 */
const shared = [
  'access',
  'ai-feedback',
  'apply',
  'assistant',
  'candidate-jobs',
  'candidate-profile',
  'candidate-sign-in',
  'candidate-signup',
  'clients',
  'compare',
  'dark-sweep',
  'evidence-portal',
  'evidence-portal-questions',
  'evidence-request-facts',
  'evidence-request-questions',
  'evidence-request-send',
  'inbox',
  'interviews',
  'invite-members',
  'j5-candidate-journey',
  'job-description-upload',
  'job-draft',
  'job-header',
  'job-industry',
  'job-save',
  'legal-pages',
  'my-applications',
  'oauth',
  'ops',
  'ops-account-actions',
  'ops-ai-budget',
  'ops-approvals',
  'ops-audit',
  'ops-business',
  'ops-features',
  'ops-messages',
  'ops-plans',
  'ops-subscriptions',
  'ops-support',
  'ops-suspend',
  'people',
  'plan-locks',
  'ranking-export',
  'ranking-filters-url',
  'rubric-approval',
  'scorecard',
  'search',
  'second-factor',
  'seo',
  'sessions',
  'sign-in',
  'sign-out',
  'suggested-questions',
  'value-dashboard',
  'workspace-switcher',
].map((name) => `**/${name}.spec.ts`);

/**
 * The whole run in CI is two jobs, each with a runner and a database of its own (e2e.yml, AIV-P1-740): one is
 * `--project=gallery`, the other sets this and runs every other project.
 */
const noGallery = process.env['E2E_NO_GALLERY'] === '1';

export default defineConfig({
  testDir: 'src',
  // The synthetic cast's workspaces (AIV-P0-010).
  globalSetup: ['./azurite.ts', './seed.ts', './warm.ts'],
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  // A loaded CI runner can take over 5 s to answer a redirect (AIV-P1-573); a test must hold such a wait.
  timeout: ci ? 60_000 : 30_000,
  expect: { timeout: ci ? 30_000 : 5_000 },
  // The "shared" project's specs race on the seeded rows (AIV-P5-030), so they keep one worker and run in order, beside
  // the specs that make their own workspace: that is what lets a run use two workers or more (AIV-P1-729). Locally
  // Playwright's default (half the cores) applies. CI runs one worker unless E2E_WORKERS says more: two workers were
  // killed for memory on the 10 GB runner VM (run 51548860406), and passed twice on a 32 GB Mac in 17.9 minutes.
  // The full run is pinned to one in e2e.yml: two were killed on GitHub's runner too (run 51873832897, AIV-P1-740).
  ...(unordered ? { workers: 1 } : ci && { workers: Number(process.env['E2E_WORKERS'] ?? 1) }),
  reporter: ci
    ? [['github'], ['html', { open: 'never' }], ['json', { outputFile: 'timings/report.json' }]]
    : [['list']],
  // The run's five slowest spec files over 30 s, as "Slow Test" warnings with their duration: the measured runs a
  // budget such as recruiter-journey.spec.ts's test.setTimeout is set from (AIV-P1-171).
  reportSlowTests: { max: 5, threshold: 30_000 },
  // The HTML report carries both, and CI uploads it when a test fails (AIV-P0-032).
  use: { baseURL: mainOrigin, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  // One run, one database (AIV-P1-729): "gallery" and "shared" side by side, then the four small projects in a chain.
  projects: [
    ...(noGallery
      ? []
      : [
          {
            name: 'gallery',
            testIgnore: [
              ...shared,
              /\.unconfigured\.spec\.ts$/,
              /\.pilot\.spec\.ts$/,
              /apply-link\.spec\.ts$/,
              /ops-moderation\.spec\.ts$/,
              /ops-catalogue-publish\.spec\.ts$/,
            ],
            use: { ...devices['Desktop Chrome'] },
          },
        ]),
    { name: 'shared', testMatch: shared, workers: 1, use: { ...devices['Desktop Chrome'] } },
    // After the two lanes, one project at a time on the same database, each waiting for the one before
    // (AIV-P1-729): the email-off app writes to the seeded workspace, the pilot-mode app reads it, publishing adds a
    // listing to the candidate site whose specs count its jobs (AIV-P1-015), and publishing a catalogue version is
    // permanent and every job reads the catalogue (AIV-P2-049). A failed project skips those after it: the run is
    // red either way, and `--project=<name> --no-deps` runs one alone.
    {
      name: 'unconfigured',
      testMatch: /\.unconfigured\.spec\.ts$/,
      dependencies: noGallery ? ['shared'] : ['gallery', 'shared'],
      workers: 1,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${unconfiguredPort}` },
    },
    // AIV-P2-094: the closed candidate site.
    {
      name: 'pilot-mode',
      testMatch: /\.pilot\.spec\.ts$/,
      dependencies: ['unconfigured'],
      workers: 1,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${pilotPort}` },
    },
    {
      name: 'publish',
      testMatch: [/apply-link\.spec\.ts$/, /ops-moderation\.spec\.ts$/],
      dependencies: ['pilot-mode'],
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'catalogue-publish',
      testMatch: /ops-catalogue-publish\.spec\.ts$/,
      dependencies: ['publish'],
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      // Stands in for the Entra External ID tenant (AIV-P0-009).
      command: `node mock-oidc.ts`,
      url: `${oidc}/.well-known/openid-configuration`,
      reuseExistingServer: false,
      env: { MOCK_OIDC_PORT: String(oidcPort) },
    },
    {
      // Stands in for Google (AIV-P0-928): its own issuer, which identity does not trust without email_verified true.
      command: `node mock-oidc.ts`,
      url: `${google}/.well-known/openid-configuration`,
      reuseExistingServer: false,
      env: { MOCK_OIDC_PORT: String(googlePort), MOCK_OIDC_SENDS_EMAIL_VERIFIED: '1' },
    },
    {
      command: `pnpm --filter web exec next dev --port ${port}`,
      url: `http://localhost:${port}/dev/gallery`,
      // Never reuse: a server on this port may belong to another worktree's code.
      reuseExistingServer: false,
      timeout: 180_000,
      // The server refuses to start without valid config (AIV-P0-007). Sign-in writes identity.user, so a migrated
      // database must be running (docker compose locally, a service container in CI).
      env: {
        APP_ENV: 'local',
        DATABASE_URL: databaseUrl,
        ...recruiterAuth,
        // The candidate app registration on the same mocked tenant (AIV-P0-011).
        AUTH_ENTRA_CANDIDATE_CLIENT_ID: 'credalent-e2e-candidate',
        AUTH_ENTRA_CANDIDATE_CLIENT_SECRET: 'e2e-only',
        // AIV-P1-399: the candidate side's own test-only session secret, so the sides never share one.
        CANDIDATE_AUTH_SECRET: 'e2e-only-candidate-not-a-secret-e2e-only',
        // "Continue with Google" straight to Google (AIV-P0-928), played by the second mocked provider; the unconfigured
        // app below has no Google settings, so it shows no Google button.
        AUTH_GOOGLE_ISSUER: google,
        AUTH_GOOGLE_CLIENT_ID: 'credalent-e2e-google',
        AUTH_GOOGLE_CLIENT_SECRET: 'e2e-only',
        // The synthetic operators (AIV-P2-035, personas.md), one in mixed case; the unconfigured app below has none.
        PLATFORM_OPERATOR_EMAILS: 'pia.platform@example.com,Theo.Platform@example.com',
        // AIV-P1-003: invitations queue their email (AIV-P0-017); a test-only key that seals nothing anywhere else.
        NOTIFICATIONS_ENCRYPTION_KEY: Buffer.from('e2e-only-not-a-secret-e2e-only!!').toString('base64'),
        // AIV-P1-408: the delete-data links' own key, version 1 (interview-invitation.spec.ts signs with it); the other
        // apps keep the fallback, as dev does until its secret is set.
        DELETE_LINK_KEYS: `1:${Buffer.from('e2e-only-delete-link-key-32byte!').toString('base64')}`,
        AUTH_URL: mainOrigin,
        // AIV-P2-111: GitHub sign-in on the upload page, played by the mocked provider (mock-oidc.ts).
        GITHUB_PROOF_CLIENT_ID: 'credalent-e2e-github',
        GITHUB_PROOF_CLIENT_SECRET: 'e2e-only',
        GITHUB_PROOF_MOCK_PORT: String(oidcPort),
        // AIV-P1-214: uploads land in Azurite and settle clean at once (no scan outside Azure, env.ts). The main app
        // only: the unconfigured and pilot-mode apps keep no storage, so "no upload offered" stays covered.
        AZURE_STORAGE_EMULATOR: 'on',
        AZURE_STORAGE_BLOB_URL: blobUrl,
        MALWARE_SCANNING: 'off',
        // AIV-P1-224: the stand-in MCP client for oauth.spec.ts (server/oauth.ts TEST_CLIENT).
        OAUTH_TEST_CLIENT: 'on',
        // AIV-P1-165: sending on, for the specs of the send features (invitations, rubric emails, publishing); the
        // unconfigured app below keeps the pilot's default, off (the *.unconfigured specs).
        OUTBOUND: 'on',
        // AIV-P5-014: the website's "Tell us the role you need" writes here; the other apps have none, so no button.
        TEAM_INBOX: 'team@credalent.example',
        // AIV-P2-094: the candidate site open, for the J5 candidate specs; the pilot-mode app below has it closed.
        PILOT_MODE: 'off',
        // AIV-P1-008: the fake model answers "Draft competencies" from recorded fixtures, by description text.
        AI_PROVIDER: 'fake',
        AI_FAKE_FIXTURES: join(import.meta.dirname, 'ai-fixtures.json'),
      },
    },
    ...(opens.unconfigured
      ? [
          {
            // Its own build folder: `next dev` locks the folder, so two servers cannot share `.next`.
            command: `pnpm --filter web exec next dev --port ${unconfiguredPort}`,
            url: `http://localhost:${unconfiguredPort}/api/health`,
            reuseExistingServer: false,
            timeout: 180_000,
            env: {
              APP_ENV: 'local',
              DATABASE_URL: databaseUrl,
              NEXT_DIST_DIR: '.next-e2e-unconfigured',
              ...recruiterAuth,
              // The candidate site without candidate sign-in settings (apps/web/src/proxy.test.ts proves the redirect).
              PILOT_MODE: 'off',
              // AIV-P1-307: the key and public origin the pilot has, with OUTBOUND unset (off): the interview invitation's text
              // is made for the recruiter to copy, and queues nothing.
              NOTIFICATIONS_ENCRYPTION_KEY: Buffer.from('e2e-only-not-a-secret-e2e-only!!').toString('base64'),
              AUTH_URL: `http://localhost:${unconfiguredPort}`,
            },
          },
        ]
      : []),
    ...(opens.pilot
      ? [
          {
            // PILOT_MODE unset, so it is on, as on dev and the pilot: the default is what is tested.
            command: `pnpm --filter web exec next dev --port ${pilotPort}`,
            url: `http://localhost:${pilotPort}/api/health`,
            reuseExistingServer: false,
            timeout: 180_000,
            env: {
              APP_ENV: 'local',
              DATABASE_URL: databaseUrl,
              NEXT_DIST_DIR: '.next-e2e-pilot',
              ...recruiterAuth,
              // The candidate app registration stays set, so a 404 comes from pilot mode, not from missing settings.
              AUTH_ENTRA_CANDIDATE_CLIENT_ID: 'credalent-e2e-candidate',
              AUTH_ENTRA_CANDIDATE_CLIENT_SECRET: 'e2e-only',
              PLATFORM_OPERATOR_EMAILS: 'pia.platform@example.com,Theo.Platform@example.com',
              AI_PROVIDER: 'fake',
              AI_FAKE_FIXTURES: join(import.meta.dirname, 'ai-fixtures.json'),
            },
          },
        ]
      : []),
  ],
});
