import 'server-only';
import { candidateAccountsIn } from '@credalent/candidate-accounts/composition';
import { withCandidateAccount } from '@credalent/db/with-workspace';
import type { Tx } from '@credalent/db/client';
import {
  candidateEvents,
  candidateMessages,
  createCandidateInbox,
  type CandidateNotification,
  type SwitchableSubject,
} from '@credalent/notifications/composition';
import { createCandidateQuestions, type CandidateQuestion } from '@credalent/support/composition';
import { cache } from 'react';
import type { EmailChoices, NotificationItem } from '@/features/candidate-notifications/domain/notifications.ts';
import { getLinkedApplications } from './candidateApplications';
import { lockAccount, lockLiveAccount, switchedOff } from './candidateMutes';
import { clock } from './clock';
import { getDb } from './db';

// The candidate's notifications (AIV-P2-193, AIV-P2-194, ADR-009, ADR-028), for candidate pages only, always with the
// user from the candidate session. A recruiter's action reaches the account through the candidate's own link to the
// application: the rows are brought up to date from it when the candidate's site reads them, so no recruiter code and no
// worker names an account.
// shortcut: nothing is stored until the candidate next looks; the phone messages (AIV-P2-195) need a push from the event.

type Linked = Awaited<ReturnType<typeof getLinkedApplications>>;

const inAccount = <T>(userId: string, work: (tx: Tx) => Promise<T>) => withCandidateAccount(getDb(), userId, work);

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
  messages: Map<string, { title: string; body: string }>,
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
    words: row.words,
    message: (row.subject === 'message' && messages.get(row.refId ?? '')) || null,
  };
}

/** The list and the switches, brought up to date. Cached for the request: the header's bell and the page share it. */
export const readMyNotifications = cache(async (userId: string) => {
  const applications = await getLinkedApplications(userId);
  const { rows, choices, questions, messages } = await inAccount(userId, async (tx) => {
    await lockAccount(tx, userId);
    // The applications were read before the lock: an account deleted since has no link left, and gets no rows back.
    // Read without `withAccount`, which would create the deleted account again.
    const links = await candidateAccountsIn(tx).listMyApplicationTargets({ accountId: userId, tx });
    const current = links.length ? applications : [];
    const asked = await createCandidateQuestions(tx, userId).list();
    const inbox = createCandidateInbox(tx, userId);
    // An operator's service news (AIV-P2-190): platform rows, read here because no worker may name an account.
    // Listed only while the account is there: one deleted while this waited for the lock gets no row back.
    const alive = await candidateAccountsIn(tx)
      .getMyAccount({ accountId: userId, tx })
      .then(
        () => true,
        () => false,
      );
    // SAFETY: mutation check: listed `news` whatever `alive` says -> "an account deleted while the list is read ..." failed
    const news = alive ? await candidateMessages(tx, clock()) : [];
    await inbox.sync(candidateEvents(current.map(facts), answered(asked), news));
    return { rows: await inbox.list(), choices: await inbox.choices(), questions: asked, messages: news };
  });
  const byApplication = new Map(applications.map((a) => [a.view.id, a]));
  const byQuestion = new Map(questions.map((q) => [q.id, q]));
  return {
    items: rows.map((row) => item(row, byApplication, byQuestion, new Map(messages.map((m) => [m.id, m])))),
    // "Interview times" has no switch: always on.
    choices: { ...choices, interview: true } satisfies EmailChoices,
  };
});

/** What the account turned off, for the apply form's own email. */
export const getEmailsOff = async (userId: string): Promise<SwitchableSubject[]> =>
  switchedOff(await inAccount(userId, (tx) => createCandidateInbox(tx, userId).choices()));

export const markMyNotificationsRead = (userId: string) =>
  inAccount(userId, (tx) => createCandidateInbox(tx, userId).markAllSeen());

export const clearMyNotification = (userId: string, id: string, undo: boolean) =>
  inAccount(userId, (tx) => {
    const inbox = createCandidateInbox(tx, userId);
    return undo ? inbox.undoClear(id) : inbox.clear(id);
  });

export const askAsMe = (userId: string, input: unknown) =>
  inAccount(userId, async (tx) => {
    await lockLiveAccount(tx, userId);
    return createCandidateQuestions(tx, userId).ask(input);
  });
