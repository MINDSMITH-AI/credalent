import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '@credalent/db';
import { stepsOver, type Steps } from '@credalent/db/consumer';
import { LISTED } from '@credalent/observability';
import { EmailError, SENT_WHILE_PAUSED, TEMPLATES } from '../domain/email.ts';
import { EmailNotDeliveredV1 } from '../contracts/index.ts';
import {
  cancelScheduled,
  handOverRequestEmail,
  queueEmail,
  queueReminder,
  renderOnly,
  sendQueued,
  stillDue,
  type CancelPorts,
  type RecheckReads,
  type SendPorts,
  type MessageRow,
  type QueuePorts,
  type ReminderPorts,
  type SealedEmail,
} from './emails.ts';

// AIV-P1-040: which reminder is queued, and when none is. The SQL and the outbox are proven in
// tests/integration/src/evidence-follow-ups.test.ts. Synthetic cast only.
const replyTo = { name: 'Alex Recruiter', shortName: 'Alex', email: 'alex@example.com', workspace: 'Demo hiring' };
const body = (subject: string) => ({ subject, html: `<p>${subject}</p>`, text: subject });
const sealed: SealedEmail = {
  to: 'sara.al.qahtani@example.com',
  replyTo,
  ...body('request'),
  reminders: [body('one more'), body('last')],
};
const original: MessageRow = {
  id: 'm1',
  workspaceId: 'w1',
  template: 'evidence-request',
  recipientHash: 'hash',
  sealed: 'sealed',
  status: 'sent',
  causedBy: 'r1',
  createdAt: new Date('2026-11-10T09:00:00.000Z'),
};
const ctx = { tx: {} as Tx, workspaceId: 'w1' };

const ports = (row: MessageRow | undefined, open: SealedEmail = sealed) =>
  ({
    findRequestEmail: vi.fn(async () => row),
    open: () => open,
    seal: vi.fn((value: SealedEmail) => JSON.stringify(value)),
    insert: vi.fn(async () => undefined),
    publishQueued: vi.fn(async () => undefined),
    newId: () => 'm2',
    now: () => new Date('2026-11-12T09:00:00.000Z'),
  }) satisfies ReminderPorts;

describe('queueReminder', () => {
  it('queues the chosen reminder to the same recipient, caused by the same request', async () => {
    const p = ports(original);
    expect(await queueReminder(p, ctx, { causedBy: 'r1', last: true })).toEqual({ messageId: 'm2' });
    expect(p.seal).toHaveBeenCalledWith({ to: sealed.to, replyTo, ...body('last') });
    expect(p.insert).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ template: 'evidence-request-reminder', recipientHash: 'hash', causedBy: 'r1' }),
    );
    expect(p.publishQueued).toHaveBeenCalledOnce();
    await queueReminder(p, ctx, { causedBy: 'r1', last: false });
    expect(p.seal).toHaveBeenLastCalledWith({ to: sealed.to, replyTo, ...body('one more') });
  });

  it.each([
    ['no request email', undefined, sealed],
    ['a failed one', { ...original, status: 'failed' as const }, sealed],
    ['a bounced one', { ...original, status: 'bounced' as const }, sealed],
    ['a cancelled one (AIV-P1-268, "Undo send")', { ...original, status: 'cancelled' as const }, sealed],
    ['one queued before reminders were sealed with it', original, { ...sealed, reminders: undefined }],
  ])('queues nothing for %s', async (_case, row, open) => {
    const { reminders: _r, ...plain } = open;
    const p = ports(row, open.reminders ? open : plain);
    expect(await queueReminder(p, ctx, { causedBy: 'r1', last: false })).toBeNull();
    expect(p.insert).not.toHaveBeenCalled();
  });

  // AIV-P2-213: the interview was handed over, and the new interviewer has turned booking emails off, so the last one is
  // still the person's who left.
  // SAFETY: mutation check: removed the memberId comparison from queueReminder -> this test failed (his address was
  // reminded of an interview that is no longer his)
  it('a member’s reminder never goes to the address of the interviewer before them', async () => {
    const input = { causedBy: 'r1', last: false, template: 'interview-scheduled' as const };
    const p = ports({ ...original, template: 'interview-scheduled', memberId: 'olivia' });
    expect(await queueReminder(p, ctx, { ...input, userId: 'yara' })).toBeNull();
    expect(p.insert).not.toHaveBeenCalled();
    expect(await queueReminder(p, ctx, { ...input, userId: 'olivia' })).toEqual({ messageId: 'm2' });
  });
});

