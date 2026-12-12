'use client';
// AIV-P1-465 deviation: no artboard draws Remove from job or Restore to job here; placed as the ticket says until the canvas does.
// Deviation (AIV-P1-357): below 640 px the table is a stack of cards (DataTable `stackBelow`), which no artboard draws: the person heads the card; the suggested next step is its last, 44 px link, and the card is not itself a link.

import type { Messages } from '@credalent/i18n';
import type { ReactNode } from 'react';
import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Chip,
  IconChip,
  ArchiveIcon,
  ClockIcon,
  DataTable,
  EvidenceHighlight,
  FilterTabs,
  LevelMeter,
  PeopleIcon,
  ProvenanceTag,
  type DataTableColumn,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import {
  reviewsAnswer,
  rowsInView,
  shownColumns,
  shownViews,
  type InboxData,
  type InboxRow,
  type View,
} from '../domain/inbox.ts';
import type { InboxBulkView } from '../domain/bulk.ts';
import type { FirstPassView } from '../domain/firstPass.ts';
import { InboxBulk } from './InboxBulk.tsx';
import { InboxFirstPass } from './InboxFirstPass.tsx';

// AIV-P1-021: the Inbox, from its artboard (docs/01-design/artboards/Inbox.dc.html). Deviations, each for a later
// ticket or a rule:
// - the source tags are the shared Chip (a pill), not the artboard's 6 px square tag: no shared tag exists yet;
// - the views are the shared FilterTabs, as the ticket asks, not the artboard's pressed pill buttons; "CV needs a look"
//   (AIV-P1-267) is added: the CVs a person must read, linked from Add CVs;
// - the Select column, bulk bar and previews are AIV-P1-023 (InboxBulk.tsx lists its deviations);
// - AIV-P2-140: a "Was archived on 3 Dec 2026" flag, a neutral chip with the archive icon, for a person a new
//   application brought back from the archive; no artboard draws it;
// - flags (AIV-P1-022): "Applied to N jobs" is always the info chip (the artboard's warn for five roles has no rule
//   behind it); no "2 duplicates merged" flag (merging is AIV-P1-018, shown on the job's ranking); "The same CV sent to
//   all five jobs. Nothing to inspect yet." replaces the CV-only line only: beside a cited line it would be untrue;
// - "What it rests on" marks only the cited quotes found word for word in the line; a line with none is plain text,
//   and a line resting on CV text alone carries the shared claim tag, never the highlighter (AGENTS.md 1.6);
// - the suggested next step is a link to the person's evidence profile for that job, where its actions are, except
//   "Request evidence" (AIV-P1-466), which opens the shared request preview above the table: nothing is assessed or
//   sent from this table without that preview's confirm;
// - "Import candidates" opens Jobs: importing is per job (the Import artboard is a job's page);
// - no search field and no assistant panel: AIV-P1-049 and AIV-P2-E06, as in the shell;
// - AIV-P1-333: "Run first pass on N" (InboxFirstPass.tsx) sits above the views; a view with nobody in it is not
//   offered (the open one stays), and a column no shown row draws anything in is not drawn.

export type InboxView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      data: InboxData;
      view: View;
      rows: InboxRow[];
      total: number;
      onViewChange: (view: string) => void;
      onShowMore: () => void;
    };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<InboxRow>, 'header'> & { id: keyof Messages['inbox']['columns'] })[] = [
  { id: 'person', cell: (row) => <PersonCell row={row} /> },
  { id: 'appliedTo', cell: (row) => <AppliedToCell row={row} /> },
  { id: 'firstPass', cell: (row) => <FirstPassCell row={row} /> },
  { id: 'restsOn', cell: (row) => <RestsOnCell row={row} /> },
  { id: 'flags', cell: (row) => <FlagsCell row={row} /> },
  { id: 'nextStep', cell: (row) => <NextStepCell row={row} /> },
];

/** New applications, one row per person, strongest first pass first. Nobody is rejected or hidden (AGENTS.md 1.5). */
export function Inbox({
  view,
  bulk,
  firstPass,
  removePreview,
  request,
}: {
  view: InboxView;
  bulk?: InboxBulkView;
  firstPass?: FirstPassView;
  /** "Remove from job" (AIV-P1-465): its preview and outcome, rendered by the app beside the bulk bar's. */
  removePreview?: ReactNode;
  /**
   * A row's "Request evidence" (AIV-P1-466): its preview, rendered by the app above the table, and what opens it for the
   * row's person and job. Without it the step links to the profile.
   */
  request?: { onOpen: (row: InboxRow) => void; preview: ReactNode } | undefined;
}) {
  const t = useTranslations('inbox');
  const tc = useTranslations('tableCards');
  const ready = view.status === 'ready' ? view : null;
  const shown = shownColumns(ready?.rows ?? []);
  const columns = cells
    .filter((column) => shown.includes(column.id))
    .map((column) => ({
      ...column,
      header: t(`columns.${column.id}`),
      ...(column.id === 'nextStep' && { cell: nextStepCell(request?.onOpen) }),
    }));
  return (
    <div className="flex flex-col gap-4">
      {firstPass && <InboxFirstPass firstPass={firstPass} />}
      {removePreview}
      {request?.preview}
      {bulk && <InboxBulk bulk={bulk} />}
      {ready && ready.data.rows.length > 0 && (
        <FilterTabs
          label={t('viewsLabel')}
          tabs={shownViews(ready.data, ready.view).map((value) => ({
            value,
            label: t(`views.${value}`),
            count: rowsInView(ready.data, value).length,
          }))}
          value={ready.view}
          onValueChange={ready.onViewChange}
        />
      )}
      <DataTable
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'person',
          action: 'nextStep',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={ready?.rows ?? []}
        getRowId={(row) => row.personId}
        {...(bulk &&
          ready && {
            selection: {
              selectedIds: bulk.selectedIds,
              onSelectedIdsChange: bulk.onSelectedIdsChange,
              allLabel: t('bulk.selectAll', { count: ready.rows.length }),
              rowLabel: (row: InboxRow) => t('bulk.selectRow', { name: row.name ?? t('bulk.unnamed') }),
            },
          })}
        emptyMessage={ready && ready.data.rows.length > 0 ? t('emptyView') : t('empty')}
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
        {...(ready &&
          ready.rows.length > 0 && {
            footer: (
              <>
                <span>{t('footer', { shown: ready.rows.length, total: ready.total })}</span>
                {ready.rows.length < ready.total && (
                  <Button size="compact" onClick={ready.onShowMore}>
                    {t('showMore')}
                  </Button>
                )}
              </>
            ),
          })}
      />
    </div>
  );
}

