'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Chip,
  DataTable,
  FilterTabs,
  FormFooter,
  NotAvailable,
  PageHeader,
  StatusBadge,
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import { Lock, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import { type Feature, type Plan, type PlanAudience, type PlanText } from '../domain/plans.ts';
import { PlanMatrix } from './PlanMatrix.tsx';

export type PlanRow = Plan & { action: ReactNode };
type Translate = ReturnType<typeof useTranslations<'ops.plans'>>;

// Draft is the artboard's warning chip, On sale its ok chip, Private its neutral chip: each with an icon and the word.
// Private says who can see a plan, not whether it is on sale, so it stands beside the status, never instead of it.
const status = (t: Translate, plan: Plan) => (
  <span className="flex items-center gap-1">
    <StatusBadge
      status={plan.status === 'on_sale' ? 'supported' : 'needsValidation'}
      label={t(`status.${plan.status}`)}
    />
    {plan.visibility === 'private' && (
      <Chip tone="neutral" icon={<Lock aria-hidden="true" className="size-3.5" />}>
        {t('status.private')}
      </Chip>
    )}
  </span>
);

const columns = (t: Translate, text: PlanText): DataTableColumn<PlanRow>[] => [
  {
    id: 'plan',
    header: t('columns.plan'),
    cell: (row) => (
      <span className="flex flex-col">
        <span className="font-bold text-text">{row.name}</span>
        <span className="text-meta text-text-2">{row.description}</span>
      </span>
    ),
  },
  {
    id: 'price',
    header: t('columns.price'),
    nowrap: true,
    cell: (row) => {
      const { amount, rest } = text.price(row);
      return (
        <span className="flex flex-col">
          <span className="font-bold text-text">{amount}</span>
          <span className="text-meta text-text-2">{rest}</span>
        </span>
      );
    },
  },
  { id: 'includes', header: t('columns.includes'), cell: (row) => text.includes(row) },
  {
    id: 'subscribers',
    header: t('columns.subscribers'),
    numeric: true,
    nowrap: true,
    basis: { kind: 'not-available', label: t('notAvailable') },
    cell: () => <NotAvailable label={t('notAvailable')} />,
  },
  {
    id: 'status',
    header: t('columns.status'),
    nowrap: true,
    cell: (row) => (
      <span className="flex flex-col items-start gap-1">
        {status(t, row)}
        {row.isDefault && (
          <Chip tone="neutral" icon={<Star aria-hidden="true" className="size-3.5" />}>
            {t('defaultPlan.badge')}
          </Chip>
        )}
      </span>
    ),
  },
  {
    id: 'actions',
    header: t('columns.actions'),
    actions: true,
    cell: (row) => <div className="flex justify-end">{row.action}</div>,
  },
];

/**
 * Plans at /ops/billing/plans (AIV-P5-027), from artboard 2.4 (APlans). Deviations from it, each with its reason
 * (the same list is in PlanForm.tsx and the PR body):
 * - The title is "Plans", the menu's word, with no breadcrumb and no line under it (owner, 27 Dec 2026, AIV-P1-764).
 * - "What each workspace plan includes" (AIV-P5-040, #1354) is drawn from what each plan stored, below the plans table, as its
 *   own section with its heading above the table's card (as the plans table's). "What each candidate plan includes" is
 *   not drawn: the feature master is the workspace app's, and a candidate plan stores no features. A cell shows "Not set"
 *   for a feature a plan never set, which the artboard has no case for. "Includes" lists members, live jobs and how many
 *   features the plan includes outright, not the artboard's named highlights ("your branding", "client view").
 * - Subscribers show "Not yet available" under the shared basis marker: no subscription is stored until AIV-P5-028 (#532).
 * - The Edit column holds "Edit" and "Put on sale" for a draft, as icon row actions, and nothing for a plan on sale: the
 *   artboard's "Edit" on every row would be a price change there, which is AIV-P5-072 (#1388).
 * - The note "Prices on this screen are examples for the prototype" is left out (nothing is seeded: every price is one
 *   an operator saved), and so is "Prices exclude VAT" (VAT is chosen per plan, so each price says its own basis).
 * - The views are the shared FilterTabs (one list, a radio group with counts), not the artboard's pressed pill buttons.
 * - The section heading and its note sit above the table's card: the shared DataTable is itself the card, has no header
 *   slot, and takes plain-text column headers. "Put on sale" is an icon row action, as every table's (AIV-P1-530).
 * - No breadcrumb: the menu opens this page (AIV-P1-764); the Billing page and the console sidebar group are AIV-P5-053
 *   (#1380). No Credalent assistant panel (AIV-P5-064).
 * - The intake features' rows of the comparison table (AIV-P2-176) are on no artboard; they are drawn like the others.
 * - The default plan's chip and "Make default" / "Remove default" on a workspace plan on sale (AIV-P5-042) are on no
 *   artboard: ADR-023 point 9 needs an operator to mark the plan.
 * - "Create plan" is in the page's bottom bar, not beside the title (DESIGN.md "List pages", AIV-P1-765).
 * - "Delete plan", its "Deleted" view and "Restore" (AIV-P2-240) are on no artboard. A plan restored after it was on sale
 *   has no "Edit": its content is frozen.
 * - A private plan reads "Private" beside "Draft" or "On sale", not instead of them as the artboard's Enterprise row does:
 *   an operator has to know which it is (AIV-P2-238).
 */
export function PlansList({
  rows,
  audience,
  onAudienceChange,
  create,
  notice,
  text,
  features,
  deleted,
}: {
  rows: PlanRow[];
  /** The soft-deleted plans (AIV-P2-240): how many, and their table. */
  deleted: { count: number; list: ReactNode };
  /** The feature master, for the comparison table. */
  features: Feature[];
  text: PlanText;
  audience: PlanAudience | 'deleted';
  onAudienceChange: (value: string) => void;
  create: ReactNode;
  /** The confirmation of the last "Put on sale": here, not on the row, which becomes a plan on sale and loses its card. */
  notice: string | null;
}) {
  const t = useTranslations('ops.plans');
  const tc = useTranslations('tableCards');
  const shown = rows.filter((row) => row.audience === audience);
  const count = (a: PlanAudience) => rows.filter((row) => row.audience === a).length;
  const td = useTranslations('ops.deleted');
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex flex-col gap-4">
        <SuccessBanner>{notice}</SuccessBanner>
        <FilterTabs
          label={t('tabs.label')}
          value={audience}
          onValueChange={onAudienceChange}
          tabs={[
            { value: 'workspace', label: t('tabs.workspace'), count: count('workspace') },
            { value: 'candidate', label: t('tabs.candidate'), count: count('candidate') },
            { value: 'deleted', label: td('tab'), count: deleted.count },
          ]}
        />
        {audience === 'deleted' ? (
          deleted.list
        ) : (
          <>
            <section className="flex flex-col gap-3">
              <h2 className="font-display text-section text-text">{t(`sections.${audience}.title`)}</h2>
              <p className="text-body text-text-2">{t(`sections.${audience}.note`)}</p>
              <DataTable
                caption={t(`sections.${audience}.title`)}
                columns={columns(t, text)}
                stackBelow={{
                  title: 'plan',
                  action: 'actions',
                  sortLabel: tc('sortLabel'),
                  ascendingLabel: tc('ascending'),
                  descendingLabel: tc('descending'),
                }}
                rows={shown}
                getRowId={(row) => row.id}
                emptyMessage={t('empty')}
              />
            </section>
            {audience === 'workspace' && <PlanMatrix plans={shown} features={features} />}
          </>
        )}
      </div>
      {create && <FormFooter>{create}</FormFooter>}
    </>
  );
}