// AIV-P2-213: a request handed over. Its later reminders are the new holder's, in their words and to their address.
describe('handOverRequestEmail', () => {
  const yara = { name: 'Yara R', shortName: 'Yara', email: 'yara@example.com', workspace: 'Demo hiring' };
  const request = {
    jobTitle: 'Senior AI Engineer',
    message: 'Could you share the repository?',
    link: 'https://credalent.example/u/token',
    deleteUrl: 'https://credalent.example/l/delete/token',
  };
  const handedOver = async (open: SealedEmail, row: MessageRow | undefined = original) => {
    const reseal = vi.fn(async (_tx: Tx, _id: string, _sealed: string) => undefined);
    await handOverRequestEmail(
      {
        findRequestEmail: async () => row,
        open: () => open,
        seal: (value) => JSON.stringify(value),
        render: async (_template, data, sender) =>
          body(`${sender.name} ${'last' in data && data.last ? 'last' : 'more'}`),
        branding: async () => undefined,
        timeZone: async () => 'Asia/Dubai',
        reseal,
      },
      ctx,
      { causedBy: 'r1', sender: yara },
    );
    return reseal.mock.calls.map(([, id, value]) => ({ id, email: JSON.parse(value) as SealedEmail }))[0];
  };

  // SAFETY: mutation check: kept the sealed `replyTo` -> this test failed (the reply went to who left)
  // SAFETY: mutation check: kept the sealed `reminders` -> this test failed (they were signed by who left)
  it('replies go to the new holder and both reminders are written as theirs; the email itself is as it was sent', async () => {
    const after = await handedOver({ ...sealed, request });
    expect(after?.id).toBe('m1');
    expect(after?.email).toEqual({
      ...sealed,
      request,
      replyTo: yara,
      reminders: [body('Yara R more'), body('Yara R last')],
    });
  });

  it('one sealed before its data was kept changes the reply address only; with no email nothing happens', async () => {
    expect((await handedOver(sealed))?.email).toEqual({ ...sealed, replyTo: yara });
    const none = await handOverRequestEmail(
      { findRequestEmail: async () => undefined } as unknown as Parameters<typeof handOverRequestEmail>[0],
      ctx,
      { causedBy: 'r1', sender: yara },
    );
    expect(none).toBeUndefined();
  });
});

const queuePorts = (attachment: { name: string; contentType: string; content: string }) =>
  ({
    render: vi.fn(async () => ({ ...body('booked'), attachments: [attachment] })),
    branding: async () => ({ accent: 'ink', logoUrl: null }),
    timeZone: async () => 'Asia/Dubai',
    seal: vi.fn(() => 'sealed'),
    hash: () => 'hash',
    insert: vi.fn(async () => {}),
    publishQueued: vi.fn(async () => {}),
    newId: () => 'm3',
    now: () => new Date('2026-11-28T09:15:00Z'),
  }) as unknown as QueuePorts & { insert: ReturnType<typeof vi.fn>; seal: ReturnType<typeof vi.fn> };