function PersonCell({ row }: { row: InboxRow }) {
  const t = useTranslations();
  return (
    <>
      <span className="font-semibold">{row.name ?? t('ranking.unnamed')}</span>
      <span className="mt-1 flex flex-wrap gap-1">
        {row.sources.map((source) => (
          <Chip key={source}>{t(`addApplicants.sources.${source}`)}</Chip>
        ))}
      </span>
    </>
  );
}

function AppliedToCell({ row }: { row: InboxRow }) {
  const t = useTranslations('inbox');
  return (
    <>
      <span className="font-semibold">{row.jobTitle}</span>
      <span className="block text-meta text-text-2">
        {t(row.jobs > 1 ? 'jobsBestFit' : 'jobs', { count: row.jobs })}
      </span>
    </>
  );
}

// AIV-P1-022: each flag is an icon of one size; its word is the tooltip and the accessible name, so the column stays narrow.
function FlagsCell({ row }: { row: InboxRow }) {
  const t = useTranslations('inbox.flags');
  return (
    <span className="flex flex-wrap gap-1">
      {row.jobs > 1 && <IconChip tone="info" icon={<PeopleIcon />} label={t('severalJobs', { count: row.jobs })} />}
      {row.submittedAt && <IconChip tone="warn" icon={<ClockIcon />} label={t('submitted', { at: row.submittedAt })} />}
      {row.wasArchivedAt && <IconChip icon={<ArchiveIcon />} label={t('wasArchived', { at: row.wasArchivedAt })} />}
    </span>
  );
}

function FirstPassCell({ row }: { row: InboxRow }) {
  const t = useTranslations('inbox');
  const { firstPass } = row;
  if (firstPass.status !== 'done') return <span className="text-text-2">{t(`firstPass.${firstPass.status}`)}</span>;
  return (
    <>
      <LevelMeter
        level={firstPass.backed}
        of={firstPass.of}
        label={t('firstPass.backed', { backed: firstPass.backed, of: firstPass.of })}
      />
      <span className="block text-meta text-text-2">{t('firstPass.mustHaves')}</span>
    </>
  );
}

function RestsOnCell({ row }: { row: InboxRow }) {
  const t = useTranslations();
  if (row.firstPass.status !== 'done') return null;
  const { restsOn } = row.firstPass;
  if (restsOn === null) return <span className="text-text-2">{t('inbox.restsOn.unavailable')}</span>;
  if (restsOn.source === 'cv_only')
    return row.sameCv ? t('inbox.restsOn.sameCv', { count: row.jobs }) : t('inbox.restsOn.cvOnly');
  // A line on CV text alone is a claim: labelled so, never the highlighter (AGENTS.md 1.6, DESIGN.md).
  if (restsOn.claim)
    return (
      <>
        <ProvenanceTag provenance="claim" label={t('evidence.provenance.claim')} /> {restsOn.text}
      </>
    );
  // The highlighter marks only the words a source is quoted for, never the AI's own prose (DESIGN.md); one phrase, as
  // the artboard draws it.
  const cited = restsOn.citations.find(({ quote }) => quote !== '' && restsOn.text.includes(quote));
  if (!cited) return restsOn.text;
  const start = restsOn.text.indexOf(cited.quote);
  return (
    <EvidenceHighlight
      text={restsOn.text}
      citations={[{ start, end: start + cited.quote.length, sourceId: cited.itemId }]}
      markLabel={t('inbox.restsOn.markLabel')}
    />
  );
}

// The next step with the page's request opener, built outside render's component definitions.
const nextStepCell = (onRequest: ((row: InboxRow) => void) | undefined) => (row: InboxRow) => (
  <NextStepCell row={row} onRequest={onRequest} />
);

function NextStepCell({ row, onRequest }: { row: InboxRow; onRequest?: ((row: InboxRow) => void) | undefined }) {
  const t = useTranslations('inbox');
  if (row.firstPass.status !== 'done') return null;
  const review = reviewsAnswer(row);
  // AIV-P1-466: asking for evidence opens its preview here, without leaving the Inbox; nothing is sent until the person
  // confirms there (AGENTS.md 1.5).
  if (onRequest && !review && row.firstPass.nextStep === 'request_evidence')
    return (
      <Button
        size="compact"
        aria-label={t('requestFor', { name: row.name ?? t('bulk.unnamed') })}
        onClick={() => onRequest(row)}
      >
        {t('nextSteps.request_evidence')}
      </Button>
    );
  return (
    // profileHref builds the path from opaque ids, which typed routes cannot check.
    <Link
      href={`${profileHref(row.personId, row.jobId)}${review ? '#answers' : ''}` as Route}
      className={buttonClassName('secondary', 'compact')}
    >
      {review ? t('answered') : t(`nextSteps.${row.firstPass.nextStep}`)}
    </Link>
  );
}
