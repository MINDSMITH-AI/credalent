'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Chip, DataTable, ValueBasis, type ChipTone, type DataTableColumn } from '@credalent/ui';
import type { ReactNode } from 'react';
import type { DeliveryRow, HealthView, ServiceState, Waiting } from '../domain/health.ts';

// AIV-P5-023: "System health" at /ops/health, from the AHealth artboard (docs/01-design/artboards/AHealth.dc.html): the
// title and lead, the "Services", "Email delivery" and "Background work" cards. Deviations:
// - "Payments" reads "Not yet available": no count of attempted and failed payments is recorded (AIV-P4-005, the ticket);
// - a service with fewer than 5 finished attempts in 7 days also reads "Not yet available", never "Operational";
// - no "Their admin has been emailed the fix" line: it needs the sending-domain check (AIV-P5-021, #523, the ticket);
//   the line under "Email delivery" names each bouncing sender only;
// - "Delivered" is accepted for sending with no failure or bounce reported since; the column headers say "Observed" and
//   the time estimates "Projection" (AGENTS.md 1.7), which the artboard does not draw;
// - "Evidence request reminders still due today" for the artboard's "Reminders scheduled today": the other reminders are
//   worked out by sweeps when they go, so only these can be counted ahead;
// - no assistant panel (AIV-P2-070, #512) and no "Synthetic demo data" chip (the console shell has none).

type State = ServiceState['kind'];
const ICONS: Record<State, { tone: ChipTone; path: string }> = {
  operational: { tone: 'ok', path: 'm5 12.5 4.5 4.5L19 7.5' },
  degraded: { tone: 'warn', path: 'M12 3.5a8.5 8.5 0 1 1 0 17a8.5 8.5 0 0 1 0-17M12 7.5V12l3 2' },
  down: { tone: 'err', path: 'm6 6 12 12M18 6 6 18' },
  unavailable: { tone: 'neutral', path: 'M5 12h14' },
};

function StateChip({ state }: { state: ServiceState }) {
  const t = useTranslations('ops.health.state');
  const { tone, path } = ICONS[state.kind];
  return (
    <Chip
      tone={tone}
      icon={
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d={path} />
        </svg>
      }
    >
      {state.kind !== 'degraded'
        ? t(state.kind)
        : state.reason === 'senders'
          ? t('degraded.senders', { count: state.count })
          : t(`degraded.${state.reason}`)}
    </Chip>
  );
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <li className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-2.5">
    <span className="text-text-2">{label}</span>
    {children}
  </li>
);

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="font-display text-section text-text">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function HealthReport({ view }: { view: HealthView }) {
  const t = useTranslations('ops.health');
  const senders = view.emails.flatMap((r) => (r.kind === 'sender' ? [r.workspace] : []));
  const waiting = ({ count, minutes }: Waiting) => (
    <span className="flex items-center gap-2 font-bold tabular-nums">
      {count === 0 ? (
        count
      ) : minutes === null ? (
        t('work.unknown', { count })
      ) : (
        <>
          {t('work.estimate', { count, minutes })}
          <ValueBasis basis="projection" label={t('projection')} />
        </>
      )}
    </span>
  );
  return (
    <div className="flex flex-col gap-8">
      <Section id="health-services" title={t('services.title')}>
        <Card>
          <ul>
            {view.services.map(({ id, state }) => (
              <Line key={id} label={t(`services.${id}`)}>
                <StateChip state={state} />
              </Line>
            ))}
          </ul>
        </Card>
      </Section>
      <Section id="health-email" title={t('email.title')}>
        {senders.map((workspace) => (
          <p key={workspace} className="text-body text-text-2">
            {t('email.sender', { workspace })}
          </p>
        ))}
        <Delivery rows={view.emails} />
      </Section>
      <Section id="health-work" title={t('work.title')}>
        <Card>
          <ul>
            <Line label={t('work.cvs')}>{waiting(view.cvs)}</Line>
            <Line label={t('work.checks')}>{waiting(view.checks)}</Line>
            <Line label={t('work.reminders')}>
              <span className="font-bold tabular-nums">{view.remindersToday}</span>
            </Line>
          </ul>
        </Card>
      </Section>
    </div>
  );
}

function NameCell({ row }: { row: DeliveryRow }) {
  const t = useTranslations('ops.health');
  return row.kind === 'sender' ? t('email.allFrom', { workspace: row.workspace }) : t(`templates.${row.template}`);
}

function Share({ value }: { value: number }) {
  const t = useTranslations('ops.health');
  return <span className="tabular-nums">{t('percent', { value })}</span>;
}

const cells: (Omit<DataTableColumn<DeliveryRow>, 'header' | 'basis'> & {
  id: 'name' | 'delivered' | 'bounced';
})[] = [
  { id: 'name', nowrap: true, cell: (row) => <NameCell row={row} /> },
  { id: 'delivered', numeric: true, nowrap: true, cell: (row) => <Share value={row.delivered} /> },
  { id: 'bounced', numeric: true, nowrap: true, cell: (row) => <Share value={row.bounced} /> },
];

function Delivery({ rows }: { rows: DeliveryRow[] }) {
  const t = useTranslations('ops.health');
  const tc = useTranslations('tableCards');
  return (
    <DataTable
      caption={t('email.caption')}
      columns={cells.map((column) => ({
        ...column,
        header: t(`email.columns.${column.id}`),
        ...(column.id !== 'name' && { basis: { kind: 'observed' as const, label: t('observed') } }),
      }))}
      stackBelow={{
        title: 'name',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      rows={rows}
      getRowId={(row) => row.key}
      emptyMessage={t('email.empty')}
    />
  );
}