// AIV-P2-091: only calendar attachments, 64 KB at most, are sealed; anything else is refused before a write.
// AIV-P1-268: a shortlist with an answer-by day seals its one reminder; the sweep queues it as `pack-reminder`.
describe('a shortlist reminder', () => {
  it('queues the sealed reminder of the pack-shared email, logged as pack-reminder', async () => {
    const p = ports({ ...original, template: 'pack-shared' }, { ...sealed, reminders: [body('answer due')] });
    expect(await queueReminder(p, ctx, { causedBy: 'r1', last: false, template: 'pack-shared' })).toEqual({
      messageId: 'm2',
    });
    expect(p.findRequestEmail).toHaveBeenCalledWith(ctx.tx, 'w1', 'r1', 'pack-shared');
    expect(p.seal).toHaveBeenCalledWith({ to: sealed.to, replyTo, ...body('answer due') });
    expect(p.insert).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ template: 'pack-reminder' }));
  });

  it('a shortlist sent with an answer-by day is queued not before its "Undo send" ends, with the reminder sealed', async () => {
    const render = vi.fn(async (template: string) => body(template));
    const branding = {
      name: 'Gulf Talent Partners',
      accent: 'teal',
      logoUrl: 'https://credalent.example/l/logo/token',
    };
    const p = {
      render,
      branding: vi.fn(async () => branding),
      timeZone: vi.fn(async () => 'Europe/London'),
      seal: vi.fn((value: SealedEmail) => JSON.stringify(value)),
      hash: () => 'hash',
      insert: vi.fn(async () => undefined),
      publishQueued: vi.fn(async () => undefined),
      newId: () => 'm4',
      now: () => new Date('2026-12-05T07:20:00.000Z'),
    } as unknown as QueuePorts & { seal: ReturnType<typeof vi.fn>; publishQueued: ReturnType<typeof vi.fn> };
    const notBefore = new Date('2026-12-05T07:20:30.000Z');
    await queueEmail(p, ctx, {
      template: 'pack-shared',
      to: 'huda@example.com',
      causedBy: '0190d4a2-0000-7000-9000-000000000068',
      sender: replyTo,
      notBefore,
      data: {
        jobTitle: 'QA Automation Engineer',
        count: 3,
        competencies: 11,
        expiresAt: new Date('2026-12-19T07:20:00.000Z'),
        link: 'https://credalent.example/share/token',
        answerBy: '2026-12-08',
      },
    });
    expect(render.mock.calls.map(([template]) => template)).toEqual(['pack-shared', 'pack-reminder']);
    // AIV-P2-078: the sending workspace's branding, read in its own transaction, on the email and its sealed reminder.
    expect(p.branding).toHaveBeenCalledWith(ctx);
    expect(render.mock.calls.map((call) => (call as unknown[])[3])).toEqual([branding, branding]);
    // AIV-P1-449: the email and the reminders sealed with it are rendered in the workspace's own zone.
    expect(p.timeZone).toHaveBeenCalledWith(ctx);
    expect(render.mock.calls.map((call) => (call as unknown[])[4])).toEqual(['Europe/London', 'Europe/London']);
    expect(p.seal).toHaveBeenCalledWith(expect.objectContaining({ reminders: [body('pack-reminder')] }));
    expect(p.publishQueued).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ id: 'm4' }), notBefore);
  });
});

// AIV-P2-078: Credalent's own emails show no workspace branding, so none is read (and no logo is fetched) for them.
it("queueEmail reads no branding for Credalent's own email", async () => {
  const p = {
    ...queuePorts({ name: 'x.ics', contentType: 'text/calendar', content: '' }),
    render: vi.fn(async () => body('approved')),
    branding: vi.fn(async () => undefined),
    timeZone: async () => 'Asia/Dubai',
  };
  await queueEmail(p, ctx, {
    template: 'workspace-approved',
    to: 'layla.haddad@example.com',
    causedBy: '0190d4a2-0000-7000-9000-000000000078',
    sender: replyTo,
    data: { link: 'https://credalent.example/app' },
  });
  expect(p.branding).not.toHaveBeenCalled();
  expect(p.render).toHaveBeenCalledWith('workspace-approved', expect.anything(), replyTo, undefined, 'Asia/Dubai');
});

