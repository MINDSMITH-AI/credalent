// Runs once when the Next.js server starts: a misconfigured app stops here instead of serving errors (AIV-P0-007),
// then telemetry starts (AIV-P0-018; off without a connection string, as in local development and tests).
export async function register(): Promise<void> {
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return;
  const config = (await import('./server/checkEnvOnStart')).checkEnvOnStart();
  if (!config) return;
  // The modules' personal-data field names are redacted in logs and telemetry even where the allowlist would keep them.
  const { registerPersonalDataKeys } = await import('@credalent/observability');
  registerPersonalDataKeys((await import('@credalent/candidates')).PERSONAL_DATA_FIELDS);
  registerPersonalDataKeys((await import('@credalent/intake')).PERSONAL_DATA_FIELDS);
  registerPersonalDataKeys((await import('@credalent/candidate-accounts')).PERSONAL_DATA_FIELDS);
  (await import('@credalent/observability/init')).initTelemetry('web', config.APPLICATIONINSIGHTS_CONNECTION_STRING);
}

type RequestErrorContext = { routerKind: string; routePath: string; routeType: string };

// The kinds Next reports; anything else is logged as "unknown" rather than trusted as a value.
const ROUTE_TYPES = new Set(['render', 'route', 'action', 'proxy']);
const FRAME = /^\s+at [\w$.<>\s[\]]+ \(?[^\s)]*:\d+:\d+\)?$/;

/**
 * AIV-P1-401 (Z-15): one structured line for an uncaught request error, with its type, digest, route template and top
 * stack frames. `err.message` is never logged: a server action's error can carry prompt or candidate text (AGENTS 1.2);
 * it is read only to cut it out of the stack, where one of its lines can look like a frame (AIV-P1-454).
 * shortcut: Next still prints the error itself through console.error in production; silencing that needs console
 * interception, add it when the worker and web share one logger setup.
 */
export async function onRequestError(err: unknown, _request: unknown, context: RequestErrorContext): Promise<void> {
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return;
  const error = err as { name?: unknown; digest?: unknown; stack?: unknown; message?: unknown };
  const { dbFields, log, stackFrames } = await import('@credalent/observability');
  const frames = (typeof error.stack === 'string' ? stackFrames(error.stack, error.message).split('\n') : [])
    .filter((l) => FRAME.test(l))
    .slice(0, 5);
  log.error(
    {
      area: 'request',
      'err.type': typeof error.name === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(error.name) ? error.name : 'Error',
      'err.stack': frames.join('\n'),
      ...dbFields(err),
      'credalent.error.digest':
        typeof error.digest === 'string' && /^[A-Za-z0-9]{1,32}$/.test(error.digest) ? error.digest : 'none',
      'credalent.error.kind': ROUTE_TYPES.has(context.routeType) ? context.routeType : 'unknown',
      // The route template (`/app/jobs/[jobId]`), never the path or query, which can carry ids and tokens.
      'credalent.error.route': /^[\w/[\]().@-]{1,200}$/.test(context.routePath) ? context.routePath : 'unknown',
    },
    'request failed',
  );
}
