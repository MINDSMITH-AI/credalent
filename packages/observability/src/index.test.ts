import { context, trace } from '@opentelemetry/api';
import { logs } from '@opentelemetry/api-logs';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { annotateSpan, dbFields, log, withSpan } from './index.ts';

const spans = new InMemorySpanExporter();
const records = new InMemoryLogRecordExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }));
  logs.setGlobalLoggerProvider(
    new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: records })] }),
  );
});
afterAll(() => {
  trace.disable();
  logs.disable();
  context.disable();
});

describe('logger and spans share one correlation id', () => {
  // SAFETY: mutation check: removed redact(record) from the logger's write -> this test failed
  it('a log line inside a span carries its trace id, the workspace id, and no personal data', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await withSpan('action approveRubric', async () => {
      annotateSpan({ 'workspace.id': '0190d4a2-0000-7000-8000-000000000001' });
      log.info(
        { 'workspace.id': '0190d4a2-0000-7000-8000-000000000001', email: 'sara.candidate@example.test' },
        'rubric approved',
      );
    });
    const written = stdout.mock.calls.map(([chunk]) => String(chunk));
    stdout.mockRestore();

    const [span] = spans.getFinishedSpans();
    expect(span?.name).toBe('action approveRubric');
    expect(span?.attributes['workspace.id']).toBe('0190d4a2-0000-7000-8000-000000000001');

    const line = JSON.parse(written[0] ?? '') as Record<string, unknown>;
    expect(line).toMatchObject({
      msg: 'rubric approved',
      'workspace.id': '0190d4a2-0000-7000-8000-000000000001',
      trace_id: span?.spanContext().traceId,
    });
    expect(JSON.stringify(line)).not.toMatch(/example\.test/);

    const [record] = records.getFinishedLogRecords();
    expect(record?.spanContext?.traceId).toBe(span?.spanContext().traceId);
    expect(record?.severityText).toBe('info');
    expect(record?.severityNumber).toBe(9);
    expect(record?.attributes).toMatchObject({
      'workspace.id': '0190d4a2-0000-7000-8000-000000000001',
      email: '[redacted]',
    });
  });
});

const PERSONAL = /sara|example\.test|Al Qahtani/i;
function capture(write: () => void) {
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  write();
  const lines = stdout.mock.calls.map(([chunk]) => String(chunk));
  stdout.mockRestore();
  return lines.join('');
}

// A database error wraps the postgres error, whose enumerable `detail` repeats the bound values.
const dbError = () =>
  new Error('insert failed for sara.candidate@example.test', {
    cause: Object.assign(new Error('duplicate key'), { detail: 'Key (email)=(sara.candidate@example.test) exists.' }),
  });

describe('the logger never exports an error message or a formatted value', () => {
  // SAFETY: mutation check: removed the `first instanceof Error` branch of hooks.logMethod -> this test failed (msg held the message)
  it.each([
    ['log.error(err)', () => log.error(dbError())],
    ['log.error({ err }, template)', () => log.error({ err: dbError() }, 'insert failed')],
  ])('%s keeps the error type and stack frames only', (_call, write) => {
    const out = capture(write);
    expect(out).not.toMatch(PERSONAL);
    expect(JSON.parse(out)).toMatchObject({ err: { type: 'Error' } });
    expect(JSON.parse(out).err.stack).toMatch(/^\s+at /);
  });

  // SAFETY: mutation check: passed every argument through hooks.logMethod -> this test failed (the email was formatted into msg)
  it('printf-style arguments are dropped, so msg stays the template', () => {
    const out = capture(() => log.info('invited %s', 'sara.candidate@example.test'));
    expect(JSON.parse(out).msg).toBe('invited %s');
  });
});