describe('queueEmail with an attachment', () => {
  const ID = '0190d4a2-0000-7000-9000-000000000060';
  const input = {
    template: 'interview-scheduled' as const,
    to: 'hassan.barakat@example.com',
    causedBy: '0190d4a2-0000-7000-8000-0000000000c1',
    sender: replyTo,
    data: {
      interviewId: ID,
      jobTitle: 'Senior AI Engineer',
      round: 2,
      roundName: null,
      scheduledAt: new Date('2026-12-03T07:00:00Z'),
      bookedAt: new Date('2026-11-28T09:15:00Z'),
      link: `https://credalent.example/app/interviews/${ID}`,
      sequence: 0,
    },
  };
  it('seals a calendar file with the bodies', async () => {
    const ics = { name: 'interview.ics', contentType: 'text/calendar', content: 'BEGIN:VCALENDAR\r\n' };
    const p = queuePorts(ics);
    expect(await queueEmail(p, ctx, input)).toEqual({ messageId: 'm3' });
    expect(p.seal).toHaveBeenCalledWith(expect.objectContaining({ attachments: [ics] }));
  });

  // AIV-P2-008: the worker renders no email, so the booking email seals its overdue-scorecard reminder: the round, the
  // job, the time and the scorecard link, nothing of the candidate.
  it('seals the overdue-scorecard reminder, which the sweep queues as scorecard-overdue', async () => {
    const p = queuePorts({ name: 'interview.ics', contentType: 'text/calendar', content: 'BEGIN:VCALENDAR\r\n' });
    await queueEmail(p, ctx, input);
    expect(p.render).toHaveBeenLastCalledWith(
      'scorecard-overdue',
      { jobTitle: 'Senior AI Engineer', round: 2, scheduledAt: input.data.scheduledAt, link: input.data.link },
      replyTo,
      expect.anything(),
      'Asia/Dubai',
    );
    expect(p.seal).toHaveBeenCalledWith(expect.objectContaining({ reminders: [expect.anything()] }));
    const r = ports({ ...original, template: 'interview-scheduled' }, { ...sealed, reminders: [body('overdue')] });
    await queueReminder(r, ctx, { causedBy: 'r1', last: false, template: 'interview-scheduled' });
    expect(r.insert).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ template: 'scorecard-overdue' }));
    expect(r.seal).toHaveBeenCalledWith({ to: sealed.to, replyTo, ...body('overdue') });
  });

  it.each([
    ['a PDF', { name: 'cv.pdf', contentType: 'application/pdf', content: '%PDF-1.7' }],
    ['a file over 64 KB', { name: 'interview.ics', contentType: 'text/calendar', content: 'x'.repeat(64 * 1024 + 1) }],
  ])('refuses %s with "The template data is missing or invalid", writing nothing', async (_case, attachment) => {
    const p = queuePorts(attachment);
    const refused = queueEmail(p, ctx, input);
    await expect(refused).rejects.toThrow(EmailError);
    await expect(refused).rejects.toThrow('The template data is missing or invalid: attachments');
    expect(p.insert).not.toHaveBeenCalled();
  });
});

describe('the send log (AIV-P2-091)', () => {
  it('every template name is on the telemetry allowlist, so a send logs its template, not "[redacted]"', () => {
    expect(LISTED['notification.template'].toSorted()).toEqual(Object.keys(TEMPLATES).toSorted());
  });
});

// AIV-P1-170: an email ACS refuses for good is marked failed and reported, in the same transaction, with ids only.
const sendPorts = (accepted: boolean) =>
  ({
    find: async () => ({ ...original, status: 'queued' as const }),
    open: () => sealed,
    send: async () =>
      accepted ? { accepted: true as const, providerMessageId: 'acs-1' } : { accepted: false as const },
    mark: vi.fn(async () => undefined),
    logSent: vi.fn(),
    publishNotDelivered: vi.fn(async () => undefined),
    stillDue: async () => true,
    now: () => new Date('2026-11-12T09:00:00.000Z'),
  }) satisfies SendPorts;

describe('an email taken back (AIV-P1-268)', () => {
  it('a cancelled row is never sent', async () => {
    const send = vi.fn();
    await sendQueued(
      { ...sendPorts(true), find: async () => ({ ...original, status: 'cancelled' }), send },
      stepsOver(ctx.tx),
      'm1',
    );
    expect(send).not.toHaveBeenCalled();
  });
});

// A steps fake that counts the transactions open at any moment.
const counted = () => {
  const state = { open: 0 };
  const run = async <T>(work: (tx: Tx) => Promise<T>) => {
    state.open++;
    try {
      return await work(ctx.tx);
    } finally {
      state.open--;
    }
  };
  return { state, steps: { read: run, write: run } satisfies Steps };
};

