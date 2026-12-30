'use client';

import { PLATFORM_ACTIONS, type PlatformAction } from '@credalent/audit';
import { defaultLocale, formatMoney, type Messages } from '@credalent/i18n';
import { useFormatter, useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Avatar,
  Button,
  buttonClassName,
  Chip,
  DataTable,
  FieldError,
  IconButton,
  Input,
  Label,
  Pager,
  Toolbar,
  ToolbarSearch,
  ToolbarSelect,
  type ChipTone,
  type DataTableColumn,
} from '@credalent/ui';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  Pencil,
  Plus,
  Terminal,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';
import Form from 'next/form';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, type FormEvent, type MouseEvent, type Ref } from 'react';
import { auditHref, auditQuery, type AuditLogView, type AuditRow, type BadDays } from '../domain/audit.ts';
import { idEnding } from '../domain/subscriptions.ts';
import { workspaceHref } from '../domain/workspaces.ts';

const EXAMPLE_DAY = new Date('2026-12-08T00:00:00Z');

/** From and To, checked at submit by the page's controller; absent while loading or after an error. */
type DateCheck = {
  invalid: BadDays;
  formRef: Ref<HTMLFormElement>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClear: (event: MouseEvent<HTMLElement>) => void;
};

type ColumnId = keyof Messages['ops']['audit']['columns'];
type ValueKey = keyof Messages['ops']['audit']['values'];
type Value = string | number | boolean | null | undefined;
/** Values that are money in minor units, by the key that holds their currency, and rates in basis points. */
const MONEY_CURRENCY_KEY: Record<string, string> = {
  subscriptionTotalMinor: 'subscriptionCurrency',
  planPriceMinor: 'planCurrency',
  planYearlyPriceMinor: 'planCurrency',
  planExtraMemberMinor: 'planCurrency',
};
const RATE_KEYS = new Set(['subscriptionVatBp', 'vatRateBp']);
/** Where the word for a stored code is, under `ops`, by the key that holds it. */
const CODE_LABELS: Record<string, (code: string) => string[]> = {
  status: (code) => [`workspaces.status.${code}`, `support.statuses.${code}`],
  operatorRole: (code) => [`team.roles.${code}.name`],
  operatorAction: (code) => [`team.actions.${code}`],
  section: (code) => [`supportSetup.sections.${code}`],
  planAudience: (code) => [`audit.codes.audience.${code}`],
  planPricing: (code) => [`audit.codes.pricing.${code}`],
  planStatus: (code) => [`plans.status.${code}`],
  planVisibility: (code) => [`plans.visibility.${code}`],
  planEligibility: (code) => [`plans.eligibility.${code}`],
  planVat: (code) => [`plans.vat.${code}`],
  planPeriod: (code) => [`plans.periods.${code}`],
  subscriptionPeriod: (code) => [`plans.periods.${code}`],
  subscriptionPayment: (code) => [`audit.codes.payment.${code}`],
  vatTreatment: (code) => [`audit.codes.vatTreatment.${code}`],
};

const cells: (Omit<DataTableColumn<AuditRow>, 'header'> & { id: ColumnId })[] = [
  { id: 'time', nowrap: true, cell: (row) => <TimeCell row={row} /> },
  { id: 'operator', nowrap: true, cell: (row) => <OperatorCell row={row} /> },
  { id: 'action', nowrap: true, cell: (row) => <ActionName action={row.action} /> },
  { id: 'target', nowrap: true, cell: (row) => <TargetCell row={row} /> },
  { id: 'change', nowrap: true, cell: (row) => <ChangeSummary row={row} /> },
];

/** The arrow at a row's end: opens its reason, whole record id and every changed value below it. */
export const detailsColumn = <Row extends { id: string }>(
  header: string,
  label: (open: boolean) => string,
  /** The accessible name: the label, then which entry (ten rows would else read the same). */
  name: (open: boolean, row: Row) => string,
  openId: string | null,
  onToggle: (id: string) => void,
): DataTableColumn<Row> => ({
  id: 'details',
  header,
  actions: true,
  cell: (row) => {
    const open = row.id === openId;
    const Icon = open ? ChevronDown : ChevronRight;
    return (
      <IconButton
        variant="ghost"
        label={label(open)}
        aria-label={name(open, row)}
        aria-expanded={open}
        icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
        onClick={() => onToggle(row.id)}
      />
    );
  },
});

