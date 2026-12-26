'use server';

import { createSchema, messageSchema, RATINGS } from '@credalent/support';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSupport } from '@/server/support';
import { workspaceAction } from '@/server/workspace';
import { requestIdSchema } from '../domain/help.ts';

// AIV-P2-185, AIV-P2-186: every role, while the workspace is paused too (`support.request`). The module lets only the
// asker and admins reach a request, and audits each change with ids only.

const request = z.object({ requestId: requestIdSchema });
const changed = (requestId: string) => {
  revalidatePath('/app/help');
  revalidatePath(`/app/help/${requestId}`);
};

/** "Send request": once per request key, so "Try again" never sends a second one. */
export const sendRequest = workspaceAction(
  'support.request',
  async (ctx, input): Promise<string> => {
    const { id } = await getSupport().create(ctx, input);
    changed(id);
    return id;
  },
  { input: createSchema },
);

export const sendReply = workspaceAction(
  'support.request',
  async (ctx, { requestId, ...message }) => {
    await getSupport().reply(ctx, requestId, message);
    changed(requestId);
  },
  { input: messageSchema.extend(request.shape) },
);

/** `messageId` null removes the request's own title and text. */
export const removeText = workspaceAction(
  'support.request',
  async (ctx, { requestId, messageId }) => {
    await getSupport().removeText(ctx, requestId, messageId);
    changed(requestId);
  },
  { input: request.extend({ messageId: z.uuid().nullable() }) },
);

export const answerSolved = workspaceAction(
  'support.request',
  async (ctx, { requestId, solved }) => {
    await getSupport().answerSolved(ctx, requestId, solved);
    changed(requestId);
  },
  { input: request.extend({ solved: z.boolean() }) },
);

export const closeRequest = workspaceAction(
  'support.request',
  async (ctx, { requestId }) => {
    await getSupport().close(ctx, requestId);
    changed(requestId);
  },
  { input: request },
);

/** "Follow it", "Tell me when it is fixed": once per member and problem; no request is made. */
export const followProblem = workspaceAction(
  'support.request',
  async (ctx, { problemId }) => {
    await getSupport().follow(ctx, problemId);
    revalidatePath('/app/help');
  },
  { input: z.object({ problemId: z.uuid() }) },
);

export const rateRequest = workspaceAction(
  'support.request',
  async (ctx, { requestId, rating }) => {
    await getSupport().rate(ctx, requestId, rating);
    changed(requestId);
  },
  { input: request.extend({ rating: z.enum(RATINGS) }) },
);