describe('an email is sent outside a transaction (AIV-P1-422)', () => {
  // SAFETY: mutation check: called ports.send inside the claim step -> this test failed (a transaction was open)
  it('calls ACS with no transaction open, after moving the row to sending and before marking it sent', async () => {
    const { state, steps } = counted();
    const openDuringSend: number[] = [];
    const p = {
      ...sendPorts(true),
      send: vi.fn(async () => {
        openDuringSend.push(state.open);
        return { accepted: true as const, providerMessageId: 'acs-1' };
      }),
    };
    await sendQueued(p, steps, 'm1');
    expect(openDuringSend).toEqual([0]);
    expect(p.mark.mock.calls.map((c) => (c as unknown[])[2])).toEqual([
      { status: 'sending' },
      { status: 'sent', providerMessageId: 'acs-1', sentAt: new Date('2026-11-12T09:00:00.000Z') },
    ]);
  });

  it('puts the row back to queued when the send throws, so "Undo send" still finds it', async () => {
    const p = {
      ...sendPorts(true),
      send: async () => {
        throw new Error('ACS unavailable');
      },
    };
    await expect(sendQueued(p, counted().steps, 'm1')).rejects.toThrow('ACS unavailable');
    expect(p.mark.mock.calls.map((c) => (c as unknown[])[2])).toEqual([{ status: 'sending' }, { status: 'queued' }]);
  });
});

describe('an email that is not delivered', () => {
  it('a final refusal marks the row failed and publishes EmailNotDelivered.v1 in the same transaction', async () => {
    const p = sendPorts(false);
    await sendQueued(p, stepsOver(ctx.tx), 'm1');
    expect(p.mark).toHaveBeenCalledWith(ctx.tx, 'm1', { status: 'failed' }, ['sending']);
    expect(p.publishNotDelivered).toHaveBeenCalledExactlyOnceWith(
      ctx.tx,
      expect.objectContaining({ id: 'm1' }),
      'failed',
    );
  });

  it('an accepted email publishes nothing', async () => {
    const p = sendPorts(true);
    await sendQueued(p, stepsOver(ctx.tx), 'm1');
    expect(p.publishNotDelivered).not.toHaveBeenCalled();
  });

  const payload = {
    messageId: '0190d4a2-0000-7000-8000-0000000000e1',
    causedBy: '0190d4a2-0000-7000-8000-0000000000e2',
    template: 'evidence-request',
    status: 'bounced',
  };

  // SAFETY: mutation check: EmailNotDeliveredV1's payload made z.object (extra fields stripped, not refused) -> this test failed
  it.each([
    ['the recipient address', { to: 'sara.al.qahtani@example.com' }],
    ["the provider's diagnostic text", { detail: '550 5.1.1 mailbox unavailable' }],
    ['the subject', { subject: 'Evidence request for Senior AI Engineer' }],
  ])('the event refuses %s: opaque ids, the template and the status only', (_case, extra) => {
    expect(EmailNotDeliveredV1.payload.parse(payload)).toEqual(payload);
    expect(EmailNotDeliveredV1.payload.safeParse({ ...payload, ...extra }).success).toBe(false);
  });

  it('the event refuses an unknown template or status', () => {
    expect(EmailNotDeliveredV1.payload.safeParse({ ...payload, template: 'Hi Sara' }).success).toBe(false);
    expect(EmailNotDeliveredV1.payload.safeParse({ ...payload, status: 'sent' }).success).toBe(false);
  });
});

// AIV-P2-075: a scheduled send. Synthetic cast: Sara is advanced; Maria withdraws at 23:00.
const SARA = '0190d4a2-0000-7000-9000-0000000000a1';
const MARIA = '0190d4a2-0000-7000-9000-0000000000a2';
const JOB = '0190d4a2-0000-7000-9000-0000000000b1';
const SEND = '0190d4a2-0000-7000-9000-0000000000c1';
const scheduled = (candidateId: string, template: string): MessageRow => ({
  ...original,
  id: `m-${candidateId}`,
  template,
  status: 'queued',
  causedBy: SEND,
  sendAfter: new Date('2026-11-19T05:00:00.000Z'),
  candidateId,
  jobId: JOB,
});

const scheduledQueuePorts = () =>
  ({
    render: vi.fn(async (template: string) => body(template)),
    branding: vi.fn(async () => undefined),
    timeZone: async () => 'Asia/Dubai',
    seal: () => 'sealed',
    hash: () => 'hash',
    insert: vi.fn(async () => undefined),
    publishQueued: vi.fn(async () => undefined),
    newId: () => 'm5',
    now: () => new Date('2026-11-18T17:40:00.000Z'),
  }) satisfies QueuePorts;