// AIV-P1-552. As the driver throws it (and packages/db's DbQueryError renames it); synthetic cast only.
const chunkRefused = {
  code: '42501',
  constraint_name: 'chunk_owner_index',
  table_name: 'chunk',
  schema_name: 'search',
  routine: 'aclcheck_error',
  detail: 'Failing row contains (Sara Al Qahtani, sara.candidate@example.test).',
  hint: 'Ask Sara Al Qahtani',
  where: 'COPY chunk, line 1: "Sara Al Qahtani"',
  column_name: 'text',
  parameters: ['Sara Al Qahtani'],
  query: 'insert into search.chunk values ($1)',
};
const KEPT = {
  'db.code': '42501',
  'db.constraint': 'chunk_owner_index',
  'db.table': 'chunk',
  'db.schema': 'search',
  'db.routine': 'aclcheck_error',
};

describe('Scenario Outline: Only allowlisted database fields reach logs and telemetry', () => {
  // SAFETY: mutation check: added 'db.detail': e['detail'] to dbFields, unchecked, and 'db.detail' to the allowlist -> both tests failed
  // AIV-P1-454. SAFETY: mutation check: removed the errWithCause serializer -> this test failed (Acme Corp was in err.stack)
  it("a cause's message line that looks like a stack frame is not logged with the error", () => {
    const cause = new Error('Worked\n  at Acme Corp (Dubai:2019:2021)');
    const out = capture(() => log.warn({ err: new Error('insert failed', { cause }) }, 'message handler failed'));
    expect(out).not.toMatch(/Acme|Dubai/);
    expect((JSON.parse(out) as { err: { stack: string } }).err.stack).toMatch(/^\s+at /);
  });

  // AIV-P1-575: the first runs on dev and test logged "[redacted]" for both counts.
  it("the search orphan clean-up's counts are logged as numbers, and a bare `vectors` is still redacted", () => {
    const out = capture(() =>
      log.info(
        { 'credalent.search.orphan_workspaces': 4, 'credalent.search.orphan_vectors': 0, vectors: 7 },
        'removed',
      ),
    );
    expect(JSON.parse(out)).toMatchObject({
      'credalent.search.orphan_workspaces': 4,
      'credalent.search.orphan_vectors': 0,
      vectors: '[redacted]',
    });
  });

  it('a failed query keeps its code, constraint, table, schema and routine, and nothing else', () => {
    const error = Object.assign(new Error('refused for Sara Al Qahtani'), chunkRefused);
    expect(dbFields(error)).toEqual(KEPT);
    records.reset();
    const out = capture(() => log.warn({ err: error, ...dbFields(error) }, 'message handler failed'));
    const line = JSON.parse(out) as { err: Record<string, unknown> };
    expect(line).toMatchObject(KEPT);
    for (const field of ['message', 'detail', 'hint', 'where'] as const) expect(line.err[field]).toBe('[redacted]');
    const exported = JSON.stringify(
      records.getFinishedLogRecords().map(({ body, attributes }) => ({ body, attributes })),
    );
    expect(exported).toContain('"db.table":"chunk"');
    for (const written of [out, exported]) expect(written).not.toMatch(PERSONAL);
  });

  it('reads a DbQueryError, whose names drop the suffix', () => {
    expect(dbFields({ code: '23505', constraint: 'chunk_owner_index', table: 'chunk', schema: 'search' })).toEqual({
      'db.code': '23505',
      'db.constraint': 'chunk_owner_index',
      'db.table': 'chunk',
      'db.schema': 'search',
    });
  });

  // SAFETY: mutation check: removed the five-character pattern -> this test failed (an email-shaped code was kept)
  // SAFETY: mutation check: removed the name pattern -> this test failed (a table field holding a sentence was kept)
  it('refuses a code or a name that is not shaped like one', () => {
    expect(dbFields({ code: '53300' })).toEqual({ 'db.code': '53300' });
    expect(dbFields({ code: 'EPIPE' })).toEqual({ 'db.code': 'EPIPE' });
    expect(dbFields({ code: 'ECONNRESET', table: 'chunk' })).toEqual({});
    expect(dbFields({ code: 'a@example.com' })).toEqual({});
    expect(dbFields({ code: '42501', table_name: 'sara.candidate@example.test wrote this' })).toEqual({
      'db.code': '42501',
    });
    expect(dbFields(null)).toEqual({});
  });
});
