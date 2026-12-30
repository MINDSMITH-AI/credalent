'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  ButtonRow,
  Chip,
  DataTable,
  Pager,
  PreviewConfirmCard,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import { sendTime } from '@credalent/notifications';
import { Hourglass } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { importCounts } from '../domain/catalogueImport.ts';
import {
  audienceUnnamed,
  mayAgree,
  type MessagePreview,
  type SecondPersonView,
  type WaitingRequest,
} from '../domain/secondPerson.ts';
import { CatalogueDiff } from './CatalogueDiff.tsx';

const PAGE_SIZE = 10;

type Row = WaitingRequest & { label: string; askedBy: string; until: string; decide: ReactNode };
// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: 'what' | 'askedBy' | 'expires' | 'decision' })[] = [
  { id: 'what', cell: (row) => row.label },
  { id: 'askedBy', nowrap: true, cell: (row) => row.askedBy },
  { id: 'expires', nowrap: true, cell: (row) => row.until },
  { id: 'decision', actions: true, cell: (row) => row.decide },
];

/**
 * A message to more than 500 people as the second person reads it before "Agree" (AIV-P2-226): who it is for, how many
 * people that is now, how important, when, and every word it will show. A-NotifyNew draws only the asking side.
 */
function MessageInFull({ message }: { message: MessagePreview }) {
  const t = useTranslations('ops.secondPerson.message');
  const tm = useTranslations('ops.messages');
  const tp = useTranslations('pager');
  const zone = zoneLabel('Asia/Dubai');
  const [page, setPage] = useState(0);
  const names = message.workspaces;
  const pages = Math.max(1, Math.ceil(names.length / PAGE_SIZE));
  const shown = Math.min(page, pages - 1);
  const listed = names.slice(shown * PAGE_SIZE, (shown + 1) * PAGE_SIZE);
  const { replaces } = message;
  const rows: [string, ReactNode][] = [
    // A change: the planned message whose words and audience these replace, as it is stored now.
    ...(replaces
      ? [
          [
            t('replaces'),
            replaces.held
              ? t('replacesHeld', { title: replaces.title })
              : t('replacesPlanned', { title: replaces.title, at: replaces.sendAt, zone }),
          ] as [string, ReactNode],
        ]
      : []),
    [t('to'), message.roles.map((role) => tm(`role.${role}`)).join(', ')],
    [
      t('where'),
      message.scope === 'chosen'
        ? t('chosen', { count: names.length })
        : message.scope === 'problem'
          ? message.problem
            ? t(message.problem.fixed ? 'problemFixed' : 'problem', { title: message.problem.title })
            : t('problemGone')
          : tm(`scope.${message.scope}`),
    ],
    [
      t('people'),
      <span key="people" className="flex flex-wrap items-center gap-2">
        {tm('people', { count: message.count })}
        <ValueBasis basis="observed" label={tm('figures.observed')} />
      </span>,
    ],
    [t('importance'), `${tm(`kind.${message.kind}`)} · ${tm(`where.${message.kind}`)}`],
    [
      t('when'),
      // The form's day and time are Gulf time, as the write page shows them.
      message.at ? t('at', { at: sendTime(message.at, new Date(0)), zone }) : t('onAgree'),
    ],
    [tm('compose.titleLabel'), message.title],
    [t('text'), message.body],
    [tm('compose.button'), message.button],
    [tm('compose.opens'), tm(`compose.target.${message.target}`)],
  ];
  return (
    <section aria-label={t('title')} className="mt-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-text-2">{term}</dt>
            <dd className="break-words text-text">{value}</dd>
          </div>
        ))}
      </dl>
      {message.scope === 'chosen' && (
        // Every chosen workspace by name: the second person agrees to this list, not to a number.
        <div className="mt-3">
          <DataTable
            caption={t('workspaces')}
            columns={[{ id: 'name', header: t('workspace'), cell: (row: (typeof listed)[number]) => row.name }]}
            rows={listed}
            // The id, never the name: two workspaces may share one.
            getRowId={(row) => row.id}
            emptyMessage={t('noWorkspaces')}
            footer={
              <Pager
                page={shown}
                pages={pages}
                onPage={setPage}
                summary={tp('summary', {
                  from: shown * PAGE_SIZE + 1,
                  to: shown * PAGE_SIZE + listed.length,
                  total: names.length,
                })}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: shown + 1, pages })}
              />
            }
          />
        </div>
      )}
    </section>
  );
}