describe('queueEmail with a send time and the application it is about', () => {
  const input = {
    template: 'application-received' as const,
    to: 'sara.al.qahtani@example.com',
    causedBy: SEND,
    sender: replyTo,
    data: {
      jobTitle: 'Senior AI Engineer',
      descriptor: 'Meridian Talent',
      competencies: 'six',
      receivedAt: new Date('2026-11-10T09:00:00.000Z'),
      link: 'https://credalent.example/candidates/me',
      deleteUrl: 'https://credalent.example/l/delete/token',
    },
  };

  it('stores the send time, candidate and job on the row and holds the event until then', async () => {
    const fake = scheduledQueuePorts();
    const notBefore = new Date('2026-11-19T05:00:00.000Z');
    await queueEmail(fake, ctx, { ...input, notBefore, candidateId: SARA, jobId: JOB });
    expect(fake.insert).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ status: 'queued', sendAfter: notBefore, candidateId: SARA, jobId: JOB }),
    );
    expect(fake.publishQueued).toHaveBeenCalledWith(ctx.tx, expect.objectContaining({ id: 'm5' }), notBefore);
  });

  it('refuses an application id that is not an opaque id, writing nothing', async () => {
    const fake = scheduledQueuePorts();
    await expect(queueEmail(fake, ctx, { ...input, candidateId: 'Sara Al Qahtani', jobId: JOB })).rejects.toEqual(
      new EmailError('invalid_data', ['candidateId']),
    );
    expect(fake.insert).not.toHaveBeenCalled();
  });
});

const reads = (
  over: Partial<{ decision: string | null; stage: string | null; person: boolean; jobStage: string | null }> = {},
) => {
  const facts = { decision: 'advance', stage: 'round2_shortlist', person: true, jobStage: 'decision', ...over };
  return {
    decision: vi.fn(async () => facts.decision),
    stage: vi.fn(async () => facts.stage),
    person: vi.fn(async () => facts.person),
    jobStage: vi.fn(async () => facts.jobStage),
    requestCandidate: vi.fn(async () => null),
    member: vi.fn(async () => true),
    records: vi.fn(async () => []),
    requestWaits: vi.fn(async () => true),
    requestAsks: vi.fn(async () => true),
    shareWaits: vi.fn(async () => true),
    supportAccessWaits: vi.fn(async () => true),
  } satisfies RecheckReads;
};

