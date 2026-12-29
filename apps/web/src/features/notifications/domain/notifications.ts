// The bell and the page (AIV-P2-180, AIV-P2-181): what a row shows. The stored row holds ids and a count only
// (ADR-028 point 5); its words are message keys and values chosen here, read when the list is read.
import type { InboxNotification, NotificationSubject, NotificationTab } from '@credalent/notifications';
import { z } from 'zod';

export type RowIcon = 'proof' | 'approved' | 'clock' | 'cv' | 'interview' | 'email' | 'support' | 'news';

/** An "act now" message from Credalent, shown above every page until it is read or ended (AIV-P2-190). */
export type BannerView = { id: string; title: string; body: string; action: { label: string; href: string } };

/** One row as the browser gets it: finished words and one address. */
export type NotificationView = {
  id: string;
  group: 'needs_you' | 'good_to_know';
  /** Which section of the page it sits in: today and yesterday, the rest of the week, or older. */
  when: 'recent' | 'week' | 'older';
  title: string;
  line: string;
  action: { label: string; href: string };
  age: string;
  icon: RowIcon;
  isNew: boolean;
  /** Its work was done elsewhere: shown as done, never counted. */
  done: boolean;
};

export type NotificationList = {
  rows: NotificationView[];
  total: number;
  /** The bell's number. */
  waiting: number;
  page: number;
};

export const PAGE_SIZE = 10;
export const tabs = ['all', 'needs_you', 'good_to_know'] as const satisfies readonly NotificationTab[];

export const idSchema = z.uuid();
/** The address carries the tab and page only (AGENTS.md 1.2); anything else reads as the first page of All. */
export const viewSchema = z.object({
  tab: z.enum(tabs).catch('all'),
  page: z.coerce.number().int().min(1).catch(1),
});

/** `page` is from 1. */
export const listHref = (tab: NotificationTab, page = 1) => {
  const query = new URLSearchParams({ ...(tab !== 'all' && { tab }), ...(page > 1 && { page: String(page) }) });
  return `/app/notifications${query.size ? `?${query}` : ''}`;
};

/** An operator's message with no words (its message row is gone) is not shown. */
export const isShown = (row: InboxNotification): boolean => row.subject !== 'operator_message' || !!row.message;

/** The icon of each subject's row; where it opens is the module's `pathOf`. */
export const iconOf: Record<NotificationSubject, RowIcon> = {
  operator_message: 'news',
  proof_answered: 'proof',
  guide_to_approve: 'approved',
  guide_approved: 'approved',
  cv_received: 'cv',
  scorecard_due: 'clock',
  interview_booked: 'interview',
  email_not_delivered: 'email',
  candidate_email_not_delivered: 'email',
  support_reply: 'support',
  problem_fixed: 'support',
  support_access: 'support',
  owner_hand_over: 'approved',
  data_correction: 'approved',
};

/** What a person can do to their rows, as the bell and the page both offer it. */
export type NotificationActions = {
  busy: boolean;
  /** The last write did not happen. */
  failed: boolean;
  /** A row was just cleared: "Cleared" with "Undo". */
  cleared: boolean;
  /** The row's button was used: it is no longer new. */
  onOpen: (id: string) => void;
  onClear: (id: string) => void;
  onUndo: () => void;
  onMarkAll: () => void;
};

export type BellView = NotificationActions & {
  open: boolean;
  /** Null until the first read: no number is shown, never a zero. */
  waiting: number | null;
  tab: NotificationTab;
  /** Null while loading. */
  list: NotificationList | 'error' | null;
  onOpenChange: (open: boolean) => void;
  onTabChange: (tab: NotificationTab) => void;
  onRetry: () => void;
};

export type NotificationsPageActions = NotificationActions & { onTabChange: (tab: NotificationTab) => void };
