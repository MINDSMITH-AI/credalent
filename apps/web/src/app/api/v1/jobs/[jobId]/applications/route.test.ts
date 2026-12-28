import { FileError } from '@credalent/files';
import { IntakeError } from '@credalent/intake';
import { ForbiddenError, WorkspacePausedError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as route from './route';

// AIV-P2-172: the inbound call's own gate and answers, with the key store and intake faked. Key resolution, the workspace's
// status, the job, the channel, idempotency and the cap on PostgreSQL are tests/integration/src/channel-arrivals.test.ts
// and api-keys.test.ts. Synthetic values only.

const W1 = '0190d4a2-0000-7000-8000-000000000001';
const KEY = '0190d4a2-0000-7000-8000-000000000002';
const JOB = '0190d4a2-0000-7000-8000-000000000003';
const ARRIVAL = '0190d4a2-0000-7000-8000-000000000004';
const MB = 1024 * 1024;

const fake = vi.hoisted(() => ({
  resolve: vi.fn(),
  context: vi.fn(),
  receive: vi.fn(),
  log: vi.fn(),
}));
vi.mock('@credalent/observability', () => ({ log: { error: fake.log, warn: fake.log } }));
vi.mock('@credalent/db/with-workspace', () => ({
  withWorkspace: (_db: unknown, _workspaceId: string, work: (tx: unknown) => unknown) => work({}),
}));
vi.mock('@credalent/workspaces/composition', () => ({ channelContextAsSystem: fake.context }));
vi.mock('@/server/apiKeys', () => ({ getApiKeys: () => ({ resolve: fake.resolve }) }));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
// The plan has `api.access` here; the refusal is tests/integration/src/feature-guards.test.ts.
vi.mock('@/server/features', () => ({ linkedWorkspaceHas: async () => true }));
vi.mock('@/server/operator', () => ({ getAudit: () => ({}) }));
vi.mock('@/server/files', () => ({ getFiles: () => ({ files: {} }) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ receiveChannelArrival: fake.receive }) }));

beforeEach(() => {
  fake.resolve
    .mockReset()
    .mockImplementation(async (key: string) => (key === 'synthetic-key' ? { keyId: KEY, workspaceId: W1 } : null));
  fake.context.mockReset().mockResolvedValue({ workspaceId: W1, status: 'active' });
  fake.receive.mockReset().mockResolvedValue({ arrivalId: ARRIVAL, status: 'waiting', reason: null });
  fake.log.mockReset();
});

