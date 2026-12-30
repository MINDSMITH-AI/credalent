// The Billing page (AIV-P5-053). Pure. Monthly revenue is the business dashboard's own sum, so the two never disagree.
import type { SubscriptionOverview, SubscriptionPeriod } from '@credalent/billing';
import { onlyReal, type Book } from '../../ops-business/domain/book.ts';
import { termsOf } from '../../ops-business/domain/figures.ts';
import { buys } from '../../ops-business/domain/sales.ts';
import { stateOf, type InvoiceListRow } from './invoices.ts';

export type SubscriptionRow = {
  workspaceId: string;
  customer: string;
  planName: string;
  used: number;
  members: number;
  /** A month, before VAT; null before it starts. */
  netMinor: number | null;
  period: SubscriptionPeriod;
  renewsOn: string;
  endsOn: string | null;
  status: 'active' | 'overdue' | 'ending' | 'upcoming';
};
export type BillingOverviewView = {
  /** Null, "Not yet available", while nothing is paid for. */
  mrrMinor: number | null;
  paying: number | null;
  trials: number;
  ending: number;
  overdue: { count: number; minor: number } | null;
  drafts: number | null;
  subscriptions: SubscriptionRow[];
  latest: InvoiceListRow[];
};

export function billingOverview(
  book: Book,
  subscriptions: readonly { workspaceId: string; subscription: SubscriptionOverview }[],
  invoices: readonly InvoiceListRow[],
): BillingOverviewView {
  const { today, trialToday } = book;
  const late = invoices.filter((row) => stateOf(row) === 'overdue');
  const owing = new Set(late.map((row) => row.workspaceId));
  const of = new Map(book.companies.map((company) => [company.id, company]));
  const rows = subscriptions
    .flatMap(({ workspaceId, subscription }): SubscriptionRow[] => {
      const company = of.get(workspaceId);
      if (!company || (subscription.endsOn !== null && subscription.endsOn <= today)) return [];
      const started = company.sales !== null && company.sales.startsOn <= today;
      return [
        {
          workspaceId,
          customer: company.name,
          planName: subscription.planName,
          used: company.members,
          members: subscription.members,
          netMinor: started ? (company.sales?.steps.findLast((step) => step.from <= today)?.netMinor ?? null) : null,
          period: subscription.period,
          renewsOn: subscription.renewsOn,
          endsOn: subscription.endsOn,
          status: owing.has(workspaceId) ? 'overdue' : subscription.endsOn ? 'ending' : started ? 'active' : 'upcoming',
        },
      ];
    })
    .toSorted((a, b) => a.customer.localeCompare(b.customer));
  // An example workspace pays nobody: it is listed, never counted as revenue (AGENTS.md 1.7).
  const real = onlyReal(book);
  const mrrMinor = buys(real).reduce((sum, row) => sum + row.minor, 0);
  const paying = real.companies.filter((company) => (termsOf(company, today)?.netMinor ?? 0) > 0).length;
  const issued = invoices.filter((row) => row.kind === 'invoice');
  return {
    mrrMinor: mrrMinor > 0 ? mrrMinor : null,
    paying: paying > 0 ? paying : null,
    trials: real.companies.filter(
      (company) => company.trialEndsOn !== null && company.trialEndsOn >= trialToday && !company.sales,
    ).length,
    ending: rows.filter((row) => row.endsOn !== null).length,
    overdue: issued.length
      ? { count: late.length, minor: late.reduce((sum, row) => sum + row.totalMinor - row.creditedMinor, 0) }
      : null,
    drafts: issued.length ? issued.filter((row) => row.status === 'draft').length : null,
    subscriptions: rows,
    latest: invoices.slice(0, 5),
  };
}