describe('stillDue: the send-time check (AIV-P2-075)', () => {
  it.each([
    ['the decision still recorded and the application standing', {}, true],
    ['the candidate withdrew', { stage: 'withdrawn' }, false],
    ['the application no longer exists', { stage: null }, false],
    ['the candidate was deleted', { person: false }, false],
    ['the recorded decision no longer the one announced', { decision: 'hold' }, false],
    ['no decision recorded', { decision: null }, false],
    // SAFETY: mutation check: removed the jobStage check from stillDue -> this case failed (the email was due)
    ['its job closed after it was held (AIV-P1-517)', { jobStage: 'closed' }, false],
  ])('an advance email with %s is due: %s', async (_case, over, due) => {
    expect(await stillDue(reads(over), ctx.tx, scheduled(SARA, 'decision-advance'))).toBe(due);
  });

  it('a not-advanced email needs the "do not advance" decision', async () => {
    const row = scheduled(MARIA, 'decision-not-advanced');
    expect(await stillDue(reads({ decision: 'do_not_advance', stage: 'not_advanced' }), ctx.tx, row)).toBe(true);
    expect(await stillDue(reads({ decision: 'advance', stage: 'not_advanced' }), ctx.tx, row)).toBe(false);
  });

  // SAFETY: mutation check: required an application for job-invitation too -> this test failed (never sent)
  it.each([
    ['no application yet', {}, true],
    ['an application already there', { stage: 'assessing' }, true],
    ['a withdrawn application', { stage: 'withdrawn' }, false],
    ['a removed application', { stage: 'removed' }, false],
    ['its job closed', { jobStage: 'closed' }, false],
    ['a deletion request', { person: false }, false],
  ])('a job invitation with %s is due: %s (AIV-P2-023)', async (_case, over, due) => {
    const row = scheduled(SARA, 'job-invitation');
    expect(await stillDue(reads({ stage: null, ...over }), ctx.tx, row)).toBe(due);
  });

  it('another email about an application needs only the application standing, not a decision', async () => {
    const r = reads({ decision: null, stage: 'assessing' });
    expect(await stillDue(r, ctx.tx, scheduled(SARA, 'application-received'))).toBe(true);
    expect(r.decision).not.toHaveBeenCalled();
  });

  it('a reminder is due only while its request still asks, whoever it names (AIV-P2-037)', async () => {
    const row: MessageRow = { ...original, status: 'queued', template: 'evidence-request-reminder' };
    expect(await stillDue(reads({}), ctx.tx, row)).toBe(true);
    const asked = reads({});
    asked.requestAsks.mockResolvedValue(false);
    expect(await stillDue(asked, ctx.tx, row)).toBe(false);
  });

  // SAFETY: mutation check: removed the pack-reminder line from stillDue -> this test failed (it was due)
  it('a shortlist reminder is due only while the shortlist waits on its client (AIV-P1-788)', async () => {
    const row: MessageRow = { ...original, status: 'queued', template: 'pack-reminder' };
    expect(await stillDue(reads({}), ctx.tx, row)).toBe(true);
    const decided = reads({});
    decided.shareWaits.mockResolvedValue(false);
    expect(await stillDue(decided, ctx.tx, row)).toBe(false);
    expect(decided.shareWaits).toHaveBeenCalledWith(ctx.tx, row.workspaceId, row.causedBy);
  });

  // Dropping one would hold mail a suspended customer is still owed; adding one sends from a suspended workspace.
  // SAFETY: mutation check: 'invoice' dropped from SENT_WHILE_PAUSED -> this test failed
  it('only these emails are sent from a suspended workspace (AIV-P2-037)', () => {
    expect([...SENT_WHILE_PAUSED].toSorted()).toEqual(
      [
        'deletion-code',
        'invoice',
        'link-code',
        'listing-moderated',
        'operator-invitation',
        'operator-role-changed',
        'operator-summary',
        'operator-waiting',
        'plus-payment-failed',
        'support-access-request',
        'workspace-approved',
        'workspace-rejected',
      ].toSorted(),
    );
  });

  it('an email about no application is due without reading anything', async () => {
    const r = reads({ person: false });
    expect(await stillDue(r, ctx.tx, { ...original, status: 'queued' })).toBe(true);
    expect(r.person).not.toHaveBeenCalled();
  });
});

// Sara and Maria's advance emails, held in a map as the table holds them, so a second delivery sees the first one's
// mark. Maria withdrew at 23:00; Sara did not.
const scheduledRun = () => {
  const rows = new Map([SARA, MARIA].map((c) => [`m-${c}`, scheduled(c, 'decision-advance')]));
  const send = vi.fn(async () => ({ accepted: true as const, providerMessageId: 'acs-1' }));
  const fake: SendPorts = {
    ...sendPorts(true),
    find: async (_tx, id) => rows.get(id),
    send,
    mark: async (_tx, id, change) => {
      const row = rows.get(id);
      if (row) rows.set(id, { ...row, ...change });
    },
    stillDue: (tx, row) => stillDue(reads(row.candidateId === MARIA ? { stage: 'withdrawn' } : {}), tx, row),
  };
  return { rows, send, fake };
};

