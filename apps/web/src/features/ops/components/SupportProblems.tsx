'use client';

// Known problems on the console (AIV-P2-189): the band of A-Support.dc.html, "Part of a problem" of A-Ticket.dc.html,
// the new-problem form and the problem's page. Deviations:
// - "See the problem" and "Answer all N" open the problem's page: the artboard points at the health page (#527) and the
//   message form (AIV-P2-190), neither built.
// - "Answer all N" on the band is secondary: the list's one primary button is "New request for a customer" (DESIGN.md).
// - No artboard draws the problem's page or the form: they are the shared Card, Dialog and preview.
// - A problem starts when it is opened here; there is no field to back-date it.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { SUBJECTS, type Subject } from '@credalent/support';
import {
  Button,
  buttonClassName,
  Card,
  Chip,
  DataTable,
  Dialog,
  DialogClose,
  Breadcrumb,
  DialogFooter,
  Field,
  Input,
  PageHeader,
  Pager,
  PreviewConfirmCard,
  Select,
  SuccessBanner,
  Textarea,
  Tile,
  type DataTableColumn,
} from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';
import {
  afterColon,
  problemHref,
  requestHref,
  type GroupView,
  type ProblemFormView,
  type ProblemView,
  type SupportDetail,
  type SupportProblem,
  type SupportProblemDetail,
} from '../domain/support.ts';
import { SupportError } from './SupportParts.tsx';

const PAGE = 10;

type RequestRow = { id: string; number: string; title: string; from: string; state: string };
const requestCells: (Omit<DataTableColumn<RequestRow>, 'header'> & { id: 'number' | 'request' | 'from' | 'state' })[] =
  [
    { id: 'number', nowrap: true, cell: (r) => r.number },
    {
      id: 'request',
      cell: (r) => (
        <Link
          href={requestHref(r.id) as Route}
          title={r.title}
          className="block max-w-80 truncate font-bold text-text underline"
        >
          {r.title}
        </Link>
      ),
    },
    { id: 'from', nowrap: true, cell: (r) => r.from },
    { id: 'state', nowrap: true, cell: (r) => r.state },
  ];

const Warning = () => (
  <Tile tone="warn">
    <TriangleAlert aria-hidden="true" className="size-4.5" />
  </Tile>
);

export function ProblemBands({ problems }: { problems: SupportProblem[] }) {
  const t = useTranslations('ops.support.problem');
  const zone = zoneLabel(useTimeZone());
  return problems.map((problem) => (
    <Card
      as="section"
      key={problem.id}
      aria-labelledby={`problem-${problem.id}`}
      contentClassName="flex flex-wrap items-center gap-3"
    >
      <Warning />
      <div className="min-w-60 flex-1">
        <h2 id={`problem-${problem.id}`} className="text-card text-text">
          {t('band', { count: problem.openRequests, title: afterColon(problem.title) })}
        </h2>
        <p className="text-body wrap-anywhere text-text-2">
          {problem.status === 'fixed'
            ? t('untold', { count: problem.pendingWorkspaces })
            : `${t('started', { at: problem.startedAt, zone, text: problem.text })} ${t('answerOnce')}`}
        </p>
      </div>
      <Link href={problemHref(problem.id) as Route} className={buttonClassName('secondary')}>
        {t('see')}
      </Link>
      {problem.status === 'open' && problem.openRequests > 0 && (
        <Link href={`${problemHref(problem.id)}#answer` as Route} className={buttonClassName('secondary')}>
          {t('answerAll', { count: problem.openRequests })}
        </Link>
      )}
    </Card>
  ));
}

