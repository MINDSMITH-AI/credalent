// The operator console (AIV-P2-035, ADR-012). Pure: no React, no I/O (ADR-003).
import { operatorMay, type OperatorAction, type OperatorRole } from '@credalent/ops';

/** The console's built sections; each is a link. */
export const OPS_SECTIONS = [
  'business',
  'workspaces',
  'support',
  'requests',
  'notifications',
  'approvals',
  'moderation',
  'privacy',
  'master-data',
  'audit',
  'quality',
  'ai',
  'team',
  'events',
  'health',
] as const;
export type OpsSection = (typeof OPS_SECTIONS)[number];

/** The sections that have a page (a typed route each). Subscriptions and Deletions return with their pages (AIV-P1-331). */
const OPS_SECTION_PAGES: Record<
  OpsSection,
  | '/ops/business'
  | '/ops/workspaces'
  | '/ops/support'
  | '/ops/requests'
  | '/ops/notifications'
  | '/ops/master-data'
  | '/ops/approvals'
  | '/ops/moderation'
  | '/ops/privacy'
  | '/ops/events'
  | '/ops/audit'
  | '/ops/quality'
  | '/ops/ai'
  | '/ops/team'
  | '/ops/health'
> = {
  business: '/ops/business',
  workspaces: '/ops/workspaces',
  support: '/ops/support',
  requests: '/ops/requests',
  notifications: '/ops/notifications',
  approvals: '/ops/approvals',
  moderation: '/ops/moderation',
  privacy: '/ops/privacy',
  events: '/ops/events',
  'master-data': '/ops/master-data',
  audit: '/ops/audit',
  quality: '/ops/quality',
  ai: '/ops/ai',
  team: '/ops/team',
  health: '/ops/health',
};

/**
 * The billing screens (AIV-P5-039 onward), in the artboards' "Subscription" group. Linked only while the pilot
 * is off: with it on they are not found (ADR-023 point 1), so the sidebar offers no way to them. The feature master and
 * Countries and VAT are master data: its hub links them, not the menu (owner, 29 Dec 2026, AIV-P1-770).
 */
export const BILLING_SECTIONS = ['billing', 'invoices', 'transactions', 'plans'] as const;
export type BillingSection = (typeof BILLING_SECTIONS)[number];
const BILLING_SECTION_PAGES: Record<
  BillingSection,
  '/ops/billing' | '/ops/billing/invoices' | '/ops/billing/transactions' | '/ops/billing/plans'
> = {
  billing: '/ops/billing',
  invoices: '/ops/billing/invoices',
  transactions: '/ops/billing/transactions',
  plans: '/ops/billing/plans',
};

export const isBillingSection = (id: string): id is BillingSection => BILLING_SECTIONS.some((b) => b === id);

export const OPS_PAGES = { home: '/ops', ...OPS_SECTION_PAGES, ...BILLING_SECTION_PAGES } as const;

/**
 * The side menu's groups (AIV-P2-221), in the order an operator works (owner, 27 Dec 2026): customers and their money
 * first, then quality (above messages: owner, 1 Jan 2027, AIV-P2-253), messages and trust, and who runs the platform
 * last. The artboards put Audit log and Team under Platform and Subscription last. Approvals is not drawn: it is about
 * customers.
 */
export const OPS_NAV_GROUPS = [
  { id: 'platform', items: ['home', 'business'] },
  { id: 'customers', items: ['workspaces', 'approvals', 'requests'] },
  { id: 'subscription', items: ['billing', 'invoices', 'transactions', 'plans'] },
  { id: 'quality', items: ['master-data', 'quality', 'ai'] },
  { id: 'messages', items: ['support', 'notifications'] },
  { id: 'trust', items: ['moderation', 'privacy'] },
  { id: 'administration', items: ['team', 'health', 'audit', 'events'] },
] as const satisfies readonly { id: string; items: readonly (OpsSection | BillingSection | 'home')[] }[];

/** The operator action each section's page needs (ADR-029 point 6), as the page itself checks it. */
const SECTION_ACTIONS: Record<OpsSection | BillingSection, OperatorAction> = {
  business: 'business.view',
  workspaces: 'workspaces.view',
  support: 'support.answer',
  requests: 'role_requests.answer',
  notifications: 'news.write',
  approvals: 'workspaces.approve',
  moderation: 'listings.moderate',
  privacy: 'privacy.handle',
  events: 'events.requeue',
  'master-data': 'master_data.view',
  audit: 'audit.read',
  quality: 'quality.view',
  ai: 'quality.view',
  team: 'team.manage',
  health: 'events.requeue',
  billing: 'subscription.change',
  invoices: 'subscription.change',
  transactions: 'subscription.change',
  plans: 'plans.manage',
};

/** The sections the role may open: the menu shows only these (AIV-P2-199). The server refuses the rest anyway. */
export const sectionsFor = (role: OperatorRole): (OpsSection | BillingSection)[] =>
  [...OPS_SECTIONS, ...BILLING_SECTIONS].filter((id) => operatorMay(role, SECTION_ACTIONS[id]));

/** The section a console path belongs to, for the sidebar's current item: `home` for /ops itself. */
export function activeOpsSection(pathname: string): OpsSection | BillingSection | 'home' | undefined {
  if (pathname === '/ops') return 'home';
  // Finance settings and a customer's billing details are what an invoice prints; creating a subscription is reached
  // from Billing and from the plans.
  if (pathname.startsWith('/ops/billing')) {
    if (/^\/ops\/billing\/(features|countries)(\/|$)/.test(pathname)) return 'master-data';
    if (/^\/ops\/billing\/(settings|details)(\/|$)/.test(pathname)) return 'invoices';
    return (
      BILLING_SECTIONS.find((id) => id !== 'billing' && pathname.startsWith(BILLING_SECTION_PAGES[id])) ?? 'billing'
    );
  }
  return OPS_SECTIONS.find((id) => pathname === `/ops/${id}` || pathname.startsWith(`/ops/${id}/`));
}

/**
 * Marks that this browser session already recorded "ops.console_opened" for this operator: a session cookie (no
 * max-age) holding the operator's opaque user id, cleared on sign-out, so the entry is written once per session.
 */
export const CONSOLE_OPENED_COOKIE = '__Host-credalent-ops-opened';

export const consoleOpenedCookie = (userId: string) => ({
  name: CONSOLE_OPENED_COOKIE,
  value: userId,
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
});
