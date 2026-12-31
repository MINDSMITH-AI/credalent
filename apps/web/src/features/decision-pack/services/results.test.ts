import { PackError } from '@credalent/decisions';
import { resultsText } from '@credalent/notifications';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { copyResults, previewResults, sendResults } from './results.ts';

// AIV-P1-306: preview, "Send email" and "Copy report". The decisions module, the pack read and the queue are replaced;
// their checks and the two concurrent confirms are proven against PostgreSQL in tests/integration/src/pack-results.test.ts.
// Synthetic cast and ids only.
const id = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [JOB, PACK] = [id(1), id(2)];
const fake = vi.hoisted(() => ({
  pack: vi.fn(),
  checkResults: vi.fn(),
  emailResults: vi.fn(),
  exportResults: vi.fn(),
  hasQueued: vi.fn(),
  queueEmail: vi.fn(),
  previewEmail: vi.fn(),
  outbound: true,
  timeZone: 'Asia/Dubai',
  logged: [] as unknown[],
}));
vi.mock('@/server/decisions', () => ({
  getDecisions: () => ({
    checkResults: fake.checkResults,
    emailResults: fake.emailResults,
    exportResults: fake.exportResults,
  }),
}));
vi.mock('@/server/workspace', () => ({
  workspaceTimeZone: async () => fake.timeZone,
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => ({ value: await fn({ tx: 'tx', workspaceId: 'w1' }) }),
}));
const sender = {
  name: 'Ayesha Perera',
  shortName: 'Ayesha',
  email: 'ayesha@example.com',
  workspace: 'Meridian Talent',
};
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    fake.outbound ? { notifications: { hasQueued: fake.hasQueued, queueEmail: fake.queueEmail } } : null,
  getEmailPreview: () => ({ previewEmail: fake.previewEmail, origin: 'https://credalent.example' }),
  senderFor: async () => sender,
}));
vi.mock('@credalent/observability', () => ({
  log: {
    info: (...args: unknown[]) => fake.logged.push(args),
    error: (...args: unknown[]) => fake.logged.push(args),
  },
}));
vi.mock('./loadPack.ts', () => ({ resultsIn: fake.pack }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const quote = { itemId: id(20), label: 'llm-eval-harness', quote: 'authored 412 of 460 commits', claim: false };
const pack = (backedScore = 75) => ({
  job: 'Senior AI Engineer',
  nextRound: { n: 2, name: null },
  decided: { by: 'Ayesha Perera', at: new Date('2026-12-07T08:00:00.000Z') },
  members: [
    {
      candidateId: id(10),
      name: 'Sara Al Qahtani',
      backedScore,
      upperBound: 100,
      added: null,
      now: null,
      decision: 'advance',
      scorecards: [],
      early: [],
      findings: [],
      countsInterviews: false,
      summary: {
        status: 'ready',
        summary: { strengths: [{ text: 'Built it.', citations: [quote] }], risks: [], round1: null },
      },
    },
  ],
});
const HASSAN = { name: 'Hassan Barakat', email: 'hassan.barakat@example.com' };
const LEAD = { name: 'Panel lead', email: 'panel.lead@example.com' };

async function previewed() {
  const preview = await previewResults({ jobId: JOB, packId: PACK });
  if (preview.status !== 'ready') throw new Error(preview.error);
  return preview;
}
const send = async (over: object = {}) => {
  const { digest, sendId } = await previewed();
  return sendResults({ jobId: JOB, packId: PACK, digest, sendId, recipients: [HASSAN, LEAD], ...over });
};

beforeEach(() => {
  vi.resetAllMocks();
  fake.outbound = true;
  fake.timeZone = 'Asia/Dubai';
  fake.logged.length = 0;
  fake.pack.mockImplementation(async () => pack());
  fake.hasQueued.mockResolvedValue(false);
  fake.queueEmail.mockResolvedValue({ messageId: 'm1' });
  fake.previewEmail.mockResolvedValue({
    subject: 'Interview results: Senior AI Engineer',
    html: '<html/>',
    text: 'text',
  });
  // As the module does: every recipient's email, then the audits.
  fake.emailResults.mockImplementation(async (_ctx, { recipients }, _content, queue) => {
    for (const r of recipients) await queue(r);
    return { queued: recipients.length };
  });
});

describe('previewResults', () => {
  // SAFETY: mutation check: queued the email from previewResults -> this test failed ("no email is queued")
  it('Scenario: Preview, confirm, send: the preview gives the report and a new send id, and queues nothing', async () => {
    const [one, two] = [await previewed(), await previewed()];
    expect(one.report.title).toBe('Interview results: Senior AI Engineer');
    expect(one.digest).toBe(two.digest);
    expect(one.sendId).not.toBe(two.sendId);
    // AIV-P1-551: the email itself, rendered from the same template and report, for the preview.
    expect(one.email?.subject).toBe('Interview results: Senior AI Engineer');
    expect(fake.previewEmail).toHaveBeenCalledWith(expect.anything(), 'pack-results', one.report, sender);
    expect(fake.queueEmail).not.toHaveBeenCalled();
    expect(fake.emailResults).not.toHaveBeenCalled();
    expect(fake.exportResults).not.toHaveBeenCalled();
  });

  // AIV-P1-449: 21:00 UTC on 10 December is already the 11th in Dubai, still the 10th in London.
  // SAFETY: mutation check: reportIn given the default zone again -> this test failed ("11 December 2026")
  it('dates the report by the workspace’s own day', async () => {
    fake.timeZone = 'Europe/London';
    fake.pack.mockImplementation(async () => ({
      ...pack(),
      decided: { by: 'Ayesha Perera', at: new Date('2026-12-10T21:00:00.000Z') },
    }));
    const report = JSON.stringify((await previewed()).report);
    expect(report).toContain('10 December 2026');
    expect(report).not.toContain('11 December');
  });

  it('checks the cited sources with the report, so a quote holding a phone number stops it', async () => {
    await previewed();
    expect(JSON.stringify(fake.checkResults.mock.calls[0]?.[2])).toContain('authored 412 of 460 commits');
  });

  it.each([
    ['pack_not_ready', 'notDecided'],
    ['raw_data_in_view', 'rawData'],
  ] as const)('Scenario Outline: Nothing is sent: %s reads as %s on every action', async (code, error) => {
    const { digest, sendId } = await previewed();
    fake.checkResults.mockRejectedValue(new PackError(code));
    const ids = { jobId: JOB, packId: PACK };
    const refused = { status: 'error', error };
    expect(await previewResults(ids)).toEqual(refused);
    expect(await sendResults({ ...ids, digest, sendId, recipients: [HASSAN] })).toEqual(refused);
    expect(await copyResults({ ...ids, digest })).toEqual(refused);
    expect(fake.queueEmail).not.toHaveBeenCalled();
    expect(fake.exportResults).not.toHaveBeenCalled();
  });
});

describe('sendResults', () => {
  it('queues one email per recipient with the previewed report, caused by the send id, with replies to the sender', async () => {
    const { report, digest, sendId } = await previewed();
    expect(await sendResults({ jobId: JOB, packId: PACK, digest, sendId, recipients: [HASSAN, LEAD] })).toEqual({
      status: 'sent',
    });
    expect(fake.queueEmail.mock.calls.map(([, input]) => input)).toEqual(
      [HASSAN, LEAD].map(({ email }) => ({
        template: 'pack-results',
        to: email,
        causedBy: sendId,
        sender,
        data: report,
      })),
    );
  });

  it('a repeated confirm of one send queues nothing for who already has it', async () => {
    fake.hasQueued.mockImplementation(async (_scope, _sendId, to) => to === HASSAN.email);
    expect(await send()).toEqual({ status: 'sent' });
    expect(fake.queueEmail.mock.calls.map(([, input]) => input.to)).toEqual([LEAD.email]);
  });

  // SAFETY: mutation check: removed the digest comparison -> this test failed (the changed report was sent)
  it('a score that changed after the preview sends and copies nothing', async () => {
    const { digest, sendId } = await previewed();
    fake.pack.mockResolvedValue(pack(81));
    const changed = { status: 'error', error: 'changed' };
    expect(await sendResults({ jobId: JOB, packId: PACK, digest, sendId, recipients: [HASSAN] })).toEqual(changed);
    expect(await copyResults({ jobId: JOB, packId: PACK, digest })).toEqual(changed);
    expect(fake.emailResults).not.toHaveBeenCalled();
    expect(fake.exportResults).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: audited the send with nothing queued instead of refusing it -> this test failed (`sent`)
  it('Scenario: Email is off in the pilot: the server refuses the send itself', async () => {
    fake.outbound = false;
    expect(await send()).toEqual({ status: 'error', error: 'failed' });
    expect(fake.emailResults).not.toHaveBeenCalled();
  });

  it('an address listed twice, or report text from the browser, sends nothing', async () => {
    const failed = { status: 'error', error: 'failed' };
    expect(await send({ recipients: [HASSAN, { ...LEAD, email: 'Hassan.Barakat@example.com' }] })).toEqual(failed);
    expect(await send({ report: { title: 'Written by the browser' } })).toEqual(failed);
    expect(fake.emailResults).not.toHaveBeenCalled();
  });

  it('Scenario Outline: Only the job recruiters and admins: anyone else gets the 403 page, an unknown pack the 404', async () => {
    const { digest, sendId } = await previewed();
    const ids = { jobId: JOB, packId: PACK };
    fake.checkResults.mockRejectedValue(new ForbiddenError());
    await expect(previewResults(ids)).rejects.toThrow('403');
    await expect(sendResults({ ...ids, digest, sendId, recipients: [HASSAN] })).rejects.toThrow('403');
    await expect(copyResults({ ...ids, digest })).rejects.toThrow('403');
    expect(fake.queueEmail).not.toHaveBeenCalled();
    fake.pack.mockResolvedValue('notFound');
    await expect(previewResults(ids)).rejects.toThrow('404');
  });

  // SAFETY: mutation check: logged the error itself in refused() -> this test failed (the name was in the log)
  it('logs no report text, name or address, when it is sent and when it fails', async () => {
    await send();
    fake.emailResults.mockRejectedValue(new Error('Sara Al Qahtani to hassan.barakat@example.com'));
    expect(await send()).toEqual({ status: 'error', error: 'failed' });
    expect(fake.logged).toEqual([
      [{ area: 'decisions', packId: PACK, count: 2 }, 'pack results emailed'],
      [{ area: 'decisions', 'error.type': 'Error' }, 'pack results email failed'],
    ]);
  });
});

describe('copyResults', () => {
  it('audits the copy first, then gives the same text as the email report', async () => {
    const { report, digest } = await previewed();
    expect(await copyResults({ jobId: JOB, packId: PACK, digest })).toEqual({
      status: 'copied',
      text: resultsText(report),
    });
    expect(fake.exportResults).toHaveBeenCalledOnce();
    fake.exportResults.mockRejectedValue(new Error('audit failed'));
    expect(await copyResults({ jobId: JOB, packId: PACK, digest })).toEqual({ status: 'error', error: 'failed' });
  });
});
