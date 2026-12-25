import { shutdownAzureMonitor } from '@azure/monitor-opentelemetry';
import { trace } from '@opentelemetry/api';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { initTelemetry } from './init.ts';
import { redactingSpanProcessor } from './redact.ts';

// The real distro: every span it records reaches our processor on the way to the exporter.
// SAFETY: mutation check: removed instrumentationOptions from init.ts -> this test failed (both probes' spans ended);
// removed the require of node:http after useAzureMonitor -> this test failed (no `GET` server span, probes recorded)
it('records nothing for a probe request or the spans inside it, and still records other requests (AIV-P1-261)', async () => {
  const ended = vi.spyOn(redactingSpanProcessor, 'onEnd');
  // As in the built web app: `http` is loaded before telemetry starts.
  const http = createRequire(import.meta.url)('node:http') as typeof import('node:http');
  // Nothing listens on port 9: no telemetry leaves this test.
  initTelemetry('web', 'InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=https://127.0.0.1:9');
  // As Next does it: a server span of its own inside the HTTP one, then internal spans.
  const app = http.createServer((request, response) => {
    const tracer = trace.getTracer('next.js');
    tracer.startActiveSpan(`handle ${request.url}`, (handle) => {
      tracer.startActiveSpan(`load ${request.url}`, (load) => load.end());
      handle.end();
      response.end();
    });
  });
  await new Promise<void>((done) => app.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const spansOf = async (path: string) => {
    ended.mockClear();
    await (await fetch(`${url}${path}`)).text();
    await new Promise((done) => setImmediate(done));
    return ended.mock.calls.map(([span]) => span.name).toSorted();
  };

  expect(await spansOf('/api/ready')).toEqual([]);
  expect(await spansOf('/api/health?commit=abc1234')).toEqual([]);
  expect(await spansOf('/app/jobs')).toEqual(['GET', 'handle /app/jobs', 'load /app/jobs']);
  expect(await spansOf('/api/readyx')).toEqual(['GET', 'handle /api/readyx', 'load /api/readyx']);

  app.close();
  await shutdownAzureMonitor().catch(() => {}); // the flush to port 9 fails, as meant
}, 30_000);
