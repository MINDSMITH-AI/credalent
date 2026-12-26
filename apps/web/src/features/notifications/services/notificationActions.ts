'use server';

// The member's own notifications (AIV-P2-180): a read, their own seen and cleared state and their own choices
// (AIV-P2-182), nothing else. A write to a
// row that is not theirs, or that they may no longer see, throws `ForbiddenError` in the feed, and `workspaceAction`
// answers 403 with the transaction rolled back.
import type { Choices } from '@credalent/notifications';
import { z } from 'zod';
import { getNotificationFeed } from '@/server/notificationFeed';
import { workspaceAction } from '@/server/workspace';
import { choicesSchema } from '../domain/choices.ts';
import { idSchema, tabs } from '../domain/notifications.ts';
import { loadNotifications } from './loadNotifications.ts';

const bell = workspaceAction(
  'member.self',
  (ctx, tab: (typeof tabs)[number]) => loadNotifications(ctx, { tab, page: 1 }),
  {
    input: z.enum(tabs),
  },
);
const seen = workspaceAction('member.self', (ctx, id: string) => getNotificationFeed().markSeen(ctx, id), {
  input: idSchema,
});
const dismissed = workspaceAction(
  'member.self',
  (ctx, id: string) => getNotificationFeed().markSeen(ctx, id, { dismissed: true }),
  { input: idSchema },
);
const allSeen = workspaceAction('member.self', (ctx) => getNotificationFeed().markAllSeen(ctx), {
  input: z.undefined(),
});
const clear = workspaceAction('member.self', (ctx, id: string) => getNotificationFeed().clear(ctx, id), {
  input: idSchema,
});
const undo = workspaceAction('member.self', (ctx, id: string) => getNotificationFeed().undoClear(ctx, id), {
  input: idSchema,
});

// No member id is taken: the choices are always the caller's own.
const save = workspaceAction(
  'member.self',
  (ctx, choices: Choices) => getNotificationFeed().saveChoices(ctx, choices),
  { input: choicesSchema },
);

export async function saveNotificationChoices(choices: unknown) {
  await save(choices as Choices);
}
export async function loadBell(tab: unknown) {
  return bell(tab as (typeof tabs)[number]);
}
export async function markNotificationSeen(id: unknown) {
  await seen(id as string);
}
/** The banner put away: seen, without its button having been used. */
export async function dismissNotificationBanner(id: unknown) {
  await dismissed(id as string);
}
export async function markAllNotificationsRead() {
  await allSeen(undefined);
}
export async function clearNotification(id: unknown) {
  await clear(id as string);
}
export async function undoClearNotification(id: unknown) {
  await undo(id as string);
}