/** An action's colour and icon, by its verb; the word beside them is its name (colour never alone, DESIGN.md). */
const ACTION_LOOKS: [RegExp, ChipTone, LucideIcon][] = [
  [/console_opened$/, 'neutral', Terminal],
  [/workspace_viewed$/, 'info', Layers],
  [/published$|put_on_sale$/, 'ok', Upload],
  [/approved$|reactivated$|granted$|merged$/, 'ok', Check],
  [/rejected$|suspended$|discarded$|removed$|retired$|cleared$/, 'err', X],
  [/added$|created$/, 'info', Plus],
  [/edited$|changed$|extended$/, 'warn', Pencil],
];

/**
 * The platform audit log (AIV-P2-054, ADR-012 point 8): who did what, to which record and why, newest first, 10 a page.
 * Filters are a GET form, so the URL holds only an action key, opaque ids and UTC days (AGENTS.md 1.2). Operators show by
 * display name; never an email and never candidate data.
 * Deviations from the console spec: the log pages by the last entry (keyset) and has no page count, so the shared Pager
 * shows no page count and Previous returns to the first page.
 * Layout from the owner's mockup of 24 Dec 2026 (AIV-P1-728): one-height rows of 10 a page, the action as a chip, the
 * changes as a count, and the reason and every value behind the row's arrow. Not ported, each for a reason:
 * - Export CSV and a total count ("1–8 of 46"): AIV-P5-065 (#1384), which adds the export and the count.
 * - Numbered pages and rows per page: keyset paging has no count (above).
 * - One date range picker and a time zone select: there is no shared range picker, and the log is bucketed by UTC day,
 *   so From and To stay two typed days in UTC (AIV-P1-353).
 * - Seconds in the time and the sort arrow: the time token has no seconds, and the log is newest first only.
 */
export function AuditLog({ filters, table, dates }: AuditLogView & { dates?: DateCheck }) {
  const invalid = dates?.invalid ?? filters?.invalid ?? {};
  const bad = Boolean(invalid.from || invalid.to);
  const t = useTranslations('ops.audit');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const format = useFormatter();
  const zone = zoneLabel(useTimeZone());
  const [openId, setOpenId] = useState<string | null>(null);
  const columns = [
    ...cells.map((column) => ({ ...column, header: t(`columns.${column.id}`, { zone }) })),
    detailsColumn<AuditRow>(
      t('columns.details'),
      (open) => t(open ? 'hideDetails' : 'showDetails'),
      (open, row) =>
        t('detailsOf', {
          label: t(open ? 'hideDetails' : 'showDetails'),
          action: t(`actionNames.${row.action}`),
          at: row.occurredAt,
          zone,
        }),
      openId,
      (id) => setOpenId((was) => (was === id ? null : id)),
    ),
  ];
  // A day field shows and reads the full-date token's format ("8 December 2026"); the URL keeps the ISO day.
  const dayField = (name: 'from' | 'to') => {
    const iso = filters?.params[name];
    return {
      name,
      type: 'text',
      autoComplete: 'off',
      id: `ops-audit-${name}`,
      className: 'w-44 max-md:w-full',
      placeholder: format.dateTime(EXAMPLE_DAY, 'fullDate'),
      defaultValue: iso ? format.dateTime(new Date(`${iso}T00:00:00Z`), 'fullDate') : '',
      ...(invalid[name] && { 'aria-invalid': true, 'aria-describedby': `ops-audit-${name}-error` }),
    } as const;
  };
  const ready = table.status === 'ready' ? table : null;
  const page = filters?.params.cursor || ready?.firstHref ? 1 : 0;

  return (
    <div className="flex flex-col gap-4">
      {filters && (
        <search>
          <Form
            {...(dates && { ref: dates.formRef, onSubmit: dates.onSubmit })}
            action="/ops/audit"
            aria-label={t('filters')}
            // Uncontrolled fields: a new URL starts a new form with its values.
            key={auditQuery(filters.params)}
            className="flex flex-col gap-4"
          >
            <Toolbar
              label={t('filters')}
              end={
                <>
                  <ToolbarSearch
                    name="target"
                    label={t('target')}
                    maxLength={36}
                    spellCheck={false}
                    autoComplete="off"
                    // The browser submits an opaque id only, so typed text never reaches the URL.
                    pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                    title={t('targetHint')}
                    aria-describedby="ops-audit-target-hint"
                    defaultValue={filters.params.target ?? ''}
                  />
                  <FormSelect
                    name="action"
                    label={t('action')}
                    value={filters.params.action ?? ''}
                    options={[
                      { value: '', label: t('anyAction') },
                      ...PLATFORM_ACTIONS.map((action) => ({ value: action, label: t(`actionNames.${action}`) })),
                    ]}
                  />
                  <FormSelect
                    name="actor"
                    label={t('operator')}
                    value={filters.params.actor ?? ''}
                    options={[
                      { value: '', label: t('anyOperator') },
                      ...filters.operators.map(({ id, name }) => ({ value: id, label: name })),
                    ]}
                  />
                  {(['from', 'to'] as const).map((name) => (
                    <span key={name} className="flex items-center gap-2 max-md:w-full">
                      <Label htmlFor={`ops-audit-${name}`} className="whitespace-nowrap">
                        {t(name, { zone })}
                      </Label>
                      <Input {...dayField(name)} />
                      {invalid[name] && (
                        <FieldError id={`ops-audit-${name}-error`}>
                          {t('dayFormat', { example: format.dateTime(EXAMPLE_DAY, 'fullDate') })}
                        </FieldError>
                      )}
                    </span>
                  ))}
                  <Button type="submit" variant="secondary">
                    {t('apply')}
                  </Button>
                  <Link
                    href="/ops/audit"
                    className={buttonClassName('ghost')}
                    {...(dates && { onClick: dates.onClear })}
                  >
                    {t('clear')}
                  </Link>
                </>
              }
            />
            <p id="ops-audit-target-hint" className="sr-only">
              {t('targetHint')}
            </p>
          </Form>
        </search>
      )}
      <DataTable
        fill
        caption={t('caption')}
        columns={columns}
        renderDetails={(row) => row.id === openId && <EntryDetails row={row} />}
        stackBelow={{
          title: 'action',
          action: 'details',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={bad ? [] : (ready?.rows ?? [])}
        getRowId={(row) => row.id}
        emptyMessage={bad ? t('badDays') : ready?.filtered ? t('noMatch') : t('empty')}
        loading={table.status === 'loading'}
        loadingLabel={t('loading')}
        {...(table.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: table.onRetry },
        })}
        footer={
          !bad &&
          ready &&
          (ready.nextHref || page > 0) && (
            <Pager
              page={page}
              pages={ready.nextHref ? page + 2 : page + 1}
              // shortcut: keyset paging keeps no earlier cursor, so Previous goes to the first page and the count is
              // "this page and the next"; carry the cursor trail in the URL if operators need the exact page.
              hrefFor={(to) =>
                to > page && ready.nextHref
                  ? ready.nextHref
                  : (ready.firstHref ?? auditHref({ ...filters?.params, cursor: undefined }))
              }
              renderLink={(href, props) => <Link href={href as Route} prefetch={false} {...props} />}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              // Keyset paging knows no page count, so no "Page N of M" is claimed (AIV-P1-694).
              status=""
            />
          )
        }
      />
    </div>
  );
}

