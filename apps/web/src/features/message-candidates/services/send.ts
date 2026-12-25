import 'server-only';
import { tomorrowMorning } from '@credalent/notifications';
import type { WorkspaceContext } from '@credalent/workspaces';
import { emailsByCause, getCopyableTexts, getEmailPreview, getNotifications, senderFor } from '@/server/notifications';
import { getAudit } from '@/server/operator';
import { getCandidates } from '@/server/people';
import { workspaceTimeZone } from '@/server/workspace';
import type { MessageInput, SendAllInput, When } from '../domain/message.ts';
import { MessageRefused, recipientsOf } from './recipients.ts';

// What Message candidates does once the person confirms (AIV-P2-073, AIV-P2-074), inside a workspace context the caller
// opened: the server actions in message.ts, and the integration suite on real PostgreSQL. Server only.

/**
 * Queues one email per person, from the person's "Send" in the confirm card only (AGENTS.md 1.5), with replies to the
 * sender, each person's opaque id on the row for their timeline, and one `candidate.emailed` audit entry per email,
 * written last: all in the caller's transaction, or none. Its cause is the decided pack for a decision email (one per
 * person and pack), else `sendId`: a repeat queues and audits nothing more. Throws `MessageRefused` (`recipientsOf`'s
 * refusals; `emailOff` where sending is off; `noEmail` when someone has no address on record), writing nothing.
 * `when: 'tomorrow'` (AIV-P2-075) holds every email until 09:00 tomorrow in the workspace's time zone, worked out here
 * from the server's clock, never the browser's; the worker checks each person again when it goes.
 */
export async function sendIn(ctx: WorkspaceContext, input: MessageInput & { sendId: string; when?: When }) {
  const done = await queueIn(ctx, input);
  await auditQueued(ctx, [done]);
  return done.queued.length;
}

/**
 * "Send all N" (AIV-P1-515): the decision emails of every group in one transaction, each through the same checks and
 * queueing as `sendIn`, every audit entry after the last email is queued. `confirmed` only marks the request as coming from the confirm
 * card; each group's recipients, the pack's decision, authorisation and the OUTBOUND gate are checked again here.
 * All or nothing, so a refused group queues nothing for the others.
 */
export async function sendAllIn(ctx: WorkspaceContext, input: SendAllInput) {
  const { messages, ...shared } = input;
  const done = [];
  for (const m of messages) done.push(await queueIn(ctx, { ...m, ...shared }));
  await auditQueued(ctx, done);
  return done.reduce((n, d) => n + d.queued.length, 0);
}

async function queueIn(ctx: WorkspaceContext, input: MessageInput & { sendId: string; when?: When }) {
  const { job, cause, template, recipients, email } = await recipientsOf(ctx, input);
  const out = getNotifications();
  if (!out) throw new MessageRefused('emailOff');
  const sender = await senderFor(ctx);
  const scope = { tx: ctx.tx, workspaceId: ctx.workspaceId };
  const causedBy = cause ?? input.sendId;
  const notBefore = input.when === 'tomorrow' ? tomorrowMorning(new Date(), await workspaceTimeZone(ctx)) : undefined;
  const queued: { personId: string; messageId: string }[] = [];
  // shortcut: a person this cause already emailed is skipped, a "Not delivered" one too, so a failed decision email is
  // not sent again from here; add "Send again" (as an evidence request's, AIV-P1-170) when a pilot recruiter needs it.
  // A cancelled scheduled decision email (AIV-P2-075) is skipped as well: "Your own message" reaches that person.
  // Only this template's: an email of another template under the same cause takes no place here.
  const already = await emailsByCause(scope, causedBy, [template]);
  for (const r of recipients) {
    if (already.has(r.personId)) continue;
    // shortcut: the first email on record, as an evidence request does; let the recruiter choose when a person has several.
    const [to] = await getCandidates().contactEmails(ctx, r.personId);
    if (!to) throw new MessageRefused('noEmail');
    // SAFETY: queued only here, from the confirm; recording a decision queues nothing (AGENTS.md 1.5).
    const { messageId } = await out.notifications.queueEmail(scope, {
      ...email(r, out.notifications.deleteUrl(ctx.workspaceId, r.personId)),
      to,
      causedBy,
      sender,
      candidateId: r.personId,
      jobId: job.id,
      ...(notBefore && { notBefore }),
    });
    queued.push({ personId: r.personId, messageId });
  }
  return { job, template, queued };
}

/** The audit entries are the last statements before commit (AGENTS.md 3.6): one `candidate.emailed` per email. */
async function auditQueued(ctx: WorkspaceContext, done: Awaited<ReturnType<typeof queueIn>>[]) {
  for (const { job, template, queued } of done)
    for (const q of queued)
      await getAudit().record(
        { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
        {
          action: 'candidate.emailed',
          subject: { type: 'candidate', id: q.personId },
          after: { template, jobId: job.id, messageId: q.messageId },
        },
      );
}

/** The person `applicationId` names, of those `input` lists: the preview and the copy are one person's email. */
async function one(ctx: WorkspaceContext, input: MessageInput & { applicationId: string }) {
  const checked = await recipientsOf(ctx, input);
  const r = checked.recipients.find((p) => p.applicationId === input.applicationId);
  if (!r) throw new MessageRefused('recipients');
  return { ...checked, r };
}

/**
 * One person's email as it would be sent, for "Preview as": the same checks as the send, the real template with their
 * own data and a placeholder delete-data link. Writes, queues and audits nothing, so it works where sending is off too.
 */
export async function previewIn(ctx: WorkspaceContext, input: MessageInput & { applicationId: string }) {
  const { r, email } = await one(ctx, input);
  const texts = getEmailPreview();
  if (!texts) throw new MessageRefused('failed');
  // A placeholder, not a signed link: the preview reaches the browser after every pause in typing.
  const { template, data } = email(r, `${texts.origin}/l/delete/preview`);
  return { subject: r.subject, text: await texts.renderText(ctx, template, data, await senderFor(ctx)) };
}

/**
 * "Copy email" where Credalent sends none (OUTBOUND off, AIV-P1-212): one person's subject and the email's plain text,
 * for the recruiter to paste into their own email. Queues nothing and is never shown as sent; audits
 * `candidate.email_copied` last. Refused (`failed`) where sending is on: there the email is sent instead.
 */
export async function copyIn(ctx: WorkspaceContext, input: MessageInput & { applicationId: string }) {
  const { job, template, r, email } = await one(ctx, input);
  const texts = getCopyableTexts();
  if (!texts) throw new MessageRefused('failed');
  const built = email(r, texts.deleteUrl(ctx.workspaceId, r.personId));
  const text = await texts.renderText(ctx, built.template, built.data, await senderFor(ctx));
  await getAudit().record(
    { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
    {
      action: 'candidate.email_copied',
      subject: { type: 'candidate', id: r.personId },
      after: { template, jobId: job.id },
    },
  );
  return { subject: r.subject, text };
}