/*
 * The requests waiting for a second person, on the console home (AIV-P2-200, ADR-029 point 8). No artboard draws this
 * list (A-Roles names the rule, A-TeamInvite the button "Ask Sami to agree"), so it follows the shared rules: a table of
 * one-line rows, 10 a page, and the shared preview-confirm card for "Agree" and "Refuse", each showing what will happen.
 * The person who asked sees "Waiting for a second person" in place of the buttons, with "Take back" (AIV-P2-227) behind
 * the same card. Platform data only, and for a
 * company's places or owner (AIV-P2-205) what the second person must read before agreeing: the places before and after,
 * or who the owner is, when they were last active and who would replace them.
 */
export function SecondPersonRequests(view: SecondPersonView) {
  const t = useTranslations('ops.secondPerson');
  const tp = useTranslations('pager');
  const timeZone = useTimeZone();
  const at = (value: Date) => t('at', { value, timeZone: zoneLabel(timeZone) });
  const [page, setPage] = useState(0);
  const all = view.requests ?? [];
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const shown = Math.min(page, pages - 1);
  const what = (request: WaitingRequest) =>
    t(`what.${request.what}`, {
      subject: request.inKit
        ? t('inKit', { kit: request.subject ?? '' })
        : // A person who has left the team since the request was asked has no name to show.
          (request.subject ?? t(request.what.startsWith('team') ? 'unknownPerson' : 'unnamed')),
      to: request.to ?? '',
    });
  const rows: Row[] = all.slice(shown * PAGE_SIZE, (shown + 1) * PAGE_SIZE).map((request) => ({
    ...request,
    label: what(request),
    askedBy: request.askedByName ?? t('unknownPerson'),
    until: at(request.expiresAt),
    decide: request.mine ? (
      <div className="flex items-center justify-end gap-2">
        <Chip tone="neutral" icon={<Hourglass aria-hidden="true" className="size-3.5" />}>
          {t('waiting')}
        </Chip>
        <Button
          size="compact"
          variant="ghost"
          aria-label={t('takeBackLabel', { what: what(request) })}
          onClick={() => view.onOpen(request, 'withdraw')}
        >
          {t('takeBack')}
        </Button>
      </div>
    ) : (
      <ButtonRow
        cancel={
          <Button
            size="compact"
            variant="ghost"
            aria-label={t('refuseLabel', { what: what(request) })}
            onClick={() => view.onOpen(request, 'refuse')}
          >
            {t('refuse')}
          </Button>
        }
        main={
          <Button
            size="compact"
            aria-label={t('agreeLabel', { what: what(request) })}
            onClick={() => view.onOpen(request, 'agree')}
          >
            {t('agree')}
          </Button>
        }
      />
    ),
  }));
  const columns = cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }));
  const { open } = view;
  // The asker's own words for a failed take back: there is nothing for them to refuse.
  const failed = open?.decision === 'withdraw' ? 'errors.takeBackFailed' : 'errors.failed';
  return (
    <section aria-labelledby="ops-second-person" className="flex flex-col gap-3">
      <h2 id="ops-second-person" className="font-display text-section text-text">
        {t('title')}
      </h2>
      <DataTable
        caption={t('title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        emptyMessage={t('empty')}
        {...(view.requests === null && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
        footer={
          <Pager
            page={shown}
            pages={pages}
            onPage={setPage}
            summary={tp('summary', {
              from: shown * PAGE_SIZE + 1,
              to: shown * PAGE_SIZE + rows.length,
              total: all.length,
            })}
            label={tp('label')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: shown + 1, pages })}
          />
        }
      />
      <PreviewConfirmCard
        title={open ? t(`${open.decision}Title`, { what: what(open.request) }) : ''}
        open={open !== null}
        onOpenChange={(next) => !next && view.onClose()}
        closeLabel={t('close')}
        confirmLabel={t(open?.decision === 'withdraw' ? 'takeBack' : (open?.decision ?? 'agree'))}
        pendingLabel={t('pending')}
        cancelLabel={t('cancel')}
        errorMessage={t(failed)}
        consequence={open && t(`${open.decision}Consequence`)}
        confirmDisabled={open?.decision === 'agree' && !mayAgree(open.request, view.preview)}
        onConfirm={view.onConfirm}
        onCancel={() => {}}
      >
        {open && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-text-2">{t('columns.askedBy')}</dt>
            <dd>{open.request.askedByName ?? t('unknownPerson')}</dd>
            <dt className="text-text-2">{t('asked')}</dt>
            <dd>{at(open.request.askedAt)}</dd>
            {open.request.reason && (
              <>
                <dt className="text-text-2">{t('reason')}</dt>
                <dd>
                  {open.request.reason}
                  {open.request.membersSeeReason && <p className="text-meta text-text-2">{t('membersSeeReason')}</p>}
                </dd>
              </>
            )}
          </dl>
        )}
        {open && view.preview === 'loading' && (
          <output className="mt-4 block text-text-2">{t('preview.loading')}</output>
        )}
        {open && (view.preview === 'failed' || (typeof view.preview === 'object' && view.preview.refused)) && (
          <p role="alert" className="mt-4 text-err-text">
            {t(
              view.preview === 'failed'
                ? 'preview.failed'
                : open.request.what.startsWith('message')
                  ? 'preview.messageRefused'
                  : 'preview.refused',
            )}
          </p>
        )}
        {open && typeof view.preview === 'object' && view.preview.message && (
          <MessageInFull message={view.preview.message} />
        )}
        {open && typeof view.preview === 'object' && view.preview.message && audienceUnnamed(view.preview.message) && (
          <p role="alert" className="mt-4 text-err-text">
            {t('preview.problemGone')}
          </p>
        )}
        {open && typeof view.preview === 'object' && view.preview.changes && (
          <section aria-label={t('preview.title')} className="mt-4 flex flex-col gap-3">
            <p className="font-bold text-text">{t('preview.counts', importCounts(view.preview.changes))}</p>
            <CatalogueDiff changes={view.preview.changes} />
          </section>
        )}
        {open && typeof view.preview === 'object' && !view.preview.refused && view.preview.places && (
          <dl aria-label={t('preview.title')} className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-text-2">{t('preview.places.places')}</dt>
            <dd>{t('preview.places.fromTo', { from: view.preview.places.from, to: view.preview.places.to })}</dd>
            <dt className="text-text-2">{t('preview.places.used')}</dt>
            <dd>{view.preview.places.used}</dd>
            {view.preview.places.amounts && (
              <>
                <dt className="text-text-2">
                  {t('preview.places.nextInvoice', {
                    date: new Date(`${view.preview.places.amounts.renewsOn}T00:00:00Z`),
                  })}
                </dt>
                <dd>
                  {t('preview.places.amounts', {
                    current: formatMoney(view.preview.places.amounts.currentNext, defaultLocale),
                    next: formatMoney(view.preview.places.amounts.next, defaultLocale),
                  })}
                </dd>
              </>
            )}
          </dl>
        )}
        {open && typeof view.preview === 'object' && !view.preview.refused && view.preview.owner && (
          <>
            <dl aria-label={t('preview.title')} className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-text-2">{t('preview.owner.current')}</dt>
              <dd>{view.preview.owner.current?.name ?? t('unknownPerson')}</dd>
              <dt className="text-text-2">{t('preview.owner.lastActive')}</dt>
              <dd>
                {view.preview.owner.current?.lastActiveAt
                  ? at(view.preview.owner.current.lastActiveAt)
                  : t('preview.owner.never')}
              </dd>
              <dt className="text-text-2">{t('preview.owner.next')}</dt>
              <dd>{view.preview.owner.next ?? t('unknownPerson')}</dd>
            </dl>
            <p className="mt-3 text-text">{t('preview.owner.then', { days: view.preview.owner.waitDays })}</p>
          </>
        )}
        {view.error && (
          <p role="alert" className="mt-3 text-err-text">
            {t(view.error === 'failed' ? failed : `errors.${view.error}`)}
          </p>
        )}
      </PreviewConfirmCard>
    </section>
  );
}
