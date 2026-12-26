import 'server-only';
import { withCandidateAccount, withWorkspace } from '@credalent/db/with-workspace';
import type { Tx } from '@credalent/db/client';
import {
  candidateEvents,
  createCandidateInbox,
  DEFAULT_CHOICES,
  mirrorEmailChoices,
  SWITCHABLE,
  type CandidateNotification,
  type SwitchableSubject,
} from '@credalent/notifications/composition';
import { createCandidateQuestions, type CandidateQuestion } from '@credalent/support/composition';
import { cache } from 'react';
import type { EmailChoices, NotificationItem } from '@/features/candidate-notifications/domain/notifications.ts';
import { getLinkedApplications } from './candidateApplications';
import { getDb } from './db';

// The candidate's notifications (AIV-P2-193, AIV-P2-194, ADR-009, ADR-028), for candidate pages only, always with the
// user from the candidate session. A recruiter's action reaches the account through the candidate's own link to the
// application: the rows are brought up to date from it when the candidate's site reads them, so no recruiter code and no
// worker names an account.
// shortcut: nothing is stored until the candidate next looks; the phone messages (AIV-P2-195) need a push from the event.

type Linked = Awaited<ReturnType<typeof getLinkedApplications>>;

const inAccount = <T>(userId: string, work: (tx: Tx) => Promise<T>) => withCandidateAccount(getDb(), userId, work);

const switchedOff = (choices: Partial<Record<SwitchableSubject, boolean>>) =>
  SWITCHABLE.filter((s) => !(choices[s] ?? DEFAULT_CHOICES[s]));

/** The choices reach each linked workspace's own copy, which the worker reads when an email goes. */
async function mirror(applications: Linked, off: SwitchableSubject[]): Promise<void> {
  for (const { workspaceId, candidateId } of applications)
    await withWorkspace(getDb(), workspaceId, (tx) => mirrorEmailChoices(tx, workspaceId, candidateId, off));
}

function facts({ view, receivedAt, interviews, decidedAt }: Linked[number]) {
  return {
    applicationId: view.id,
    receivedAt,
    requestId: view.request?.state === 'waiting' && view.stage !== 'withdrawn' ? view.request.id : null,
    interviews: interviews.flatMap((i) =>
      i.status === 'scheduled' && i.scheduledAt && view.stage !== 'withdrawn'
        ? [{ round: i.round, scheduledAt: i.scheduledAt }]
        : [],
    ),
    decidedAt,
  };
}

const answered = (asked: CandidateQuestion[]) =>
  asked.flatMap((q) => {
    const last = q.answers.at(-1);
    return last ? [{ requestId: q.id, messageId: last.id, answeredAt: last.createdAt }] : [];
  });

function item(
  row: CandidateNotification,
  applications: Map<string, Linked[number]>,
  questions: Map<string, CandidateQuestion>,
): NotificationItem {
  const application = applications.get(row.applicationId ?? '');
  const question = row.subject === 'answer' ? questions.get(row.refId ?? '') : undefined;
  const request = row.subject === 'proof_asked' ? application?.view.request : undefined;
  return {
    id: row.id,
    subject: row.subject,
    needsYou: row.kind !== 'good_to_know',
    isNew: !row.seenAt,
    updatedAt: row.updatedAt,
    jobTitle: application?.view.title ?? '',
    company: application?.view.descriptor ?? null,
    count: request?.count ?? 0,
    names: request?.names ?? [],
    requestId: request?.id ?? null,
    time: row.subject === 'interview' ? new Date(row.version) : null,
    moved: row.changed,
    question: question?.text ?? null,
    answers: question?.answers.map((a) => a.text) ?? [],
  };
}

/** The list and the switches, brought up to date. Cached for the request: the header's bell and the page share it. */
export const readMyNotifications = cache(async (userId: string) => {
  const applications = await getLinkedApplications(userId);
  const { rows, choices, questions } = await inAccount(userId, async (tx) => {
    const asked = await createCandidateQuestions(tx, userId).list();
    const inbox = createCandidateInbox(tx, userId);
    await inbox.sync(candidateEvents(applications.map(facts), answered(asked)));
    return { rows: await inbox.list(), choices: await inbox.choices(), questions: asked };
  });
  await mirror(applications, switchedOff(choices));
  const byApplication = new Map(applications.map((a) => [a.view.id, a]));
  const byQuestion = new Map(questions.map((q) => [q.id, q]));
  return {
    items: rows.map((row) => item(row, byApplication, byQuestion)),
    // "Interview times" has no switch: always on.
    choices: { ...choices, interview: true } satisfies EmailChoices,
  };
});

/** What the account turned off, for the apply form's own email. */
export const getEmailsOff = async (userId: string): Promise<SwitchableSubject[]> =>
  switchedOff(await inAccount(userId, (tx) => createCandidateInbox(tx, userId).choices()));

export async function setMyEmailChoice(userId: string, subject: SwitchableSubject, email: boolean): Promise<void> {
  await inAccount(userId, (tx) => createCandidateInbox(tx, userId).setChoice(subject, email));
  await mirror(await getLinkedApplications(userId), await getEmailsOff(userId));
}

export const markMyNotificationsRead = (userId: string) =>
  inAccount(userId, (tx) => createCandidateInbox(tx, userId).markAllSeen());

export const clearMyNotification = (userId: string, id: string, undo: boolean) =>
  inAccount(userId, (tx) => {
    const inbox = createCandidateInbox(tx, userId);
    return undo ? inbox.undoClear(id) : inbox.clear(id);
  });

export const askAsMe = (userId: string, input: unknown) =>
  inAccount(userId, (tx) => createCandidateQuestions(tx, userId).ask(input));
