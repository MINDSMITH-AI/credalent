import { metrics, trace, type Attributes } from '@opentelemetry/api';
import { logs, type LogAttributes } from '@opentelemetry/api-logs';
import pino from 'pino';
import { redact } from './redact.ts';

// Logging and tracing for web and worker (AIV-P0-018). `initTelemetry` (`@credalent/observability/init`) turns export to
// Application Insights on; without it these are local-only (stdout) and the spans are no-ops.
//
// Outbox and worker traces (AIV-P0-014, AIV-P0-015, AIV-P1-165): the outbox row stores the W3C `traceparent` of the
// active span as the envelope's `correlationId` (`propagation.inject`). The relay starts its span with it as parent
// (`propagation.extract`); the worker handler starts a trace of its own for each message, with it as a span link, so a
// message's log lines share a trace id with no other message's and the action that caused it is one link away.
// The outbox half is built in packages/db (outbox.ts, relay.ts); the worker handler half in packages/db/src/consumer.ts.

export { LISTED, registerPersonalDataKeys, stackFrames, type ListedValue } from './redact.ts';

/**
 * What a failure log may say of a database error (AIV-P1-552): its SQLSTATE (`53300`, `42501`) and the names of the
 * constraint, table, schema and server routine, which are ours or PostgreSQL's. Spread it beside `err`. Never the error's
 * message, detail, hint, where or parameters: they can repeat a row's values. Empty without a SQLSTATE-shaped code; a
 * Node errno such as `EPIPE` has that shape and is kept, as it carries no value either. Reads the driver's error
 * (`table_name`) and packages/db's `DbQueryError` (`table`).
 */
export function dbFields(error: unknown): Record<string, string> {
  const e = (error ?? {}) as Record<string, unknown>;
  if (typeof e['code'] !== 'string' || !/^[0-9A-Z]{5}$/.test(e['code'])) return {};
  const names = {
    'db.constraint': e['constraint_name'] ?? e['constraint'],
    'db.table': e['table_name'] ?? e['table'],
    'db.schema': e['schema_name'] ?? e['schema'],
    'db.routine': e['routine'],
  };
  return {
    'db.code': e['code'],
    ...Object.fromEntries(
      Object.entries(names).filter((f): f is [string, string] => typeof f[1] === 'string' && /^\w{1,63}$/.test(f[1])),
    ),
  };
}

/**
 * The structured logger (AGENTS.md 3.13): message templates and ids only. Every line is redacted, written to stdout
 * with the active trace and span ids, and emitted to OpenTelemetry (a no-op until `initTelemetry`).
 */
export const log = pino(
  {
    timestamp: pino.stdTimeFunctions.isoTime,
    // A cause stays its own object: pino's default joins the messages and stacks of a chain, and a joined message can no
    // longer be cut out of the stack (AIV-P1-454).
    serializers: { err: pino.stdSerializers.errWithCause },
    hooks: {
      // `msg` must stay a fixed template: `log.error(err)` would copy the error's message into it, and printf-style
      // arguments (`log.info('for %s', email)`) would be formatted into it. An error goes under `err`, extras are dropped.
      // shortcut: a message built at run time (`log.info(`invited ${email}`)`) still passes; add a lint rule for a literal msg when the worker starts logging
      logMethod(args, method) {
        const [first] = args;
        if (first instanceof Error) return method.call(this, { err: first }, 'error');
        return method.apply(this, args.slice(0, typeof first === 'string' ? 1 : 2) as Parameters<typeof method>);
      },
    },
    mixin: () => {
      const span = trace.getActiveSpan()?.spanContext();
      return span ? { trace_id: span.traceId, span_id: span.spanId } : {};
    },
  },
  {
    write(line: string) {
      const record = JSON.parse(line) as Record<string, unknown>;
      redact(record);
      process.stdout.write(`${JSON.stringify(record)}\n`);
      // The OpenTelemetry record carries the trace context itself.
      const { level, msg, time: _time, trace_id: _trace, span_id: _span, ...attributes } = record;
      logs.getLogger('credalent').emit({
        // pino 10/20/30/40/50/60 -> OpenTelemetry TRACE 1, DEBUG 5, INFO 9, WARN 13, ERROR 17, FATAL 21.
        severityNumber: ((level as number) / 10) * 4 - 3,
        severityText: pino.levels.labels[level as number] ?? String(level),
        body: msg as string,
        attributes: attributes as LogAttributes,
      });
    },
  },
);

/**
 * Runs `fn` in a new active span. A thrown error is left to the request span Next.js or the worker records, so
 * `redirect()` and `forbidden()` (thrown by design) are not counted as failures here.
 */
export function withSpan<T>(name: string, fn: () => Promise<T>): Promise<T> {
  return trace.getTracer('credalent').startActiveSpan(name, async (span) => {
    try {
      return await fn();
    } finally {
      span.end();
    }
  });
}

/** Metrics instruments (a no-op until `initTelemetry`). Attributes are opaque ids, never personal data. */
export const meter = metrics.getMeter('credalent');

/** Adds opaque ids (`workspace.id`, never an email) to the active span. */
export const annotateSpan = (attributes: Attributes): void => void trace.getActiveSpan()?.setAttributes(attributes);
