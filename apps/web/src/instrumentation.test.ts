import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestError, register } from './instrumentation';

const { initTelemetry, registerPersonalDataKeys, logError } = vi.hoisted(() => ({
  logError: vi.fn(),
  initTelemetry: vi.fn(),
  registerPersonalDataKeys: vi.fn(),
}));
vi.mock('@credalent/observability/init', () => ({ initTelemetry }));
vi.mock('@credalent/observability', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@credalent/observability')>()),
  registerPersonalDataKeys,
  log: { error: logError },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('server start-up (instrumentation register)', () => {
  it('exits with code 1 and logs only the names of missing variables', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('APP_ENV', 'dev');
    vi.stubEnv('COMMIT_SHA', 'value-that-must-not-be-logged');
    vi.stubEnv('DATABASE_URL', undefined);
    vi.stubEnv('AUTH_URL', 'https://app.credalent.example');
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    await register();

    expect(exit).toHaveBeenCalledWith(1);
    expect(log).toHaveBeenCalledWith('Invalid configuration, missing or invalid: DATABASE_URL');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/value-that-must-not-be-logged/);
    expect(initTelemetry).not.toHaveBeenCalled();
  });

  // AIV-P0-018: Container Apps fills the connection string from Key Vault; locally it is unset and telemetry stays off.
  it('starts telemetry for the web service with the configured connection string', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', 'postgres://aivera_app@localhost:5440/aivera');
    vi.stubEnv('APPLICATIONINSIGHTS_CONNECTION_STRING', 'InstrumentationKey=00000000-0000-0000-0000-000000000000');

    await register();

    expect(initTelemetry).toHaveBeenCalledWith('web', 'InstrumentationKey=00000000-0000-0000-0000-000000000000');
    expect(registerPersonalDataKeys).toHaveBeenCalledWith(expect.arrayContaining(['displayName', 'emails', 'phones']));
  });
});

describe('an uncaught request error (onRequestError)', () => {
  // Scenario: an uncaught action error does not print its message (AIV-P1-401).
  // SAFETY: mutation check: logged err.message -> this test failed (Hana and her address were in the line)
  it('logs the type, digest, route kind and frames, and none of the message', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const err = Object.assign(new Error('Hana Candidate hana@example.com'), { digest: '4821' });
    err.stack = `Error: Hana Candidate hana@example.com\n    at saveNotes (/app/src/notes.ts:10:5)\n    at async run (/app/src/run.ts:3:1)`;

    await onRequestError(
      err,
      { path: '/app/candidates/c1?q=hana@example.com' },
      {
        routerKind: 'App Router',
        routePath: '/app/candidates/[candidateId]',
        routeType: 'action',
      },
    );

    expect(logError).toHaveBeenCalledOnce();
    const line = JSON.stringify(logError.mock.calls[0]);
    expect(line).not.toMatch(/Hana|hana|example\.com|q=/);
    expect(logError.mock.calls[0]?.[0]).toMatchObject({
      'err.type': 'Error',
      'credalent.error.digest': '4821',
      'credalent.error.kind': 'action',
      'credalent.error.route': '/app/candidates/[candidateId]',
      'err.stack': expect.stringContaining('at saveNotes'),
    });
  });

  // AIV-P1-454. SAFETY: mutation check: the stack split with no cut by the message -> this test failed (Acme Corp was in the line)
  it('logs no part of a message whose line looks like a stack frame', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const err = new Error('Worked\n  at Acme Corp (Dubai:2019:2021)');
    err.stack = `Error: ${err.message}\n    at saveNotes (/app/src/notes.ts:10:5)`;

    await onRequestError(err, {}, { routerKind: 'App Router', routePath: '/app', routeType: 'action' });

    expect(JSON.stringify(logError.mock.calls[0])).not.toMatch(/Acme|Dubai/);
    expect(logError.mock.calls[0]?.[0]).toMatchObject({ 'err.stack': '    at saveNotes (/app/src/notes.ts:10:5)' });
  });

  // The production bundle minifies an error's class name, so the PostgreSQL code is what tells a refused role from a lost connection.
  it('logs the PostgreSQL error code of a failed query, and nothing else from the error', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    await onRequestError(
      Object.assign(new Error('password=hunter2'), { code: '53300' }),
      {},
      { routerKind: 'App Router', routePath: '/app/inbox', routeType: 'render' },
    );
    expect(logError.mock.calls[0]?.[0]).toMatchObject({ 'db.code': '53300' });
    expect(JSON.stringify(logError.mock.calls[0])).not.toMatch(/hunter2/);
  });
});
