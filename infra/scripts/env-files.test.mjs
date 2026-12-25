// node --test infra/scripts (pr.yml), AIV-P1-130: infra/env/<env>.env.example lists the settings each app reads in that
// environment, names only (AGENTS.md 1.11). Every name must be one the apps read, every name a schema requires must be
// there, and the list must be what the Bicep modules set. A source check: the schemas are read as text, not imported
// (apps/web/src/server/env.ts needs the built workspace).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/** The keys of the `z.object({ ... })` that follows `anchor`, and which of them have no `.optional()` or `.default(`. */
function schema(path, anchor) {
  const body = read(path)
    .split(anchor)[1]
    ?.match(/^\s*\.object\(\{\n([\s\S]*?)\n {2}\}\)/)?.[1];
  assert.ok(body, `${path}: no z.object after "${anchor}"`);
  const entries = new Map();
  let key;
  for (const line of body.split('\n')) {
    key = line.match(/^ {4}([A-Z][A-Z0-9_]*):/)?.[1] ?? key;
    if (key && !line.trim().startsWith('//')) entries.set(key, (entries.get(key) ?? '') + line);
  }
  const required = [...entries].filter(([, text]) => !/\.optional\(\)|\.default\(/.test(text)).map(([name]) => name);
  return { names: new Set(entries.keys()), required };
}

const web = schema('apps/web/src/server/env.ts', 'const webEnvSchema = z');
const worker = schema('apps/backend/worker/src/main.ts', 'const env = z');

// Settings the apps read outside the two zod schemas, each with the source file that reads it by this name.
const OUTSIDE = {
  AZURE_CLIENT_ID: 'packages/db/src/entraToken.ts',
  OTEL_SERVICE_NAME: 'packages/observability/src/init.ts',
  TELEMETRY_SAMPLING_RATIO: 'packages/observability/src/init.ts',
  OTEL_RESOURCE_ATTRIBUTES: 'apps/backend/ai-service/src/ai_service/app.py',
  AZURE_OPENAI_RESOURCE_NAME: 'packages/ai/src/providers.ts',
  AI_SERVICE_URL: 'packages/ai/src/service.ts',
  AI_SERVICE_AUDIENCE: 'packages/ai/src/service.ts',
  AI_SERVICE_ALLOWED_CALLERS: 'apps/backend/ai-service/src/ai_service/app.py',
  AI_DEPLOYMENT: 'apps/backend/ai-service/src/ai_service/app.py',
  AZURE_TENANT_ID: 'apps/backend/ai-service/src/ai_service/app.py',
};

// shortcut: what the web schema's refinements require is code, not a key, so these two lists are kept by hand
// (env.ts: COMMIT_SHA and an https AUTH_URL outside local; sign-in and the delete-link keys in the pilot); import the
// schema instead once node can load apps/web without a build.
const DEPLOYED = ['COMMIT_SHA', 'AUTH_URL'];
const PILOT = [
  'AUTH_SECRET',
  'AUTH_ENTRA_TENANT_SUBDOMAIN',
  'AUTH_ENTRA_TENANT_ID',
  'AUTH_ENTRA_CLIENT_ID',
  'AUTH_ENTRA_CLIENT_SECRET',
  'DELETE_LINK_KEYS',
];

// Every setting the three modules put on a Container App.
const bicep = new Set(
  ['web', 'worker', 'ai-service'].flatMap((module) =>
    [...read(`infra/modules/${module}.bicep`).matchAll(/\{\s*name: '([A-Z][A-Z0-9_]*)'/g)].map((m) => m[1]),
  ),
);
// infra/pilot.bicepparam passes the GitHub App ids empty, so worker.bicep leaves its three settings out there.
const NOT_IN = { pilot: ['GITHUB_APP_ID', 'GITHUB_APP_INSTALLATION_ID', 'GITHUB_APP_PRIVATE_KEY'] };

/** The names in an env file; fails on any line that is not blank, a comment, or `NAME= # source`. */
function namesIn(env) {
  const names = [];
  read(`infra/env/${env}.env.example`)
    .split('\n')
    .forEach((line, i) => {
      if (line === '' || line.startsWith('#')) return;
      const name = line.match(/^([A-Z][A-Z0-9_]*)= # \S.*$/)?.[1];
      assert.ok(name, `${env}.env.example:${i + 1} is not a name with an empty value and a source comment`);
      assert.ok(!names.includes(name), `${env}.env.example:${i + 1} repeats ${name}`);
      names.push(name);
    });
  return names;
}

test('the schemas were found, with their required names', () => {
  assert.deepEqual(web.required, ['APP_ENV', 'DATABASE_URL']);
  assert.deepEqual(worker.required, [
    'DATABASE_URL',
    'RELAY_DATABASE_URL',
    'AZURE_SERVICE_BUS_NAMESPACE',
    'ACS_ENDPOINT',
    'EMAIL_SENDER',
    'NOTIFICATIONS_ENCRYPTION_KEY',
  ]);
  assert.ok(web.names.has('STATUS_URL') && worker.names.has('PILOT_MODE'), 'the last key of each schema');
  assert.ok(bicep.has('APP_ENV') && bicep.has('RELAY_CLIENT_ID') && bicep.has('AI_DEPLOYMENT'), 'the Bicep settings');
  for (const [name, path] of Object.entries(OUTSIDE)) assert.ok(read(path).includes(name), `${path} reads ${name}`);
});

for (const env of ['dev', 'test', 'pilot']) {
  // SAFETY: mutation check: added a NOT_A_SETTING line to test.env.example -> this test failed; set APP_ENV=test in
  // test.env.example -> this test failed
  test(`${env}.env.example holds names only, each one read by an app`, () => {
    for (const name of namesIn(env))
      assert.ok(web.names.has(name) || worker.names.has(name) || name in OUTSIDE, `${name} is read by no app`);
  });

  // SAFETY: mutation check: deleted the RELAY_DATABASE_URL line from pilot.env.example -> this test failed
  test(`${env}.env.example has every required name and every setting Bicep sets`, () => {
    const names = namesIn(env);
    const expected = new Set([
      ...web.required,
      ...worker.required,
      ...DEPLOYED,
      ...(env === 'pilot' ? PILOT : []),
      ...bicep,
    ]);
    for (const name of NOT_IN[env] ?? []) expected.delete(name);
    assert.deepEqual(
      [...expected].filter((name) => !names.includes(name)),
      [],
      'missing',
    );
    assert.deepEqual(
      names.filter((name) => !bicep.has(name)),
      [],
      'set by no Bicep module',
    );
  });
}
