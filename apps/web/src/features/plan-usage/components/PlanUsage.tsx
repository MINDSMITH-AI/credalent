// "Plan and usage" (AIV-P5-080), ported from S-PlanUsage and its state boards
// (docs/01-design/artboards/S-PlanUsage*.dc.html). Deviations:
// - the owner's page, not every admin's: "Plan and payments" is the owner's alone (ADR-029 point 9), so the note on who
//   asks says so and names nobody, and no-access says "the workspace's owner" (../../../app/.../settings/(plan)/forbidden.tsx);
// - "Write to Credalent" links to Help and support: the board leaves the channel undecided (a placeholder chip);
// - the source is the shared `ValueBasis` mark, not a chip, and the bar is the quantity blue, not the score bar (DESIGN.md);
// - each included feature reads as its name in the feature master with its number ("Members: 10"), not "10 members":
//   an operator may rename a feature, so its words are data;
// - not drawn: no plan marked as default ("All features", every line without a limit), and a quota whose plan lets more
//   checks run above it ("All used, checks still run", no price), and a quota of 0 (no "wait until" note);
// - one line under the table says whom "Members" counts: the Team page lists more people than use a place;
// - "Read only" sits beside the page's line, not at the right: the header's right side is for buttons;
// - "No subscription", not "No subscription yet": an ended subscription reads the default plan too;
// - below 768 px the table becomes cards and the columns stack; dates read "1 December 2026", the zone "Gulf time";
//   a failed load reads the house sentence, "We could not load your plan. Try again.", in the shared
//   `Empty` block, not an inline note;
// - no-access leads to My desk, which every role may open; the board's "Go back" led to Settings;
// - the used-up note says "for this month", as the counts beside it are this month's, not the month's name;
// - the bar sits under its figure, so the table fits beside the plan; the "Usage" heading is above the shared
//   `DataTable`, which is its own card.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Breadcrumb,
  Card,
  Chip,
  DataTable,
  Note,
  NotAvailable,
  PageHeader,
  ValueBasis,
  type ChipTone,
} from '@credalent/ui';
import { Check, CircleX, Lock, Infinity as NoLimit, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PlanUsageView, UsageRow, UsageState } from '../domain/planUsage.ts';

const link = 'font-bold text-action-text underline underline-offset-2';
const states: Record<Exclude<UsageState, 'unavailable'>, { tone: ChipTone; Icon: LucideIcon }> = {
  within: { tone: 'ok', Icon: Check },
  near: { tone: 'warn', Icon: TriangleAlert },
  up: { tone: 'err', Icon: CircleX },
  over: { tone: 'warn', Icon: TriangleAlert },
  unlimited: { tone: 'neutral', Icon: NoLimit },
};

/** The header of the page and of its loading and failed states. */
export function PlanUsageHeader() {
  const t = useTranslations();
  return (
    <PageHeader
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="settings" href="/app/settings">
              {t('shell.nav.settings')}
            </Link>,
            t('planUsage.title'),
          ]}
        />
      }
      title={t('planUsage.title')}
      // Not in `actions`: that slot is hidden while it holds no button.
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {t('planUsage.description')}
          <Chip icon={<Lock aria-hidden="true" />}>{t('planUsage.readOnly')}</Chip>
        </span>
      }
    />
  );
}