describe('the scheduled send runs (AIV-P2-075)', () => {
  // SAFETY: mutation check: removed the stillDue check from sendQueued's claim step -> this test failed (Maria was sent)
  it('sends no email to a candidate who withdrew and sends the others', async () => {
    const { rows, send, fake } = scheduledRun();
    for (const id of rows.keys()) await sendQueued(fake, stepsOver(ctx.tx), id);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(`m-${SARA}`, sealed);
    expect(rows.get(`m-${MARIA}`)?.status).toBe('cancelled');
    expect(rows.get(`m-${SARA}`)?.status).toBe('sent');
  });

  it('a redelivered message sends each person exactly one email', async () => {
    const { rows, send, fake } = scheduledRun();
    for (let copy = 0; copy < 2; copy++) for (const id of rows.keys()) await sendQueued(fake, stepsOver(ctx.tx), id);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

// The cancel's ports, recording the order of the authorisation, the write and the audit.
const cancelPorts = (row: MessageRow | undefined) => {
  const calls: string[] = [];
  const fake = {
    find: async () => row,
    job: async (_ctx: unknown, jobId: string) => ({ jobId }) as { jobId: string } | null,
    authorize: vi.fn(async () => void calls.push('authorize')),
    mark: vi.fn(async () => void calls.push('mark')),
    auditCancelled: vi.fn(async () => void calls.push('audit')),
  } satisfies CancelPorts;
  return { fake, calls };
};

describe('cancelling a scheduled email (AIV-P2-075)', () => {
  const member = { tx: ctx.tx, workspaceId: 'w1', userId: 'u-ayesha' } as unknown as Parameters<
    typeof cancelScheduled
  >[1];
  const id = '0190d4a2-0000-7000-9000-0000000000d1';

  it('authorises on the email job, marks it cancelled, then audits last', async () => {
    const { fake, calls } = cancelPorts({ ...scheduled(SARA, 'decision-advance'), id });
    expect(await cancelScheduled(fake, member, id)).toBe(true);
    expect(calls).toEqual(['authorize', 'mark', 'audit']);
    expect(fake.authorize).toHaveBeenCalledWith(member, 'candidate.message', { jobId: JOB });
    expect(fake.mark).toHaveBeenCalledWith(ctx.tx, id, { status: 'cancelled' });
  });

  it.each(['sending', 'sent', 'failed', 'bounced'] as const)('an email already %s is not cancelled', async (status) => {
    const { fake, calls } = cancelPorts({ ...scheduled(SARA, 'decision-advance'), id, status });
    expect(await cancelScheduled(fake, member, id)).toBe(false);
    expect(calls).toEqual(['authorize']);
  });

  it('a second cancel changes nothing and audits nothing more', async () => {
    const { fake, calls } = cancelPorts({ ...scheduled(SARA, 'decision-advance'), id, status: 'cancelled' });
    expect(await cancelScheduled(fake, member, id)).toBe(true);
    expect(calls).toEqual(['authorize']);
  });

  // SAFETY: mutation check: removed the authorize call from cancelScheduled -> this test failed (the email was cancelled)
  it('a member the policy refuses changes nothing', async () => {
    const { fake } = cancelPorts({ ...scheduled(SARA, 'decision-advance'), id });
    fake.authorize.mockRejectedValueOnce(new Error('forbidden'));
    await expect(cancelScheduled(fake, member, id)).rejects.toThrow('forbidden');
    expect(fake.mark).not.toHaveBeenCalled();
    expect(fake.auditCancelled).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown email', undefined, id],
    ['an email about no job', { ...original, id, status: 'queued' as const }, id],
    ['an id that is not one', undefined, 'not-an-id'],
  ])('%s is not found', async (_case, row, messageId) => {
    const { fake } = cancelPorts(row);
    await expect(cancelScheduled(fake, member, messageId)).rejects.toEqual(new EmailError('not_found'));
    expect(fake.mark).not.toHaveBeenCalled();
  });

  it('an email on a job the member may not see is not found', async () => {
    const { fake } = cancelPorts({ ...scheduled(SARA, 'decision-advance'), id });
    fake.job = async () => null;
    await expect(cancelScheduled(fake, member, id)).rejects.toEqual(new EmailError('not_found'));
    expect(fake.authorize).not.toHaveBeenCalled();
  });
});

// AIV-P1-551: the preview before a send renders the email with the workspace's branding, and writes nothing.
describe('renderOnly', () => {
  const data = {
    jobTitle: 'Senior AI Engineer',
    count: 3,
    competencies: 6,
    expiresAt: new Date('2026-12-29T08:00:00.000Z'),
    link: 'https://credalent.example/share/preview',
  };
  const branding = { name: 'Gulf Talent Partners', accent: 'teal' as const, brandColor: '#7A2A5E', logoUrl: null };

  it('renders the validated data with the branding it is given', async () => {
    const render = vi.fn(async () => body('preview'));
    expect(await renderOnly(render, 'pack-shared', data, replyTo, branding, 'Europe/London')).toEqual(body('preview'));
    expect(render).toHaveBeenCalledWith('pack-shared', data, replyTo, branding, 'Europe/London');
  });

  it('refuses data the email would refuse, before rendering', async () => {
    const render = vi.fn(async () => body('preview'));
    await expect(
      renderOnly(render, 'pack-shared', { ...data, count: 0 }, replyTo, undefined, 'Europe/London'),
    ).rejects.toBeInstanceOf(EmailError);
    expect(render).not.toHaveBeenCalled();
  });
});