/** A select with its label inside that submits with the GET form: the shared ToolbarSelect plus a hidden field. */
function FormSelect({
  name,
  label,
  value: initial,
  options,
}: {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ToolbarSelect label={label} value={value} options={options} onValueChange={setValue} />
      {/* An empty value is dropped by the page, so a cleared filter leaves the URL clean. */}
      <input type="hidden" name={name} value={value} />
    </>
  );
}

function ActionName({ action }: { action: PlatformAction }) {
  const t = useTranslations('ops.audit');
  const [, tone, Icon] = ACTION_LOOKS.find(([verb]) => verb.test(action)) ?? [null, 'neutral' as const, Pencil];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {t(`actionNames.${action}`)}
    </Chip>
  );
}

function TimeCell({ row }: { row: AuditRow }) {
  const t = useTranslations('ops.audit');
  const zone = zoneLabel(useTimeZone());
  return (
    <>
      <span className="font-bold text-text">{t('day', { at: row.occurredAt })}</span>{' '}
      <span className="text-meta text-text-2">{t('clock', { at: row.occurredAt, zone })}</span>
    </>
  );
}

function OperatorCell({ row }: { row: AuditRow }) {
  const t = useTranslations('ops.audit');
  return (
    <span className="flex items-center gap-3">
      <Avatar name={row.operatorName ?? ''} />
      {row.operatorName ?? <span className="text-text-2">{t('noName')}</span>}
    </span>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
/** An opaque id as a row shows it: its first eight characters. The whole id is in the row's details. */
const shortId = (id: string) => (UUID.test(id) ? `#${id.slice(0, 8).toUpperCase()}` : id);

function TargetCell({ row }: { row: AuditRow }) {
  const t = useTranslations('ops.audit');
  // A catalogue entry names its version in `after`: the version number is not an opaque id (ADR-013 point 14).
  const catalogueVersion = row.after?.['catalogueVersion'];
  if (!row.subject && typeof catalogueVersion === 'number')
    return <span className="whitespace-nowrap">{t('catalogueVersion', { version: catalogueVersion })}</span>;
  if (!row.subject)
    return row.action === 'ops.console_opened' ? t('console') : <span className="text-text-2">{t('none')}</span>;
  // A candidate's account is named by the end of its id only: the console never shows a whole candidate id (ADR-012 point 7).
  if (row.subject.type === 'candidate_account')
    return <span className="whitespace-nowrap">{t('accountEnding', { ending: idEnding(row.subject.id) })}</span>;
  if (row.subject.type !== 'workspace') return <span className="font-mono text-meta">{shortId(row.subject.id)}</span>;
  return (
    // No prefetch: opening a workspace is recorded on the server (ADR-012), so only a real visit may render it.
    <Link
      href={workspaceHref(row.subject.id)}
      prefetch={false}
      className="text-text underline underline-offset-2 hover:text-text-2"
    >
      {t('workspace', { id: shortId(row.subject.id) })}
    </Link>
  );
}

/** A changed value in words: money in its currency, a rate as a percent, a status by its name. */
function useChanges(row: AuditRow) {
  const t = useTranslations('ops.audit');
  const tOps = useTranslations('ops');
  const format = useFormatter();
  // Writers also record values that stayed the same (a plan's name and currency on every edit): those are not changes.
  const keys = [...new Set([...Object.keys(row.before ?? {}), ...Object.keys(row.after ?? {})])].filter(
    (key) => !(row.before && row.after && row.before[key] === row.after[key]),
  );
  const show = (key: string, value: Value) => {
    if (value === null || value === undefined) return t('none');
    if (typeof value === 'boolean') return t(value ? 'values.on' : 'values.off');
    if (typeof value === 'number') {
      // An amount in minor units is shown as money in its own currency, a rate in basis points as a percent; never as a count.
      const currency = MONEY_CURRENCY_KEY[key] ? (row.after ?? row.before)?.[MONEY_CURRENCY_KEY[key]] : undefined;
      if (typeof currency === 'string') return formatMoney({ amountMinor: value, currency }, defaultLocale);
      if (RATE_KEYS.has(key)) return format.number(value / 10_000, { style: 'percent', maximumFractionDigits: 2 });
      return t('values.count', { count: value });
    }
    // A stored code reads as the console's own word for it; anything else as written.
    const path = CODE_LABELS[key]?.(value).find((each) => tOps.has(each as 'title'));
    return path ? tOps(path as 'title') : value;
  };
  return keys.map((key) => ({
    key,
    text: t('change', {
      field: t.has(`values.${key}` as `values.${ValueKey}`) ? t(`values.${key}` as `values.${ValueKey}`) : key,
      before: show(key, row.before?.[key]),
      after: show(key, row.after?.[key]),
    }),
  }));
}

/** The row's one line: nothing changed, the one change in words, or how many values changed. */
function ChangeSummary({ row }: { row: AuditRow }) {
  const t = useTranslations('ops.audit');
  const changes = useChanges(row);
  if (row.withheld) return <span className="text-text-2">{t('withheld')}</span>;
  if (changes.length === 0) return <span className="text-text-2">{t('noChange')}</span>;
  const [only] = changes;
  // One line in the row; the whole change is the tooltip and in the details.
  return changes.length === 1 && only ? (
    <span className="block max-w-xs truncate" title={only.text}>
      {only.text}
    </span>
  ) : (
    t('fields', { count: changes.length })
  );
}

/** Behind the row's arrow: the reason, the whole record id (never a candidate account's) and every changed value. */
function EntryDetails({ row }: { row: AuditRow }) {
  const t = useTranslations('ops.audit');
  const changes = useChanges(row);
  const none = <span className="text-text-2">{t(row.withheld ? 'withheld' : 'none')}</span>;
  const term = 'text-label text-text';
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-body">
      <dt className={term}>{t('columns.reason')}</dt>
      <dd>{row.note && !row.withheld ? row.note : none}</dd>
      {row.subject && row.subject.type !== 'candidate_account' && (
        <>
          <dt className={term}>{t('target')}</dt>
          <dd className="font-mono text-meta break-all">{row.subject.id}</dd>
        </>
      )}
      <dt className={term}>{t('columns.change')}</dt>
      <dd>
        {changes.length && !row.withheld ? (
          <ul className="flex flex-col gap-1">
            {changes.map(({ key, text }) => (
              <li key={key}>{text}</li>
            ))}
          </ul>
        ) : (
          none
        )}
      </dd>
    </dl>
  );
}
