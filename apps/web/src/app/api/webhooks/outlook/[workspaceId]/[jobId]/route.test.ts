import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route.ts';

// AIV-P2-175 "route outline", with the check faked (the real one is the integration test). Synthetic values only.
const fake = vi.hoisted(() => ({ on: true, notified: vi.fn() }));
vi.mock('@/server/outlook', () => ({
  getOutlookNotifications: () => (fake.on ? { notified: fake.notified } : null),
}));

const WORKSPACE = '0190d4a2-0000-7000-8000-000000000001';
const JOB = '0190d4a2-0000-7000-8000-000000000002';
const post = (body: string, query = '', jobId = JOB) =>
  POST(
    new Request(`https://app.credalent.example/api/webhooks/outlook/${WORKSPACE}/${jobId}${query}`, {
      method: 'POST',
      body,
    }),
    { params: Promise.resolve({ workspaceId: WORKSPACE, jobId }) },
  );
const notice = JSON.stringify({ value: [{ clientState: 'secret', resource: 'Users/x/Messages/y' }] });

beforeEach(() => {
  fake.on = true;
  fake.notified.mockReset().mockResolvedValue('accepted');
});

describe('the Outlook webhook', () => {
  it('answers the validation request with the token as plain text, and queues nothing', async () => {
    const response = await post('', `?validationToken=${encodeURIComponent('<b>token 1</b>')}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<b>token 1</b>');
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(fake.notified).not.toHaveBeenCalled();
  });

  it('passes only the ids and the client states on', async () => {
    expect((await post(notice)).status).toBe(202);
    expect(fake.notified).toHaveBeenCalledWith(WORKSPACE, JOB, ['secret']);
  });

  it('a wrong secret is refused', async () => {
    fake.notified.mockResolvedValue('refused');
    expect((await post(notice)).status).toBe(401);
  });

  it.each([['not json'], [JSON.stringify({ value: [{}] })], [JSON.stringify({})]])('refuses %s', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(fake.notified).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: read with `request.text()` instead of `readBody` -> this test failed
  it('stops reading a streamed body with no declared length at the cap', async () => {
    const cancel = vi.fn();
    let sent = 0;
    // Ends at 1 MiB, so a handler that reads it all answers rather than hangs.
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) =>
        ++sent > 16 ? controller.close() : controller.enqueue(new Uint8Array(64 * 1024).fill(120)),
      cancel,
    });
    const request = new Request(`https://app.credalent.example/api/webhooks/outlook/${WORKSPACE}/${JOB}`, {
      method: 'POST',
      body,
      duplex: 'half',
    } as RequestInit);
    expect(request.headers.has('content-length')).toBe(false);
    const response = await POST(request, { params: Promise.resolve({ workspaceId: WORKSPACE, jobId: JOB }) });
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalled();
    expect(fake.notified).not.toHaveBeenCalled();
  });

  it('refuses a huge body and a made-up job id, and is absent while the feature is off', async () => {
    expect((await post('x'.repeat(300 * 1024))).status).toBe(413);
    expect((await post(notice, '', 'nope')).status).toBe(404);
    fake.on = false;
    expect((await post(notice)).status).toBe(404);
    expect(fake.notified).not.toHaveBeenCalled();
  });
});
