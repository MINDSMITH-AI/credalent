import 'server-only';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { defaultLocale, formatDate, getTranslations } from '@credalent/i18n';
import type { InboxNotification, NotificationTab } from '@credalent/notifications';
import { fillWords, TARGETS } from '@credalent/notifications';
import { pathOf } from '@credalent/notifications/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { clock } from '@/server/clock';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { getNotificationFeed } from '@/server/notificationFeed';
import { workspaceTimeZone } from '@/server/workspace';
import {
  iconOf,
  isShown,
  PAGE_SIZE,
  type BannerView,
  type NotificationList,
  type NotificationView,
} from '../domain/notifications.ts';

const DAY = 86_400_000;

/**
 * The rows in words (ADR-028 point 5): job titles and candidate names are read now, through the contracts that check the
 * member's role and job grant again, so an erased person's name is gone at once. All on the request's own transaction.
 */
async function inWords(ctx: WorkspaceContext, rows: InboxNotification[]): Promise<NotificationView[]> {
  if (!rows.length) return [];
  const timeZone = await workspaceTimeZone(ctx);
  const t = await getTranslations(defaultLocale, timeZone);
  const titles = new Map((await getJobs().listJobs(ctx)).map((job) => [job.id, job.title]));
  const named = [...new Set(rows.flatMap((r) => (r.candidateId && r.jobId && titles.has(r.jobId) ? r.jobId : [])))];
  const names = new Map(
    [...(named.length ? await getIntake().listApplicationsForJobs(ctx, named) : new Map<string, never[]>())].flatMap(
      ([, applications]) => applications.map((a) => [a.personId, a.displayName] as const),
    ),
  );
  const now = clock();
  const day = (at: Date) => formatDate(at, defaultLocale, timeZone);
  const age = (at: Date) => {
    const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
    if (minutes < 1) return t('bell.age.now');
    if (minutes < 60) return t('bell.age.minutes', { count: minutes });
    if (day(at) === day(now)) return t('bell.age.hours', { count: Math.floor(minutes / 60) });
    if (day(at) === day(new Date(now.getTime() - DAY))) return t('bell.age.yesterday');
    return now.getTime() - at.getTime() < 7 * DAY ? t('bell.age.weekday', { at }) : t('bell.age.date', { at });
  };
  const when = (at: Date): NotificationView['when'] => {
    if (day(at) === day(now) || day(at) === day(new Date(now.getTime() - DAY))) return 'recent';
    return now.getTime() - at.getTime() < 7 * DAY ? 'week' : 'older';
  };
  // An operator's own words where they wrote some (AIV-P2-190, AIV-P2-192); the app's otherwise.
  const wordsOf = (row: InboxNotification, values: { count: number; name: string; job: string; today: string }) => {
    if (row.subject === 'operator_message') {
      const message = row.message ?? { title: '', body: '', button: '', target: 'notifications' as const };
      return {
        title: message.title,
        line: message.body,
        action: { label: message.button, href: TARGETS[message.target] },
      };
    }
    return {
      title: row.words ? fillWords(row.words, values) : t(`bell.subject.${row.subject}.title`, values),
      line: t(`bell.subject.${row.subject}.line`, values),
      action: { label: t(`bell.subject.${row.subject}.action`), href: pathOf(row) },
    };
  };
  return rows.map((row) => {
    const name = row.candidateId ? names.get(row.candidateId) : undefined;
    const values = {
      count: row.count,
      name: !name || name === UNNAMED_APPLICANT ? 'none' : name,
      job: (row.jobId && titles.get(row.jobId)) || t('bell.unknownJob'),
      today: day(row.createdAt) === day(now) ? 'yes' : 'no',
    };
    return {
      id: row.id,
      group: row.kind === 'good_to_know' ? 'good_to_know' : 'needs_you',
      when: when(row.updatedAt),
      ...wordsOf(row, values),
      age: age(row.updatedAt),
      icon: iconOf[row.subject],
      isNew: !row.seenAt && !row.closedAt,
      done: row.closedAt !== null,
    };
  });
}

/** One page of the member's own notifications and the bell's number; a page past the end reads as the last one. */
export async function loadNotifications(
  ctx: WorkspaceContext,
  { tab, page }: { tab: NotificationTab; page: number },
): Promise<NotificationList> {
  const feed = getNotificationFeed();
  const waiting = await feed.count(ctx);
  let found = await feed.list(ctx, { tab, page });
  const last = Math.max(1, Math.ceil(found.total / PAGE_SIZE));
  if (page > last) found = await feed.list(ctx, { tab, page: last });
  return {
    rows: await inWords(ctx, found.rows.filter(isShown)),
    total: found.total,
    waiting,
    page: Math.min(page, last),
  };
}

/** The "act now" banner, in the request's own transaction; null when there is none to show. */
export async function loadBanner(ctx: WorkspaceContext): Promise<BannerView | null> {
  const row = await getNotificationFeed().banner(ctx);
  if (!row?.message) return null;
  const { title, body, button, target } = row.message;
  return { id: row.id, title, body, action: { label: button, href: TARGETS[target] } };
}