type Call = {
  authorization?: string | null;
  idempotencyKey?: string | null;
  files?: File[];
  jobId?: string;
  body?: BodyInit;
};
async function post({
  authorization = 'Bearer synthetic-key',
  idempotencyKey = 'a1',
  files = [new File(['%PDF-1.7 synthetic'], 'cv.pdf', { type: 'application/pdf' })],
  jobId = JOB,
  body,
}: Call = {}) {
  const form = new FormData();
  for (const file of files) form.append('file', file);
  const request = new Request(`https://app.credalent.example/api/v1/jobs/${jobId}/applications`, {
    method: 'POST',
    headers: {
      ...(authorization && { authorization }),
      ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
    },
    body: body ?? form,
    // Node's fetch needs it for a streamed body; the DOM type does not know it.
    duplex: 'half',
  } as RequestInit);
  const response = await route.POST(request, { params: Promise.resolve({ jobId }) });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

describe('POST /api/v1/jobs/{jobId}/applications', () => {
  it('answers 202 with an opaque id only, and files under the key, job and Idempotency-Key', async () => {
    const { status, body, headers } = await post();
    expect([status, body]).toEqual([202, { id: ARRIVAL }]);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(fake.receive).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      jobId: JOB,
      channel: 'api',
      externalId: `${KEY}:${JOB}:a1`,
      fileName: 'cv.pdf',
      data: new TextEncoder().encode('%PDF-1.7 synthetic'),
    });
  });

  it.each([
    ['no key', null],
    ['a revoked or unknown key', 'Bearer revoked-key'],
    ['another scheme', 'Basic synthetic-key'],
  ])('refuses %s with 401 and reads nothing', async (_, authorization) => {
    const { status, headers } = await post({ authorization });
    expect([status, headers.get('www-authenticate')]).toEqual([401, 'Bearer']);
    expect(fake.receive).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the fromEdge check in apiKeyEndpoint -> this test failed
  it('refuses a call that did not pass Front Door with 403, before the key is read (AIV-P1-402)', async () => {
    vi.stubEnv('FRONT_DOOR_ID', 'ours');
    const request = new Request('https://app.credalent.example/api/v1/jobs/x/applications', {
      method: 'POST',
      headers: { authorization: 'Bearer synthetic-key' },
    });
    const response = await route.POST(request, { params: Promise.resolve({ jobId: JOB }) });
    vi.unstubAllEnvs();
    expect(response.status).toBe(403);
    expect(fake.context).not.toHaveBeenCalled();
  });

  it.each([
    ['suspended', { status: 'suspended' }],
    ['not approved', { status: 'pending_approval' }],
    ['gone', null],
  ])('refuses the key of a workspace that is %s with 403, before the body is read', async (_, context) => {
    fake.context.mockResolvedValue(context);
    expect((await post()).status).toBe(403);
    expect(fake.receive).not.toHaveBeenCalled();
  });

  it.each<[ConstructorParameters<typeof IntakeError>[0], number]>([
    ['job_not_found', 404],
    ['channel_off', 409],
    ['job_closed', 409],
    ['idempotency_conflict', 409],
    ['file_too_large', 413],
    ['file_type', 415],
    ['file_empty', 422],
    ['file_rejected', 422],
    ['daily_limit', 429],
  ])('answers %s with %d and the code only', async (code, status) => {
    fake.receive.mockRejectedValue(new IntakeError(code));
    expect(await post()).toMatchObject({ status, body: { error: code } });
  });

  it.each<[string, Call, number]>([
    ['no Idempotency-Key', { idempotencyKey: null }, 422],
    ['no file', { files: [] }, 422],
    ['two files', { files: [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')] }, 422],
    ['a body that is not multipart', { body: 'cv.pdf' }, 422],
    ['a job id that is no id', { jobId: 'staff-backend-engineer' }, 404],
  ])('refuses %s and writes nothing', async (_, call, status) => {
    expect((await post(call)).status).toBe(status);
    expect(fake.receive).not.toHaveBeenCalled();
  });

  it.each([
    ['declares it', { 'content-length': String(11 * MB) }],
    ['declares nothing', {}],
  ])('refuses a body over the limit that %s with 413, without reading it all', async (_, headers) => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += MB;
        controller.enqueue(new Uint8Array(MB));
      },
    });
    const request = new Request(`https://app.credalent.example/api/v1/jobs/${JOB}/applications`, {
      method: 'POST',
      headers: { authorization: 'Bearer synthetic-key', 'idempotency-key': 'a1', ...headers },
      body: endless,
      duplex: 'half',
    } as RequestInit);
    const response = await route.POST(request, { params: Promise.resolve({ jobId: JOB }) });
    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(14 * MB);
    expect(fake.receive).not.toHaveBeenCalled();
  });

  it('takes two at once and tells a third to send again, then takes it (the pool is small)', async () => {
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    fake.receive.mockImplementation(async () => {
      await held;
      return { arrivalId: ARRIVAL };
    });
    const first = [post(), post()];
    await vi.waitFor(() => expect(fake.receive).toHaveBeenCalledTimes(2));
    const third = await post().finally(release);
    expect([third.status, third.body, third.headers.get('retry-after')]).toEqual([429, { error: 'busy' }, '5']);
    expect((await Promise.all(first)).map((r) => r.status)).toEqual([202, 202]);
    expect((await post()).status).toBe(202);
  });

  it('reads only four bodies at once, so what is held in memory is bounded', async () => {
    const senders: ReadableStreamDefaultController<Uint8Array>[] = [];
    const slow = () => {
      const stream = new ReadableStream<Uint8Array>({ start: (controller) => void senders.push(controller) });
      const request = new Request(`https://app.credalent.example/api/v1/jobs/${JOB}/applications`, {
        method: 'POST',
        headers: { authorization: 'Bearer synthetic-key', 'idempotency-key': 'a1' },
        body: stream,
        duplex: 'half',
      } as RequestInit);
      return route.POST(request, { params: Promise.resolve({ jobId: JOB }) });
    };
    const held = [slow(), slow(), slow(), slow()];
    await vi.waitFor(() => expect(fake.context).toHaveBeenCalledTimes(4));
    await new Promise((resolve) => setImmediate(resolve));
    const fifth = await post();
    for (const sender of senders) sender.close();
    expect((await Promise.all(held)).map((r) => r.status)).toEqual([422, 422, 422, 422]);
    expect([fifth.status, fifth.body]).toEqual([429, { error: 'busy' }]);
    expect((await post()).status).toBe(202);
  });

  it('tells the sender when to try again after the daily limit', async () => {
    fake.receive.mockRejectedValue(new IntakeError('daily_limit'));
    expect((await post()).headers.get('retry-after')).toBe('3600');
  });

  it('a suspension that lands during the upload is 403; a fault is 500 and logs its type only', async () => {
    fake.receive.mockRejectedValueOnce(new WorkspacePausedError('suspended'));
    expect((await post()).status).toBe(403);
    fake.receive.mockRejectedValueOnce(new ForbiddenError());
    expect((await post()).status).toBe(403);
    fake.receive.mockRejectedValueOnce(new FileError('limits.cv'));
    expect((await post()).status).toBe(500);
    expect(fake.log).toHaveBeenCalledExactlyOnceWith({ area: 'api', 'error.type': 'FileError' }, 'api request failed');
  });

  it('Scenario: No reading. The route has POST only, so Next answers anything else 405', () => {
    expect(Object.keys(route)).toEqual(['POST']);
  });
});
