import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
/** Its own session file: the real runs' .auth/recruiter.json is never overwritten. */
export const localAuthFile = '.auth/recruiter-local.json';

// AIV-P1-123: the deployed specs (deployed/*.deployed.spec.ts, *.stage.spec.ts) against a local app seeded with
// tools/seed, so a stale locator is found in minutes, not in a release run. Entra is replaced by the mocked tenant and the
// model by the fake provider's recorded answers, so only what needs a real model or Entra is not covered. Run it with
// `sh tests/e2e/deployed-local.sh` (docs/runbooks/pilot-gate-run.md); not part of CI.
const port = 3210;
const oidcPort = 3290;
const origin = `http://localhost:${port}`;
const databaseUrl = process.env['E2E_DATABASE_URL'] ?? 'postgres://aivera_app:local_dev_only@localhost:5460/aivera';
const blobUrl = process.env['E2E_AZURE_STORAGE_BLOB_URL'] ?? 'http://127.0.0.1:10160/devstoreaccount1';
process.env['E2E_AZURE_STORAGE_BLOB_URL'] = blobUrl;

const signedIn = { baseURL: origin, storageState: localAuthFile, ...devices['Desktop Chrome'] } as const;

export default defineConfig({
  testDir: '.',
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  projects: [
    {
      name: 'sign-in',
      testMatch: /local-deployed\.setup\.ts$/,
      use: { baseURL: origin, ...devices['Desktop Chrome'] },
    },
    { name: 'journeys', testMatch: /deployed\/.*\.deployed\.spec\.ts$/, dependencies: ['sign-in'], use: signedIn },
    { name: 'stage', testMatch: /deployed\/.*\.stage\.spec\.ts$/, dependencies: ['sign-in'], use: signedIn },
  ],
  webServer: [
    {
      command: 'node mock-oidc.ts',
      url: `http://localhost:${oidcPort}/.well-known/openid-configuration`,
      reuseExistingServer: false,
      env: { MOCK_OIDC_PORT: String(oidcPort) },
    },
    {
      command: `${process.env['PNPM'] ?? 'npx -y pnpm@11.9.0'} --filter web exec next dev --port ${port}`,
      url: `${origin}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        APP_ENV: 'local',
        DATABASE_URL: databaseUrl,
        AUTH_SECRET: 'e2e-only-not-a-secret-e2e-only-not-a-secret',
        AUTH_ENTRA_ISSUER: `http://localhost:${oidcPort}`,
        AUTH_ENTRA_CLIENT_ID: 'credalent-e2e',
        AUTH_ENTRA_CLIENT_SECRET: 'e2e-only',
        AUTH_URL: origin,
        NEXT_DIST_DIR: '.next-e2e-deployed-local',
        NOTIFICATIONS_ENCRYPTION_KEY: Buffer.from('e2e-only-not-a-secret-e2e-only!!').toString('base64'),
        AZURE_STORAGE_EMULATOR: 'on',
        AZURE_STORAGE_BLOB_URL: blobUrl,
        MALWARE_SCANNING: 'off',
        PILOT_MODE: 'off',
        AI_PROVIDER: 'fake',
        AI_FAKE_FIXTURES: join(import.meta.dirname, 'ai-fixtures.json'),
      },
    },
  ],
});