export function ProblemDialog({ view }: { view: ProblemFormView }) {
  const t = useTranslations('ops.support.problem');
  const ts = useTranslations('ops.support');
  const tc = useTranslations('ops.support.dialog');
  const { form } = view;
  return (
    <Dialog title={t('dialogTitle')} closeLabel={tc('close')} open={view.open} onOpenChange={view.onOpenChange}>
      {form && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            view.onSubmit();
          }}
        >
          <Field label={t('name')}>
            {(control) => (
              <Input
                {...control}
                required
                maxLength={100}
                value={form.title}
                onChange={(e) => view.onChange({ title: e.target.value })}
              />
            )}
          </Field>
          <Field label={t('subject')}>
            {(control) => (
              <Select
                {...control}
                value={form.subject}
                onChange={(e) => view.onChange({ subject: e.target.value as Subject })}
              >
                {SUBJECTS.map((subject) => (
                  <option key={subject} value={subject}>
                    {ts(`subjects.${subject}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('text')} help={t('public')}>
            {(control) => (
              <Textarea
                {...control}
                required
                rows={3}
                maxLength={500}
                value={form.text}
                onChange={(e) => view.onChange({ text: e.target.value })}
              />
            )}
          </Field>
          <DialogFooter
            cancel={
              <DialogClose asChild>
                <Button variant="secondary">{tc('cancel')}</Button>
              </DialogClose>
            }
            main={
              <Button variant="primary" type="submit" disabled={view.pending}>
                {t('open')}
              </Button>
            }
          >
            <SupportError error={view.error} />
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}

/** "Part of a problem" on a request: the one it is in, or a choice of the open ones. */
export function ProblemCard({ request, view }: { request: SupportDetail; view: GroupView }) {
  const t = useTranslations('ops.support.problem');
  const zone = zoneLabel(useTimeZone());
  const { problem, openProblems } = request;
  const addable = !problem && request.status !== 'closed' && openProblems.length > 0;
  if (!problem && !addable) return null;
  return (
    <Card as="section" level={2} title={t('part')} contentClassName="flex flex-col gap-3">
      {problem ? (
        <>
          <div className="flex items-center gap-3">
            <Warning />
            <div className="min-w-0">
              <Link href={problemHref(problem.id) as Route} className="font-bold wrap-anywhere text-text underline">
                {problem.title}
              </Link>
              <p className="text-meta text-text-2">
                {t('since', { count: problem.openRequests, at: problem.startedAt, zone })}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {problem.status === 'open' && problem.openRequests > 0 && (
              <Link href={`${problemHref(problem.id)}#answer` as Route} className={buttonClassName('secondary')}>
                {t('answerAll', { count: problem.openRequests })}
              </Link>
            )}
            <Button variant="ghost" disabled={view.pending} onClick={view.onRemove}>
              {t('remove')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Select aria-label={t('choose')} value={view.choice} onChange={(e) => view.onChoice(e.target.value)}>
            <option value="">{t('choose')}</option>
            {openProblems.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </Select>
          <Button variant="secondary" disabled={view.pending || !view.choice} onClick={view.onAdd}>
            {t('add')}
          </Button>
        </>
      )}
      <SupportError error={view.error} />
    </Card>
  );
}

export function ProblemPage({ problem, view }: { problem: SupportProblemDetail; view: ProblemView }) {
  const t = useTranslations('ops.support.problem');
  const ts = useTranslations('ops.support');
  const tr = useTranslations('ops.support.request');
  const tc = useTranslations('ops.support.dialog');
  const tp = useTranslations('pager');
  const tt = useTranslations('tableCards');
  const zone = zoneLabel(useTimeZone());
  const [page, setPage] = useState(0);
  const open = problem.requests.filter((r) => r.status !== 'closed');
  const numbers = new Map(problem.requests.map((r) => [r.id, r.number]));
  const fixed = problem.status === 'fixed';
  const untold = fixed && problem.pendingWorkspaces > 0;
  const pages = Math.max(1, Math.ceil(problem.requests.length / PAGE));
  const at = Math.min(page, pages - 1);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={tr('breadcrumb')}
            items={[
              <Link key="support" href="/ops/support">
                {ts('title')}
              </Link>,
              problem.title,
            ]}
          />
        }
        title={problem.title}
        // The chip sits here: the header hides its actions while they hold no control, as after "Mark as fixed".
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Chip tone={fixed ? 'ok' : 'warn'} icon={<TriangleAlert aria-hidden="true" />}>
              {t(fixed ? 'fixedChip' : 'openChip')}
            </Chip>
            {t('description', { at: problem.startedAt, zone })}
          </span>
        }
        actions={
          <>
            {(!fixed || untold) && (
              <PreviewConfirmCard
                title={t(untold ? 'tellTitle' : 'fixTitle')}
                trigger={<Button variant="secondary">{t(untold ? 'tell' : 'fix')}</Button>}
                open={view.fixOpen}
                onOpenChange={view.onFixOpenChange}
                closeLabel={tc('close')}
                confirmLabel={t(untold ? 'tell' : 'fix')}
                pendingLabel={t('fixing')}
                cancelLabel={tc('cancel')}
                errorMessage={t('fixFailed')}
                onConfirm={view.onFix}
                onCancel={() => {}}
              >
                <p>{t(untold ? 'tellBody' : 'fixBody')}</p>
              </PreviewConfirmCard>
            )}
          </>
        }
      />
      {untold && <p className="text-body text-warn-text">{t('untold', { count: problem.pendingWorkspaces })}</p>}
      <SuccessBanner>
        {view.result &&
          [
            t('answered', { count: view.result.answered }),
            view.result.refused.length > 0 &&
              t('refused', {
                list: view.result.refused
                  .map((r) => t('refusedItem', { number: numbers.get(r.requestId) ?? '', reason: r.reason }))
                  .join(', '),
              }),
          ]
            .filter(Boolean)
            .join(' ')}
      </SuccessBanner>
      <Card as="section" level={2} title={t('text')}>
        <p className="text-body whitespace-pre-wrap wrap-anywhere text-text">{problem.text}</p>
      </Card>
      <Card as="section" level={2} title={t('requests')}>
        <DataTable
          caption={t('requests')}
          columns={requestCells.map((cell) => ({ ...cell, header: t(`columns.${cell.id}`) }))}
          rows={problem.requests.slice(at * PAGE, (at + 1) * PAGE).map((r) => ({
            ...r,
            title: r.title ?? ts('removed'),
            from: r.candidate ? ts('candidate', { ending: r.candidate }) : (r.company ?? ts('noCompany')),
            state: ts(`statuses.${r.status}`),
          }))}
          getRowId={(r) => r.id}
          emptyMessage={t('none')}
          stackBelow={{
            title: 'request',
            sortLabel: tt('sortLabel'),
            ascendingLabel: tt('ascending'),
            descendingLabel: tt('descending'),
          }}
          footer={
            pages > 1 && (
              <Pager
                page={at}
                pages={pages}
                onPage={setPage}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: at + 1, pages })}
              />
            )
          }
        />
      </Card>
      <div id="answer">
        <Card as="section" level={2} title={t('answerTitle')} contentClassName="flex flex-col gap-3">
          {open.length === 0 ? (
            <p className="text-meta text-text-2">{t('nothingToAnswer')}</p>
          ) : (
            <>
              <Field label={t('answer')} help={t('answerHelp')}>
                {(control) => (
                  <Textarea
                    {...control}
                    rows={4}
                    maxLength={5000}
                    value={view.answer}
                    onChange={(e) => view.onAnswerChange(e.target.value)}
                  />
                )}
              </Field>
              <SupportError error={view.error} />
              <div>
                <PreviewConfirmCard
                  title={t('preview', { count: open.length })}
                  trigger={
                    <Button variant="primary" disabled={!view.answer.trim()}>
                      {t('answerAll', { count: open.length })}
                    </Button>
                  }
                  open={view.answerOpen}
                  onOpenChange={view.onAnswerOpenChange}
                  closeLabel={tc('close')}
                  confirmLabel={t('confirm', { count: open.length })}
                  pendingLabel={t('sending')}
                  cancelLabel={tc('cancel')}
                  errorMessage={t('sendFailed')}
                  onConfirm={view.onAnswer}
                  onCancel={() => {}}
                >
                  <p className="font-bold">{t('previewTo', { numbers: open.map((r) => r.number).join(', ') })}</p>
                  <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{view.answer.trim()}</p>
                </PreviewConfirmCard>
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
