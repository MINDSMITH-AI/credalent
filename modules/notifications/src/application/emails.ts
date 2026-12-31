import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import type { Action, JobResource, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import {
  attachmentSchema,
  CREDALENT_OWN,
  EmailError,
  senderSchema,
  TEMPLATES,
  type Attachment,
  type EmailBranding,
  type MessageStatus,
  type Sender,
  type TemplateData,
  type TemplateName,
} from '../domain/email.ts';
import { MUTED_TEMPLATES } from '../domain/candidate.ts';

/** A rendered email; a calendar invitation also carries its file (AIV-P2-091), sealed with the bodies. */
type Rendered = { subject: string; html: string; text: string; attachments?: Attachment[] };
const attachments = z.array(attachmentSchema).max(4);

/**
 * What is sealed on the row: everything personal the worker needs to send (AIV-P0-017). An evidence request also seals
 * its two reminders (AIV-P1-040), more to come and last, a shortlist with an answer-by date its one (AIV-P1-268), and
 * an interviewer's booking email its overdue-scorecard reminder (AIV-P2-008), rendered while the link is at hand: only
 * the link's hash is kept anywhere else, and the worker renders no email.
 */
export type SealedEmail = {
  to: string;
  replyTo: Sender;
  reminders?: Rendered[];
  /** An evidence request's data, so its reminders can be written again for whoever takes it over (AIV-P2-213). */
  request?: TemplateData['evidence-request'];
} & Rendered;

export type QueueEmailInput<T extends TemplateName> = {
  template: T;
  to: string;
  data: TemplateData[T];
  /** The id of the human-confirmed action that caused the send (AGENTS.md 1.5). */
  causedBy: string;
  sender: Sender;
  /**
   * Not sent before this time (AIV-P1-268: a shortlist's email waits out its "Undo send"; AIV-P2-075: "Tomorrow at
   * 09:00"). Stored on the row as `sendAfter`.
   */
  notBefore?: Date;
  /** The candidate an email to a candidate is about, an opaque id: their timeline lists it (AIV-P2-073). */
  candidateId?: string;
  /** The job a candidate email is about (AIV-P2-073), or a member's, an opaque id. */
  jobId?: string;
  /** The member an email about their own work goes to: checked again when it goes. */
  memberId?: string;
  /**
   * Sealed and stored but never sent itself (`held`): an evidence request a person sent by link, kept so its automatic
   * reminders reach the candidate's email on file (AIV-P2-163). No EmailQueued.v1 is written.
   */
  hold?: boolean;
};

export type MessageRow = {
  id: string;
  workspaceId: string;
  template: string;
  recipientHash: string;
  sealed: string;
  status: MessageStatus;
  causedBy: string;
  candidateId?: string | null;
  jobId?: string | null;
  memberId?: string | null;
  createdAt: Date;
  sendAfter?: Date | null;
};

export type QueuePorts = {
  render<T extends TemplateName>(
    template: T,
    data: TemplateData[T],
    sender: Sender,
    branding: EmailBranding | undefined,
    timeZone: string,
  ): Promise<Rendered>;
  /** The sending workspace's time zone (AIV-P1-449), read in `ctx.tx`: every time an email prints is in it. */
  timeZone(ctx: { tx: Tx; workspaceId: string }): Promise<string>;
  /**
   * The sending workspace's branding, read in `ctx.tx`: the transaction scoped to `ctx.workspaceId` (AIV-P2-078).
   * Undefined where the app wires no branding: the sender's workspace name, the ink accent and the initials.
   */
  branding(ctx: { tx: Tx; workspaceId: string }): Promise<EmailBranding | undefined>;
  seal(value: SealedEmail): string;
  hash(email: string): string;
  insert(tx: Tx, row: MessageRow): Promise<void>;
  /** Writes EmailQueued.v1 to the outbox in `tx`, for the relay to send no earlier than `notBefore`. */
  publishQueued(tx: Tx, row: MessageRow, notBefore?: Date): Promise<void>;
  newId(): string;
  now(): Date;
};

const email = z.email();
const causedBy = z.uuid();

/**
 * The email as it would leave, validated and rendered as `queueEmail` does, with nothing written: the plain text for a
 * person to copy where Credalent sends no email (AIV-P1-307), and subject, HTML and text for the preview before a
 * person confirms a send (AIV-P1-551). Throws EmailError before rendering.
 */
export async function renderOnly<T extends TemplateName>(
  render: QueuePorts['render'],
  template: T,
  rawData: TemplateData[T],
  rawSender: Sender,
  branding: EmailBranding | undefined,
  timeZone: string,
): Promise<Rendered> {
  const schema = TEMPLATES[template];
  if (!schema) throw new EmailError('unknown_template');
  const data = schema.safeParse(rawData);
  if (!data.success)
    throw new EmailError('invalid_data', [...new Set(data.error.issues.map((issue) => issue.path.join('.')))]);
  const sender = senderSchema.safeParse(rawSender);
  if (!sender.success) throw new EmailError('invalid_address');
  return render(template, data.data as TemplateData[T], sender.data, branding, timeZone);
}

/** The plain text `renderOnly` gives: what a person copies (AIV-P1-307). */
export const renderText = async <T extends TemplateName>(
  render: QueuePorts['render'],
  template: T,
  rawData: TemplateData[T],
  rawSender: Sender,
  timeZone: string,
): Promise<string> => (await renderOnly(render, template, rawData, rawSender, undefined, timeZone)).text;

/** An evidence request's two reminders, more to come and last, as `sender` sends them. */
const requestReminders = async (
  { render }: Pick<QueuePorts, 'render'>,
  request: TemplateData['evidence-request'],
  sentAt: Date,
  sender: Sender,
  branding: EmailBranding | undefined,
  zone: string,
): Promise<Rendered[]> => [
  await render('evidence-request-reminder', { ...request, sentAt, last: false }, sender, branding, zone),
  await render('evidence-request-reminder', { ...request, sentAt, last: true }, sender, branding, zone),
];

/**
 * Validates, renders and seals the email, then writes the queued row and its outbox event in the caller's
 * transaction, so nothing is sent unless the confirmed action commits. Throws EmailError before writing.
 */
export async function queueEmail<T extends TemplateName>(
  ports: QueuePorts,
  ctx: { tx: Tx; workspaceId: string },
  input: QueueEmailInput<T>,
): Promise<{ messageId: string }> {
  // SAFETY: every email is caused by a person's confirmed action; nothing contacts a candidate on its own (AGENTS.md 1.5).
  if (!causedBy.safeParse(input.causedBy).success) throw new EmailError('no_cause');
  for (const key of ['candidateId', 'jobId', 'memberId'] as const)
    if (input[key] !== undefined && !causedBy.safeParse(input[key]).success)
      throw new EmailError('invalid_data', [key]);
  const schema = TEMPLATES[input.template];
  if (!schema) throw new EmailError('unknown_template');
  const data = schema.safeParse(input.data);
  if (!data.success)
    throw new EmailError('invalid_data', [...new Set(data.error.issues.map((issue) => issue.path.join('.')))]);
  const sender = senderSchema.safeParse(input.sender);
  if (!sender.success || !email.safeParse(input.to).success) throw new EmailError('invalid_address');

  // In the caller's own workspace transaction: an email carries its sender's branding and no other workspace's.
  // Credalent's own emails show none, so none is read for them.
  const branding = CREDALENT_OWN.has(input.template) ? undefined : await ports.branding(ctx);
  const zone = await ports.timeZone(ctx);
  const rendered = await ports.render(input.template, data.data as TemplateData[T], sender.data, branding, zone);
  // Only calendar files, 64 KB at most (AIV-P2-091): refused before anything is written.
  if (rendered.attachments && !attachments.safeParse(rendered.attachments).success)
    throw new EmailError('invalid_data', ['attachments']);
  const request = input.template === 'evidence-request' ? (data.data as TemplateData['evidence-request']) : null;
  const shortlist = input.template === 'pack-shared' ? (data.data as TemplateData['pack-shared']) : null;
  const booked = input.template === 'interview-scheduled' ? (data.data as TemplateData['interview-scheduled']) : null;
  const sentAt = ports.now();
  const reminders: Rendered[] | undefined = request
    ? await requestReminders(ports, request, sentAt, sender.data, branding, zone)
    : shortlist?.answerBy
      ? [
          await ports.render(
            'pack-reminder',
            { ...shortlist, answerBy: shortlist.answerBy },
            sender.data,
            branding,
            zone,
          ),
        ]
      : booked
        ? [
            await ports.render(
              'scorecard-overdue',
              { jobTitle: booked.jobTitle, round: booked.round, scheduledAt: booked.scheduledAt, link: booked.link },
              sender.data,
              branding,
              zone,
            ),
          ]
        : undefined;
  const row: MessageRow = {
    id: ports.newId(),
    workspaceId: ctx.workspaceId,
    template: input.template,
    recipientHash: ports.hash(input.to),
    sealed: ports.seal({
      to: input.to,
      replyTo: sender.data,
      ...rendered,
      ...(reminders && { reminders }),
      ...(request && { request }),
    }),
    status: input.hold ? 'held' : 'queued',
    causedBy: input.causedBy,
    candidateId: input.candidateId ?? null,
    jobId: input.jobId ?? null,
    memberId: input.memberId ?? null,
    createdAt: sentAt,
    ...(input.notBefore && { sendAfter: input.notBefore }),
  };
  await ports.insert(ctx.tx, row);
  // SAFETY: mutation check: `if (!input.hold)` removed -> "A link-sent request is reminded and then goes quiet (AIV-P2-163)" failed (1 EmailQueued.v1)
  if (!input.hold) await ports.publishQueued(ctx.tx, row, input.notBefore);
  return { messageId: row.id };
}

/** An email rendered before its recipients' own links exist (`prepareEmail`): `placeholder` stands where each token goes. */
type PreparedEmail = { template: TemplateName; placeholder: string; replyTo: Sender } & Rendered;

export type PrepareEmailInput<T extends TemplateName> = {
  template: T;
  /** The template's data, with `placeholder` where each recipient's own link token goes. */
  data: (placeholder: string) => TemplateData[T];
  sender: Sender;
};

/**
 * Renders and seals one email many people get (AIV-P2-211), each with a link token of their own that does not exist
 * yet: the worker renders no email, so it fills this one in (`queuePrepared`). Nothing is written. Throws EmailError.
 */
export async function prepareEmail<T extends TemplateName>(
  ports: Pick<QueuePorts, 'render' | 'branding' | 'timeZone' | 'newId'> & { seal(value: unknown): string },
  ctx: { tx: Tx; workspaceId: string },
  { template, data, sender }: PrepareEmailInput<T>,
): Promise<string> {
  // A new id, so no name or word in the email can hold it.
  const placeholder = ports.newId();
  const branding = CREDALENT_OWN.has(template) ? undefined : await ports.branding(ctx);
  const zone = await ports.timeZone(ctx);
  const rendered = await renderOnly(ports.render, template, data(placeholder), sender, branding, zone);
  return ports.seal({ template, placeholder, replyTo: sender, ...rendered } satisfies PreparedEmail);
}

/** Queues one recipient's copy of a prepared email in the caller's transaction, their token filled in. */
export async function queuePrepared(
  ports: Pick<QueuePorts, 'seal' | 'hash' | 'insert' | 'publishQueued' | 'newId' | 'now'> & {
    open<T>(sealed: string): T;
  },
  ctx: { tx: Tx; workspaceId: string },
  input: { sealed: string; to: string; causedBy: string; token: string },
): Promise<void> {
  // SAFETY: every email is caused by a person's confirmed action (AGENTS.md 1.5).
  if (!causedBy.safeParse(input.causedBy).success) throw new EmailError('no_cause');
  if (!email.safeParse(input.to).success) throw new EmailError('invalid_address');
  const { template, placeholder, replyTo, subject, html, text } = ports.open<PreparedEmail>(input.sealed);
  const fill = (body: string) => body.replaceAll(placeholder, () => input.token);
  const row: MessageRow = {
    id: ports.newId(),
    workspaceId: ctx.workspaceId,
    template,
    recipientHash: ports.hash(input.to),
    sealed: ports.seal({ to: input.to, replyTo, subject, html: fill(html), text: fill(text) }),
    status: 'queued',
    causedBy: input.causedBy,
    createdAt: ports.now(),
  };
  await ports.insert(ctx.tx, row);
  await ports.publishQueued(ctx.tx, row);
}

/** The email each reminder follows, and the template its reminder is logged as. */
const REMINDED = {
  'evidence-request': 'evidence-request-reminder',
  'pack-shared': 'pack-reminder',
  // The interviewer's booking email seals one overdue-scorecard reminder, sent up to the workspace's maximum (AIV-P2-008).
  'interview-scheduled': 'scorecard-overdue',
} as const;
export type RemindedTemplate = keyof typeof REMINDED;

export type ReminderPorts = Pick<QueuePorts, 'seal' | 'insert' | 'publishQueued' | 'newId' | 'now'> & {
  /** The latest `template` email `causedBy` queued, in the workspace. */
  findRequestEmail(
    tx: Tx,
    workspaceId: string,
    causedBy: string,
    template: RemindedTemplate,
  ): Promise<MessageRow | undefined>;
  open(sealed: string): SealedEmail;
};

/**
 * Queues an evidence request's automatic reminder (AIV-P1-040), `last` or one more to come, or a shared shortlist's one
 * (`template: 'pack-shared'`, AIV-P1-268), or an overdue scorecard's (`template: 'interview-scheduled'`, AIV-P2-008,
 * `last` false), to the address its email went to, caused by the same action. Null, queuing
 * nothing, when that email was never queued (sending is off), was cancelled, failed or bounced (AIV-P1-170: a reminder
 * of an email that never arrived reaches no one), or was queued before reminders were sealed with it.
 */
export async function queueReminder(
  ports: ReminderPorts,
  ctx: { tx: Tx; workspaceId: string },
  input: { causedBy: string; last: boolean; template?: RemindedTemplate; userId?: string; jobId?: string },
): Promise<{ messageId: string } | null> {
  const template = input.template ?? 'evidence-request';
  const original = await ports.findRequestEmail(ctx.tx, ctx.workspaceId, input.causedBy, template);
  if (!original || original.status === 'failed' || original.status === 'bounced' || original.status === 'cancelled')
    return null;
  // SAFETY: a member's reminder goes to their own address only: an interview handed over (AIV-P2-213) keeps the email of
  // the person who left until the new interviewer's own is queued.
  if (input.userId && original.memberId && original.memberId !== input.userId) return null;
  const { to, replyTo, reminders } = ports.open(original.sealed);
  const reminder = reminders?.[input.last ? 1 : 0];
  if (!reminder) return null;
  const row: MessageRow = {
    id: ports.newId(),
    workspaceId: ctx.workspaceId,
    template: REMINDED[template],
    recipientHash: original.recipientHash,
    sealed: ports.seal({ to, replyTo, ...reminder }),
    status: 'queued',
    causedBy: input.causedBy,
    ...(input.userId && { memberId: input.userId }),
    ...(input.jobId && { jobId: input.jobId }),
    createdAt: ports.now(),
  };
  await ports.insert(ctx.tx, row);
  await ports.publishQueued(ctx.tx, row);
  return { messageId: row.id };
}

export type HandOverPorts = Pick<QueuePorts, 'render' | 'branding' | 'timeZone' | 'seal'> &
  Pick<ReminderPorts, 'findRequestEmail' | 'open'> & { reseal(tx: Tx, id: string, sealed: string): Promise<void> };

/**
 * An evidence request went to another member (AIV-P2-213): the reminders sealed with its email are written again as
 * theirs, and replies to them go to their address, never to the person who left. Nothing is sent or queued. Nothing
 * happens for a request with no email.
 * shortcut: an email sealed before its data was kept has only its reply address changed, and its reminders still name the
 * person who left; they are at most the workspace's follow-up days old, so remove this case after the next release.
 */
export async function handOverRequestEmail(
  ports: HandOverPorts,
  ctx: { tx: Tx; workspaceId: string },
  input: { causedBy: string; sender: Sender },
): Promise<void> {
  const row = await ports.findRequestEmail(ctx.tx, ctx.workspaceId, input.causedBy, 'evidence-request');
  if (!row) return;
  const sealed = ports.open(row.sealed);
  const { request } = sealed;
  const reminders =
    request &&
    (await requestReminders(
      ports,
      request,
      row.createdAt,
      input.sender,
      await ports.branding(ctx),
      await ports.timeZone(ctx),
    ));
  await ports.reseal(
    ctx.tx,
    row.id,
    ports.seal({ ...sealed, replyTo: input.sender, ...(reminders && { reminders }) } satisfies SealedEmail),
  );
}

/** An email this long past due and still `queued` or `sending` is ended, never sent late (AIV-P2-242). */
export const END_UNSENT_AFTER_MS = 24 * 60 * 60_000;

/** A duplicate of a delivery still sending: the consumer retries it by this name, without a warning (packages/db). */
class InFlightElsewhere extends Error {
  override name = 'InFlightElsewhere';
}

/** ACS's answer to one send: accepted with its message id, or refused for good (400, 422; see acs.ts). */
export type SendResult = { accepted: true; providerMessageId: string } | { accepted: false };

export type SendPorts = {
  find(tx: Tx, id: string): Promise<MessageRow | undefined>;
  open(sealed: string): SealedEmail;
  /** Throws when a retry may help (network, 401, 403, 404, 429, 5xx), so the worker retries the message. */
  send(id: string, email: SealedEmail): Promise<SendResult>;
  /** With `from`, only a row still in one of those statuses moves: one the sweep ended stays ended. */
  mark(
    tx: Tx,
    id: string,
    change: { status: MessageStatus; providerMessageId?: string; sentAt?: Date },
    from?: MessageStatus[],
  ): Promise<void>;
  logSent(row: MessageRow, status: MessageStatus): void;
  /** Writes EmailNotDelivered.v1 for the row to the outbox in `tx` (AIV-P1-170). */
  publishNotDelivered(tx: Tx, row: MessageRow, status: 'failed' | 'bounced'): Promise<void>;
  /** Whether the row may still go, read in the claiming transaction: `stillDue` over the worker's reads (AIV-P2-075). */
  stillDue(tx: Tx, row: MessageRow): Promise<boolean>;
  now(): Date;
};

/**
 * The worker's handler for EmailQueued.v1: sends a queued row once and records the outcome. Read first, call outside,
 * write last (AIV-P1-422): the row is locked and moved to `sending` in a short transaction, which an "Undo send"
 * (cancelQueued) waits for and then finds sent; ACS is called with none open; the outcome is stored in a second one.
 * A send that throws puts the row back to `queued`, so the retries leave it open to "Undo send".
 */
// shortcut: a row left `sending` (the worker died mid-send, or could not store the outcome) is never sent again, since ACS
// may have accepted it: it ends `failed` on the last delivery. Resend it once ACS repeatability (AIV-P1-423) makes that safe.
export async function sendQueued(ports: SendPorts, steps: Steps, messageId: string, last = false): Promise<void> {
  const claimed = await steps.read(async (tx) => {
    const row = await ports.find(tx, messageId);
    if (row?.status === 'sending') {
      // Another copy may still be sending it: wait, and never complete this one, or a failed send is never retried.
      if (!last) throw new InFlightElsewhere('The email is being sent by another delivery');
      // SAFETY: mutation check: `sending` rows made sendable here -> "ends a row left sending, and never sends it" failed
      await ports.mark(tx, row.id, { status: 'failed' });
      await ports.publishNotDelivered(tx, row, 'failed');
      ports.logSent(row, 'failed');
      return undefined;
    }
    if (row?.status !== 'queued') return undefined;
    // SAFETY: an email about an application goes only while it stands, checked when it goes, not when it was queued.
    if (!(await ports.stillDue(tx, row))) {
      await ports.mark(tx, row.id, { status: 'cancelled' });
      ports.logSent(row, 'cancelled');
      return undefined;
    }
    const opened = ports.open(row.sealed);
    await ports.mark(tx, row.id, { status: 'sending' });
    return { row, opened };
  });
  if (!claimed) return;
  const { row, opened } = claimed;
  let result: SendResult;
  try {
    result = await ports.send(row.id, opened);
  } catch (error) {
    // SAFETY: mutation check: `['sending']` removed -> "a send that throws leaves an ended row ended" failed
    await steps.read((tx) => ports.mark(tx, row.id, { status: 'queued' }, ['sending'])).catch(() => undefined);
    throw error;
  }
  const status: MessageStatus = result.accepted ? 'sent' : 'failed';
  // A plain step, not the claiming write: the row's status already dedups, and the consumer claims the message after.
  await steps.read(async (tx) => {
    // ACS accepting is the truth, so it also overwrites a row ended meanwhile (the report already published stands).
    if (result.accepted)
      await ports.mark(tx, row.id, { status, providerMessageId: result.providerMessageId, sentAt: ports.now() }, [
        'sending',
        'failed',
      ]);
    else await ports.mark(tx, row.id, { status }, ['sending']);
    // With the row's move, so the module that caused it learns it was never delivered (AIV-P1-170).
    if (!result.accepted) await ports.publishNotDelivered(tx, row, 'failed');
  });
  ports.logSent(row, status);
}

/** What the worker reads to check an email about an application again when it goes (AIV-P2-075). System reads. */
export type RecheckReads = {
  /** The latest decision recorded on the candidate for the job (the decisions module), or null. */
  decision(tx: Tx, workspaceId: string, candidateId: string, jobId: string): Promise<string | null>;
  /** The stage of the candidate's application to the job (the intake module), or null when there is none. */
  stage(tx: Tx, workspaceId: string, candidateId: string, jobId: string): Promise<string | null>;
  /** Whether the candidate is still on file and has not asked for their data to be deleted (the candidates module). */
  person(tx: Tx, workspaceId: string, candidateId: string): Promise<boolean>;
  /** The job's stage (the jobs module), or null when there is none: an email about a closed job is not sent (AIV-P1-517). */
  jobStage(tx: Tx, workspaceId: string, jobId: string): Promise<string | null>;
  /** Whether the member is still active and, for a job, may still see it (the workspaces module). */
  member(tx: Tx, workspaceId: string, userId: string, jobId: string | null): Promise<boolean>;
  /** The records that are now one person with this one (the candidates module): a merge carries a switched-off email. */
  records(tx: Tx, workspaceId: string, candidateId: string): Promise<string[]>;
  /** Whether the request's answer still waits to be reviewed (the evidence module). */
  requestWaits(tx: Tx, workspaceId: string, requestId: string): Promise<boolean>;
  /** Whether the request still asks: sent or opened, not answered, quiet or closed (the evidence module). */
  requestAsks(tx: Tx, workspaceId: string, requestId: string): Promise<boolean>;
  /** Whether a shared shortlist still waits on its client: not answered, taken back or decided (the decisions module). */
  shareWaits(tx: Tx, workspaceId: string, shareId: string): Promise<boolean>;
  /** Whether a support access request still waits and that member is still an admin (the workspaces module). */
  supportAccessWaits(tx: Tx, workspaceId: string, accessId: string, userId: string): Promise<boolean>;
  /** The candidate an evidence request asks (the evidence module): its reminder's row names nobody. */
  requestCandidate(tx: Tx, workspaceId: string, requestId: string): Promise<string | null>;
};

/** The decision each decision email announces (AIV-P2-073): it goes only while that is still the recorded decision. */
const ANNOUNCES: Partial<Record<TemplateName, string>> = {
  'decision-advance': 'advance',
  'decision-not-advanced': 'do_not_advance',
};

/**
 * Whether the candidate turned off the email's subject (AIV-P2-193): checked when it goes, so a later change of mind
 * counts. Only the emails of `MUTED_TEMPLATES` can be turned off.
 */
export async function turnedOff(
  muted: (tx: Tx, workspaceId: string, candidateIds: string[], subject: 'asked' | 'news') => Promise<boolean>,
  reads: Pick<RecheckReads, 'requestCandidate' | 'records'>,
  tx: Tx,
  row: MessageRow,
): Promise<boolean> {
  const subject = MUTED_TEMPLATES[row.template as TemplateName];
  if (!subject) return false;
  const candidateId =
    row.candidateId ??
    (row.template === 'evidence-request-reminder'
      ? await reads.requestCandidate(tx, row.workspaceId, row.causedBy)
      : null);
  return (
    !!candidateId && (await muted(tx, row.workspaceId, await reads.records(tx, row.workspaceId, candidateId), subject))
  );
}

/**
 * Whether an email may still go when the worker sends it (AIV-P2-075): one about a candidate's application goes only
 * while the person is on file and has not asked for their data to be deleted, the application exists and is not withdrawn, its
 * job is not closed (AIV-P1-517: one held for "tomorrow" stays unsent after a close), and, for a decision email, its decision
 * is still the one recorded. An invitation to a job (AIV-P2-023) is the one email about an application that need not exist
 * yet; it stays unsent for a withdrawn or removed one. An email about no application is always due.
 */
// shortcut: a candidate merged into another after the email was queued is skipped (the application moved to the
// survivor); follow the merge (candidates' survivingPersonAsSystem) if a pilot recruiter meets it.
export async function stillDue(reads: RecheckReads, tx: Tx, row: MessageRow): Promise<boolean> {
  const { workspaceId, candidateId, jobId } = row;
  // SAFETY: a reminder names nobody and may wait out a suspension: it goes only while its request still asks
  // (AIV-P2-037), so a candidate who answered is never asked again.
  if (row.template === 'evidence-request-reminder') return reads.requestAsks(tx, workspaceId, row.causedBy);
  // SAFETY: the same for a client's: the decisions may be recorded after it was queued (AIV-P1-788).
  if (row.template === 'pack-reminder') return reads.shareWaits(tx, workspaceId, row.causedBy);
  if (!candidateId || !jobId) return true;
  if (!(await reads.person(tx, workspaceId, candidateId))) return false;
  const stage = await reads.stage(tx, workspaceId, candidateId, jobId);
  const invitation = row.template === 'job-invitation';
  if (stage === 'withdrawn' || (stage === null && !invitation) || (stage === 'removed' && invitation)) return false;
  if ((await reads.jobStage(tx, workspaceId, jobId)) === 'closed') return false;
  // The column holds only TEMPLATES' names: queueEmail refuses any other before writing.
  const announced = ANNOUNCES[row.template as TemplateName];
  return !announced || (await reads.decision(tx, workspaceId, candidateId, jobId)) === announced;
}

export type CancelPorts = {
  /** The row in the workspace, locked until commit, so a send that is claiming it finishes first (AIV-P1-422). */
  find(tx: Tx, workspaceId: string, id: string): Promise<MessageRow | undefined>;
  /** The job as the context may see it (the jobs contract), or null. */
  job(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  mark: SendPorts['mark'];
  /** Appends `candidate.email_cancelled` in `ctx.tx`: the last statement before commit (AGENTS.md 3.6). */
  auditCancelled(ctx: WorkspaceContext, row: MessageRow): Promise<void>;
};

/**
 * A recruiter's "Cancel" on an email that has not gone yet, from the candidate's timeline (AIV-P2-075: "Scheduled for
 * 19 Nov, 09:00 Gulf time · Cancel"): the row is marked `cancelled`, so the worker never sends it, and the cancellation
 * is audited with who and when. Admins and recruiters on the email's job (`candidate.message`, as they send it). True when
 * it is cancelled (already, too: audited once), false when it has gone or is going. Throws `EmailError('not_found')`
 * for an email the context may not see or that is about no job, `ForbiddenError` for any other role.
 */
export async function cancelScheduled(ports: CancelPorts, ctx: WorkspaceContext, messageId: string): Promise<boolean> {
  const row = causedBy.safeParse(messageId).success ? await ports.find(ctx.tx, ctx.workspaceId, messageId) : undefined;
  const job = row?.jobId ? await ports.job(ctx, row.jobId) : null;
  if (!row || !job) throw new EmailError('not_found');
  // SAFETY: authorised on the email's job before anything changes (AGENTS.md 1.3).
  await ports.authorize(ctx, 'candidate.message', job);
  if (row.status === 'cancelled') return true;
  if (row.status !== 'queued') return false;
  await ports.mark(ctx.tx, row.id, { status: 'cancelled' });
  await ports.auditCancelled(ctx, row);
  return true;
}
