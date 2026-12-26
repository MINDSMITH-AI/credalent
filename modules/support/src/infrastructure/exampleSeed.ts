// The business seed's only way in (AIV-P2-225). A request has no example column: its mark is its synthetic workspace,
// so a request for any other workspace is refused. It never updates or deletes one, and tells nobody.
import type { Tx } from '@credalent/db/client';
import { dueAt, type Rating, type Stuck, type Subject } from '../domain/request.ts';
import { message, request, requestIndex } from './schema.ts';

export type ExampleRequest = {
  id: string;
  workspaceId: string;
  askerUserId: string;
  /** Who answers; named on an unanswered one too only if they took it. */
  assigneeUserId: string | null;
  subject: Subject;
  stuck: Stuck;
  title: string;
  text: string;
  createdAt: Date;
  /** The team's answer; absent while nobody has answered. */
  answer?: { id: string; text: string; at: Date; replies: number };
  /** Closed at, and the asker's rating then, if any. */
  closed?: { at: Date; rating: Rating | null };
};

/** In the caller's `withWorkspace` transaction. */
export async function insertExampleRequest(tx: Tx, { answer, closed, text, ...values }: ExampleRequest): Promise<void> {
  const state = {
    status: closed ? ('closed' as const) : answer ? ('working' as const) : ('received' as const),
    waiting: !closed && !!answer,
    dueAt: dueAt(values.stuck, values.createdAt),
    firstAnsweredAt: answer?.at ?? null,
    teamReplies: answer?.replies ?? 0,
    closedAt: closed?.at ?? null,
    rating: closed?.rating ?? null,
    ratedAt: closed?.rating ? closed.at : null,
  };
  const updatedAt = closed?.at ?? answer?.at ?? values.createdAt;
  const added = await tx
    .insert(request)
    .values({ ...values, ...state, body: text, requestKey: values.id, context: {}, updatedAt })
    .onConflictDoNothing()
    .returning({ id: request.id });
  if (added.length === 0) return;
  const { id: requestId, workspaceId, assigneeUserId, createdAt } = values;
  await tx.insert(requestIndex).values({ requestId, workspaceId, assigneeUserId, createdAt, ...state });
  if (answer && assigneeUserId)
    await tx.insert(message).values({
      id: answer.id,
      workspaceId,
      requestId,
      kind: 'team',
      authorUserId: assigneeUserId,
      key: answer.id,
      body: answer.text,
      createdAt: answer.at,
    });
}
