// The operator bell's rows as the panel shows them (AIV-P2-230). Pure: no React, no I/O (ADR-003).
import type { NeedsKind, NewsKind } from '@credalent/ops';
import { companyTabHref } from './workspaces.ts';

export type BellRow = {
  key: string;
  kind: NeedsKind | NewsKind;
  /** What happened, in the app's words, never anyone's own. */
  title: string;
  /** The company, or a support request's number and who asked; null when the title says it all. */
  line: string | null;
  age: string;
  href: string;
  isNew: boolean;
};
export type BellPanel = {
  needs: BellRow[];
  news: BellRow[];
  /** Kinds with more than the panel lists, each with the page that lists them all. */
  more: { kind: NeedsKind; count: number; href: string }[];
  /** What could not be read, in words. */
  unread: string[];
  waiting: number;
  /** As the count's. */
  approvals: number | null;
  email: boolean;
};

/** The panel lists this many of each kind; the rest are on the kind's own page. */
const BELL_ROWS = 5;
/** The first items of each kind, in their order, and how many of each are left out. */
export function firstOfEach<Item extends { kind: NeedsKind }>(items: readonly Item[]) {
  const seen: Partial<Record<NeedsKind, number>> = {};
  const more: Partial<Record<NeedsKind, number>> = {};
  const shown = items.filter(({ kind }) => {
    seen[kind] = (seen[kind] ?? 0) + 1;
    if (seen[kind] <= BELL_ROWS) return true;
    more[kind] = seen[kind] - BELL_ROWS;
    return false;
  });
  return { shown, more };
}

/** The page that lists every item of a kind. A second person's requests are on the console home. */
export const NEEDS_PAGES = {
  approval: '/ops/approvals',
  second_ok: '/ops',
  support: '/ops/support',
  listing: '/ops/moderation',
  skills: '/ops/master-data/skills/review',
} as const satisfies Record<NeedsKind, string>;

export const needsHref = ({ kind, id }: { kind: NeedsKind; id: string }): string =>
  kind === 'support' ? `/ops/support/${id}` : NEEDS_PAGES[kind];

const NEWS_PAGES: Partial<Record<NewsKind, string>> = {
  plus: '/ops/billing/plans',
  master_data: '/ops/master-data/versions',
  evaluation: '/ops/master-data/evaluations',
  team: '/ops/team',
};
/** What a company's news is acted on from its Subscription tab (AIV-P2-245); the rest from its Overview. */
const SUBSCRIPTION_NEWS: readonly NewsKind[] = ['subscription', 'trial'];
/** Everything else is about one company. */
export const newsHref = ({ kind, workspaceId }: { kind: NewsKind; workspaceId: string | null }): string => {
  if (NEWS_PAGES[kind]) return NEWS_PAGES[kind];
  if (!workspaceId) return '/ops/workspaces';
  return companyTabHref(workspaceId, SUBSCRIPTION_NEWS.includes(kind) ? 'subscription' : 'overview');
};

/** The bell's number, and whether a source could not be read. */
export type BellCount = {
  waiting: number;
  /** How many of them are workspaces to approve; null when they could not be read. */
  approvals: number | null;
  partial: boolean;
};
export type OperatorBellView = {
  open: boolean;
  count: BellCount | null;
  panel: BellPanel | 'error' | null;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
  onEmail: (on: boolean) => void;
  emailPending: boolean;
  emailFailed: boolean;
};