export function PlanUsage({ view }: { view: PlanUsageView }) {
  const t = useTranslations('planUsage');
  const restarts = { at: new Date(view.restartsAt), zone: zoneLabel(useTimeZone()) };
  const checks = view.rows.find((row) => row.id === 'checks');
  return (
    <div className="flex flex-col gap-6">
      <PlanUsageHeader />
      {/* At a limit of 0 next month brings nothing either: the row alone says it. */}
      {checks?.state === 'up' && checks.limit !== 0 && (
        <Note tone="err" lead={t('usedUp.lead')} as="output">
          {t('usedUp.body', restarts)}
        </Note>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        <Card as="section" aria-labelledby="your-plan" contentClassName="flex flex-col gap-3">
          <h2 id="your-plan" className="text-meta font-bold text-text-2">
            {t('plan.title')}
          </h2>
          <p className="flex flex-wrap items-center gap-3">
            <b className="font-display text-title wrap-anywhere text-text">{view.name ?? t('plan.none')}</b>
            {!view.subscribed && (
              <Chip tone="info" icon={<Info aria-hidden="true" />}>
                {t('plan.noSubscription')}
              </Chip>
            )}
          </p>
          <h3 className="text-label font-bold text-text">{t('plan.includes')}</h3>
          <ul className="flex flex-col gap-2 text-body text-text">
            {view.includes.map(({ key, label, limit, monthly, notSetUp }) => (
              <li key={key} className="flex items-start gap-2">
                {notSetUp ? (
                  <Info aria-hidden="true" className="mt-1 size-4 shrink-0 text-text-2" />
                ) : (
                  <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-ok-text" />
                )}
                <span>
                  {limit === null
                    ? label
                    : limit === 'unlimited'
                      ? t('plan.unlimited', { feature: label })
                      : t(monthly ? 'plan.monthly' : 'plan.upTo', { feature: label, limit })}
                  {notSetUp && <span className="block text-meta text-text-2">{t('plan.notSetUp')}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <section aria-labelledby="usage" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="usage" className="font-display text-section text-text">
              {t('usage.title')}
            </h2>
            <p className="text-meta text-text-2">{t('usage.restarts', restarts)}</p>
          </div>
          <UsageTable rows={view.rows} />
          <p className="text-meta text-text-2">{t('usage.membersCount')}</p>
        </section>
      </div>
      <Card as="section" title={t('ask.title')} level={2}>
        <ol className="grid gap-5 md:grid-cols-3">
          <Step n={1} title={t('ask.who')}>
            {t('ask.whoBody')}
          </Step>
          <Step n={2} title={t('ask.write')}>
            <Link href="/app/help" className={link}>
              {t('ask.help')}
            </Link>
          </Step>
          <Step n={3} title={t('ask.say')}>
            {t.rich('ask.sayBody', {
              id: view.workspaceId,
              code: mono,
            })}
          </Step>
        </ol>
      </Card>
    </div>
  );
}

const mono = (id: ReactNode) => (
  <code dir="ltr" className="font-mono text-text wrap-anywhere">
    {id}
  </code>
);

const COLUMNS = [
  { id: 'what', nowrap: true, cell: (row: UsageRow) => <What row={row} /> },
  { id: 'used', cell: (row: UsageRow) => <Used row={row} /> },
  { id: 'status', nowrap: true, cell: (row: UsageRow) => <Status state={row.state} /> },
  { id: 'source', nowrap: true, cell: (row: UsageRow) => <Source used={row.used} /> },
] as const;

function UsageTable({ rows }: { rows: UsageRow[] }) {
  const t = useTranslations('planUsage.usage');
  return (
    <DataTable
      caption={t('title')}
      getRowId={(row) => row.id}
      rows={rows}
      emptyMessage=""
      columns={COLUMNS.map((column) => ({ ...column, header: t(column.id) }))}
      // No column sorts, so the sort control these words name is never drawn.
      stackBelow={{ title: 'what', sortLabel: '', ascendingLabel: '', descendingLabel: '' }}
    />
  );
}

function What({ row }: { row: UsageRow }) {
  return <b>{useTranslations('planUsage.usage.rows')(row.id)}</b>;
}

function Used({ row: { used, limit } }: { row: UsageRow }) {
  const t = useTranslations('planUsage.usage');
  const amount =
    used === null ? t('notAvailable') : limit === null ? t('unlimitedUsed', { used }) : t('of', { used, limit });
  return (
    <span className="flex flex-col gap-2 py-1">
      <b className="whitespace-nowrap text-text tabular-nums">{amount}</b>
      {used !== null && limit !== null && (
        // The figure above says it; a native <progress> is drawn in the browser's green here.
        <span aria-hidden="true" className="block h-2 w-full min-w-22 overflow-hidden rounded-full bg-surface-subtle">
          <span
            className="block h-full rounded-full bg-data-blue"
            style={{ width: `${limit ? Math.min(100, (used / limit) * 100) : 100}%` }}
          />
        </span>
      )}
    </span>
  );
}

function Status({ state }: { state: UsageState }) {
  const t = useTranslations('planUsage.usage');
  if (state === 'unavailable') return <NotAvailable label={t('notAvailable')} />;
  const { tone, Icon } = states[state];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {t(`states.${state}`)}
    </Chip>
  );
}

function Source({ used }: { used: number | null }) {
  const t = useTranslations('planUsage.usage');
  return used === null ? (
    <ValueBasis basis="not-available" label={t('notAvailable')} />
  ) : (
    <ValueBasis basis="observed" label={t('observed')} />
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="grid size-7.5 shrink-0 place-items-center rounded-full bg-brand-subtle text-chip text-brand-text"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-body font-bold text-text">{title}</h3>
        <p className="text-meta text-text-2">{children}</p>
      </div>
    </li>
  );
}
