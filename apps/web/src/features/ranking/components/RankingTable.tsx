'use client';
// AIV-P1-563 adds a separate skill assessment to this artboard. The default rank stays competency-only.
// AIV-P1-034, ranking redesign (owner-approved, 15 Dec 2026): the one candidate review table. It replaces R-Ranking
// 5.1's ranked list and the table that repeated it below (docs/01-design/artboards/R-Ranking.dc.html, Candidates.dc.html).
// Cells: RankingCells.tsx; next step: NextActionCell.tsx (the row menu: RowMenu.tsx); toolbar: RankingToolbar.tsx; details: CandidateDetails.tsx.
// Deviations, each for a rule or a later ticket:
// - one list: the artboard's ranked list and the full table were the same people twice; the table holds both, and a
//   arrow in a row's # cell (AIV-P1-692) opens what the ranked list's row did (cited reason, competencies as tags
//   with their points, open profile, invite, duplicates);
// - the toolbar (suggestion buckets, search, stage, missing evidence, Columns, Export CSV) sits above the table;
// - every closed row is one height (AIV-P1-787): the candidate cell holds the name and one line under it (tags, the
//   address that tells two names apart), and the actions column sticks to the end of a table wider than its card;
// - every row is one line (AIV-P1-685, #1692, owner 19 Dec 2026): the table opens on #, candidate (avatar, name), score
//   (the shared ScoreWithUncertainty: "68 of 100", solid backed, hatched claim and "up to 84 if claims hold"),
//   evidence coverage (headed "At the needed level", "4 of 6": the copy rules ban the words "evidence coverage",
//   AIV-P1-165 §15), main gap and stage; "Up to", verified, suggestion, "Weight on Strong evidence", "Missing critical
//   evidence" and "Last scored" are in the Columns menu (AIV-P1-165 §9, AIV-P1-263). The artboard draws the strongest
//   cited words in the row: they and the cited reason are the first lines of the row's details, one menu choice away,
//   so every score keeps its citation reachable (AGENTS.md 1.6). The row's next step is the first item of its menu.
//   A duplicate is a chip beside the name and its Merge and Undo are in the details (AIV-P1-692); still taller than
//   one line, each for a reason: a removal's line, an unread CV's file name and a re-assess status;
// - a candidate not assessed has a dash and "Not yet scored", never 0 or an empty bar; 0 of 100 is drawn as a score;
// - 10 rows a page (AIV-P1-692) with Previous and Next under the table; the selection keeps rows on every
//   page: "Select all N shown" ticks the page, "Select all N matching" every row the filters match, and the bar says how
//   many selected are not on this page; "Clear selection" empties it;
// - selection and the bulk bar (AIV-P1-036) use the shared DataTable and BulkActionBar: the bar is docked at the foot of the
//   window while rows are selected, so the table never moves (owner, 18 Dec 2026); a row's box is named "Select <name>"; only admins and recruiters
//   select (the server decides); Compare takes 2 to 10 (AIV-P1-047), Request evidence up to 10 (MAX_REQUEST), each
//   reading its reason when disabled; "Choose for interview" (AIV-P1-114), "Add to decision pack" (AIV-P2-010), "Request
//   evidence" (AIV-P1-038/039) and "Message" (AIV-P2-074) open their previews (in a dialog) or pages: nothing changes
//   until a person confirms (AGENTS.md 1.5);
// - secondary row actions ("Re-assess", "Add to decision pack", "Remove from job") are in the row's
//   "More actions" menu (AIV-P1-332, AIV-P1-465, AIV-P1-477); a removed row's next step is "Restore to job";
// - candidates whose backed score is 0 show no rank number and no band heading; inside one tied band they read by
//   name, A to Z (AIV-P1-692, replacing the application order of AIV-P1-244 and AIV-P1-277);
// - Score, Candidate, Up to and Stage headers sort with aria-sort; filters and sort are query parameters, the search
//   text is not (AIV-P1-496, AGENTS.md 1.2); below 768 px each row is a card (DataTable `stackBelow`, AIV-P1-357);
// - candidates not yet assessed are named under the table, each saying where its CV is, with "Try again" where a
//   person can act (AIV-P1-165 §7, AIV-P1-134, AIV-P1-322); nobody drops out (AGENTS.md 1.5); each held person shows
//   which must-haves their CV mentions, with "Assess fully" on the row and "Assess all N" above the list, both through
//   the shared preview (AIV-P2-161; no artboard draws them; no checkboxes here, the Inbox has the selection);
// - admins and recruiters see a row's duplicates as a chip, its actions in the details (AIV-P1-018; deviations in DuplicateActions.tsx);
// - AIV-P2-140: an archived person's name carries the shared Archived chip.

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  DataTable,
  Note,
  Pager,
  StatusBadge,
  SuccessBanner,
  type DataTableColumn,
  type DataTableSort,
} from '@credalent/ui';
import type { Messages } from '@credalent/i18n';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { RereadView } from '@/features/evidence-profile/domain/reread.ts';
import { ASSESS_MAX, type AssessFullyView } from '../domain/assessFully.ts';
import { AssessAll, AssessRow } from './AssessFully.tsx';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { removable } from '@/features/remove-from-job';
import type { ChooseView } from '../domain/choose.ts';
import type { DuplicatesView } from '../domain/duplicates.ts';
import { SORT_COLUMNS, type RankingSort } from '../domain/listState.ts';
import { tiedOnBacked } from '../domain/order.ts';
import type { PlanNextView } from '@/features/interviews/domain/interviews.ts';
import { nextAction } from '../domain/nextAction.ts';
import { packHref, type PackView } from '../domain/pack.ts';
import {
  HIDEABLE_COLUMNS,
  labelName,
  rowName,
  type CandidateRow,
  type CandidateScore,
  type HideableColumn,
  type RankingFilters,
  type StageOption,
} from '../domain/ranking.ts';
import type { CompareState } from '../domain/selection.ts';
import type { Suggestion } from '../domain/simple.ts';
import { AddToPack } from './AddToPack.tsx';
import { CandidateDetails, type DetailsView } from './CandidateDetails.tsx';
import { ChooseForInterview, ChooseOutcome } from './ChooseForInterview.tsx';
import { type RemoveRowView } from './NextActionCell.tsx';
import {
  ConfidenceCell,
  GapCell,
  MeetsNeedCell,
  MissingCell,
  NameCell,
  NeedsEvidenceBadge,
  RankCell,
  ScoredCell,
  SuggestionBadge,
  VerifiedCell,
} from './RankingCells.tsx';
import { Bulk } from './RankingBulk.tsx';
import { ExportLink, RankingToolbar } from './RankingToolbar.tsx';
import { RowMenu } from './RowMenu.tsx';
import { StageLine } from './StageLine.tsx';
import { SkillFit } from './Score.tsx';
import { ScoreCell } from './ScoreCell.tsx';

export type RankingTableView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      jobId: string;
      awaitingRubric: boolean;
      /** "Export CSV" is offered (admins and recruiters, AIV-P1-209). */
      canExport?: true | undefined;
      /** Every applicant, assessed or not, before filters. */
      total: number;
      /** Every assessed candidate: the table's whole, "Showing N of {assessed}" (AIV-P1-322). */
      assessed: number;
      counted: number;
      /** In the table and not counted: already chosen or in a shortlist, with nothing assessed (AIV-P1-782). */
      uncounted: number;
      /** Applicants not assessed yet, named under the table (AGENTS.md 1.5). */
      notAssessed: CandidateRow[];
      /** Every row whose CV is being read or assessed: "Assessing N CVs". */
      assessing: number;
      /** The rows of the page shown, in the order chosen. */
      rows: CandidateRow[];
      /** Every assessed row the filters match, on every page. */
      matching: CandidateRow[];
      /** The page shown (from 0), how many there are, and where the page starts in `matching`. */
      page: number;
      pages: number;
      from: number;
      onPageChange: (page: number) => void;
      filters: RankingFilters;
      onFiltersChange: (change: Partial<RankingFilters>) => void;
      /** "Clear filters" on the empty result (AIV-P1-496). */
      onClearFilters: () => void;
      /** The column the rows are ordered by (AIV-P1-496). */
      sort: RankingSort;
      onSortChange: (sort: RankingSort) => void;
      counts: Record<Suggestion, number>;
      panelId: string | null;
      onPanelChange: (personId: string | null) => void;
      stages: StageOption[];
      missingChoices: string[];
      hidden: HideableColumn[];
      onToggleColumn: (column: HideableColumn) => void;
      /** Null when this member has no bulk action: no checkboxes and no bar (AIV-P1-036). */
      selection: {
        selectedIds: string[];
        onSelectedIdsChange: (ids: string[]) => void;
        /** Selected rows not on the page shown. */
        notShown: number;
        /** Ticks every row the filters match, on every page. */
        onSelectMatching: () => void;
        /** Null while Compare is not offered (its flag). */
        compare: CompareState | null;
        onCompare: () => void;
        /** "Message" (AIV-P2-074): opens Message candidates with the selection; null while it is not offered. */
        onMessage: (() => void) | null;
      } | null;
    };

export type Ready = Extract<RankingTableView, { status: 'ready' }>;
type ColumnId = keyof Messages['ranking']['columns'];

/** "Request evidence" (AIV-P1-038/039): opens its preview for the selected applications; the app renders the preview. */
export type RequestEvidenceView = {
  onPreview: (applicationIds: readonly string[]) => void;
  onCancel: () => void;
  preview: ReactNode;
};

// A row not yet scored says where its CV is once, in the score cell; its other cells stay empty (AIV-P1-165 §9).
const scored = (render: (score: CandidateScore) => ReactNode) => (row: CandidateRow) =>
  row.score ? render(row.score) : null;

// Module-level cell renderers (stable across renders); the component adds the translated headers and the handlers.
const cells: (Omit<DataTableColumn<CandidateRow>, 'header'> & { id: ColumnId })[] = [
  // A removed row holds no position (AIV-P1-465).
  { id: 'rank', cell: () => null },
  { id: 'candidate', sortable: true, cell: (row) => <NameCell row={row} /> },
  { id: 'score', numeric: true, nowrap: true, sortable: true, cell: (row) => <ScoreCell row={row} /> },
  // The ceiling if every open claim holds, on its own column to sort by (AIV-P1-496); the score cell keeps its words.
  { id: 'skillFit', numeric: true, sortable: true, cell: scored((s) => <SkillFit score={s.skillFit} />) },
  { id: 'upTo', numeric: true, nowrap: true, sortable: true, cell: scored((s) => s.upperBound) },
  { id: 'meetsNeed', cell: scored((s) => <MeetsNeedCell score={s} />) },
  { id: 'gap', cell: (row) => <GapCell row={row} /> },
  {
    id: 'stage',
    // Not nowrap: the stage line clamps to two lines with an ellipsis, so a long round name is never cut silently.
    sortable: true,
    cell: (row) => (
      <span className="line-clamp-2 min-w-28 max-w-36">
        <StageLine row={row} />
      </span>
    ),
  },
  { id: 'verified', cell: scored((s) => <VerifiedCell score={s} />) },
  {
    id: 'suggestion',
    // A row with no evidence to score reads "Needs evidence", as its bucket counts it (AIV-P1-325).
    cell: (row) => (row.score ? <SuggestionBadge score={row.score} /> : row.noEvidence ? <NeedsEvidenceBadge /> : null),
  },
  { id: 'confidence', cell: scored((s) => <ConfidenceCell score={s} />) },
  { id: 'missing', cell: scored((s) => <MissingCell score={s} />) },
  // shortcut: "Last scored" is the latest assessment; rename it "Last review" and add scorecards with AIV-P2-006 (#120).
  { id: 'lastScored', nowrap: true, cell: scored((s) => <ScoredCell score={s} />) },
  { id: 'actions', actions: true, cell: () => null },
];

// Cells with the job, the handlers and the previews, built outside render's component definitions.
type RowAct = ((row: CandidateRow) => void) | undefined;
const rankCell =
  (openId: string | null, onToggle: (personId: string | null) => void, duplicates?: DuplicatesView) =>
  (row: CandidateRow) => (
    <RankCell
      row={row}
      open={openId === row.personId}
      {...((row.score || (duplicates && row.duplicates)) && {
        onToggle: () => onToggle(openId === row.personId ? null : row.personId),
      })}
    />
  );
const nameCell = (jobId: string, duplicates?: DuplicatesView) => (row: CandidateRow) => (
  <NameCell row={row} jobId={jobId} duplicates={duplicates} compact />
);
const scoreCell = (retry: CvRetryView | undefined) => (row: CandidateRow) => (
  <ScoreCell row={row} retry={retry} compact />
);
const actionsCell =
  (
    jobId: string,
    retry: CvRetryView | undefined,
    onInvite: RowAct,
    onRequest: RowAct,
    remove?: RemoveRowView,
    onAddToPack?: RowAct,
    reread?: RereadView,
    planNext?: PlanNextView,
  ) =>
  (row: CandidateRow) => (
    <RowMenu
      row={row}
      jobId={jobId}
      retry={retry}
      rereadView={reread}
      onInvite={onInvite && (() => onInvite(row))}
      onRequest={onRequest && (() => onRequest(row))}
      planNext={planNext}
      onRestore={remove && (() => remove.onRestore(row))}
      restoring={remove?.pending}
      onRemove={remove && removable(row) ? () => remove.onRemove(row) : undefined}
      // A pack holds assessed people only (AIV-P2-010), so an unscored row is not offered it.
      onAddToPack={onAddToPack && row.score && !row.removal ? () => onAddToPack(row) : undefined}
    />
  );

const isHideable = (id: string): id is HideableColumn => HIDEABLE_COLUMNS.some((column) => column === id);

/**
 * Who is ahead and how sure we are, one row per assessed candidate. Every applicant stays reachable; ranking orders
 * attention (AGENTS.md 1.5). `duplicates` drives the rows' merge and undo previews (AIV-P1-018); `choose`, `pack` and
 * `request`, when this member may use them, the previews of the bulk and row actions.
 */
export function RankingTable({
  view,
  duplicates,
  choose,
  pack,
  request,
  retry,
  reread,
  remove,
  assess,
  planNext,
}: {
  view: RankingTableView;
  duplicates?: DuplicatesView;
  choose?: ChooseView | undefined;
  pack?: PackView | undefined;
  request?: RequestEvidenceView | undefined;
  /** "Try again" on a CV that could not be read or assessed (AIV-P1-134); a row offers it only when the server allows. */
  retry?: CvRetryView | undefined;
  /** "Re-read CV and links" in a row's menu (AIV-P1-703); a row offers it only when the server allows. */
  reread?: RereadView | undefined;
  /** "Remove from job" and "Restore to job" (AIV-P1-465), for admins and recruiters; the app renders the preview. */
  remove?: RemoveRowView | undefined;
  /** "Assess fully" for those not assessed (AIV-P2-161), for admins and recruiters; the app renders the preview. */
  assess?: AssessFullyView | undefined;
  /** Plans the round a row's next step names (AIV-P1-799); the app opens Interviews after. */
  planNext?: PlanNextView | undefined;
}) {
  const t = useTranslations('ranking');
  const tc = useTranslations('tableCards');
  const timeZone = useTimeZone();
  const ready = view.status === 'ready' ? view : null;
  const selection = ready?.selection;
  // One preview at a time, so the view never has two Confirm buttons (AGENTS.md 4: one primary button per view).
  const previews = { choose, pack, request };
  const openPreview = (action: 'choose' | 'pack' | 'request', ids: readonly string[]) => {
    for (const other of ['choose', 'pack', 'request'] as const) if (other !== action) previews[other]?.onCancel();
    previews[action]?.onPreview(ids);
  };
  const rows = ready?.rows ?? [];
  const details: DetailsView | undefined = ready
    ? {
        openId: ready.panelId,
        onInvite: choose && ((row) => openPreview('choose', [row.id])),
      }
    : undefined;
  // No menu column when no row has a menu: no step, nothing scored to show and no re-assess for this member.
  const anyMenu = rows.some(
    (row) =>
      (pack && row.score !== null) ||
      nextAction(row) !== null ||
      (remove && row.removal) ||
      (row.reassess !== undefined && retry !== undefined) ||
      (remove && removable(row)),
  );
  const columns = cells
    .filter((column) => !(ready && isHideable(column.id) && ready.hidden.includes(column.id)))
    .filter((column) => column.id !== 'actions' || anyMenu)
    .map((column) => ({
      ...column,
      ...(column.id === 'rank' && ready && { cell: rankCell(ready.panelId, ready.onPanelChange, duplicates) }),
      ...(column.id === 'candidate' && ready && { cell: nameCell(ready.jobId, duplicates) }),
      ...(column.id === 'actions' &&
        ready && {
          cell: actionsCell(
            ready.jobId,
            retry,
            choose && ((row) => openPreview('choose', [row.id])),
            request && ((row) => openPreview('request', [row.id])),
            remove,
            pack && ((row) => openPreview('pack', [row.id])),
            reread,
            planNext,
          ),
        }),
      // A row assessed with nothing found says so with its "Re-assess" (AIV-P1-468).
      ...(column.id === 'score' && { cell: scoreCell(retry) }),
      ...(column.id === 'candidate' && { width: '18rem' }),
      // The ceiling is a figure read from the assessment: its basis is stated once, in the header (AGENTS.md 1.7).
      ...(column.id === 'upTo' && { basis: { kind: 'observed' as const, label: t('observed') }, width: '8rem' }),
      // The date column names the workspace time zone it shows (AGENTS.md 3.9).
      header:
        column.id === 'lastScored' ? t('lastScoredIn', { timeZone: zoneLabel(timeZone) }) : t(`columns.${column.id}`),
    }));

  const notAssessed = ready && (ready.notAssessed.length > 0 || ready.uncounted > 0) && (
    <NotAssessed rows={ready.notAssessed} view={ready} duplicates={duplicates} retry={retry} assess={assess} />
  );
  return (
    <section aria-labelledby="ranking-table-title" className="flex flex-col gap-4 self-stretch">
      {ready?.awaitingRubric && (
        <Note className="max-w-none">
          <span className="font-bold">{t('awaitingRubric')}</span>{' '}
          {/* jobPageHref builds the path from the job id, which typed routes cannot check. */}
          <Link href={jobPageHref(ready.jobId, 'rubric') as Route} className="underline underline-offset-3">
            {t('sendRubric')}
          </Link>
        </Note>
      )}
      {/* AIV-P1-776: with nobody assessed these are the page's work, so "Assess all" comes before the empty table. */}
      {ready?.assessed === 0 && notAssessed}
      {duplicates && <SuccessBanner>{duplicates.done && t(`duplicates.done.${duplicates.done}`)}</SuccessBanner>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ranking-table-title" className="font-display text-section text-text">
          {ready && ready.assessed > 0 ? t('simple.everyone', { count: ready.counted }) : t('caption')}
        </h2>
        {ready?.canExport && ready.assessed === 0 && <ExportLink view={ready} />}
      </div>
      {/* AIV-P1-263: each bucket narrows the list shown; every row keeps its overall rank and nothing changes. */}
      {ready && ready.assessed > 0 && <RankingToolbar view={ready} />}
      {ready && tiedOnBacked(ready.matching) && <p className="text-body text-text-2">{t('tiedOnBacked')}</p>}
      {choose && <ChooseOutcome view={choose} />}
      {choose && <ChooseForInterview view={choose} />}
      {pack && ready && (
        <SuccessBanner>
          {pack.done && (
            <>
              {t('pack.done', { count: pack.done.added, name: pack.done.name })}{' '}
              {/* packHref builds the path from opaque ids, which typed routes cannot check. */}
              <Link href={packHref(ready.jobId, pack.done.packId) as Route} className="underline underline-offset-3">
                {t('pack.open')}
              </Link>
            </>
          )}
        </SuccessBanner>
      )}
      {pack && <AddToPack view={pack} />}
      {request?.preview}
      {ready && ready.assessing > 0 && (
        <output className="flex flex-wrap items-center gap-2 text-body text-text">
          <StatusBadge status="informational" label={t('assessing', { count: ready.assessing })} />
        </output>
      )}
      <DataTable
        renderDetails={(row) =>
          ready && details?.openId === row.personId ? (
            <CandidateDetails
              duplicates={duplicates}
              row={row}
              jobId={ready.jobId}
              name={rowName(row, t('unnamed'), t('nameNotRead'))}
              onInvite={details.onInvite}
            />
          ) : null
        }
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'candidate',
          action: 'actions',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={rows}
        getRowId={(row) => row.id}
        {...(ready && {
          sort: { columnId: ready.sort.column, direction: ready.sort.direction },
          onSortChange: ({ columnId, direction }: DataTableSort) => {
            const column = SORT_COLUMNS.find((c) => c === columnId);
            if (column) ready.onSortChange({ column, direction });
          },
        })}
        {...(selection && {
          selection: {
            selectedIds: selection.selectedIds,
            onSelectedIdsChange: selection.onSelectedIdsChange,
            allLabel: t('bulk.selectAll', { count: rows.length }),
            rowLabel: (row: CandidateRow) =>
              t('bulk.selectRow', {
                name: labelName(row, t('unnamed'), t('nameNotReadFile', { file: row.fileName ?? '' })),
              }),
          },
        })}
        emptyMessage={
          ready && ready.assessed > 0 ? (
            <>
              {t('emptyFiltered')}{' '}
              <Button variant="secondary" size="compact" onClick={ready.onClearFilters}>
                {t('clearFilters')}
              </Button>
            </>
          ) : ready?.awaitingRubric ? (
            t('emptyNoGuide')
          ) : ready && ready.total > 0 ? (
            t('emptyNotAssessed')
          ) : (
            <>
              {t('empty')}{' '}
              {ready && (
                <Link href={jobPageHref(ready.jobId, 'import') as Route} className="underline underline-offset-3">
                  {t('emptyAction')}
                </Link>
              )}
            </>
          )
        }
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(ready && ready.assessed > 0 && { footer: <Footer view={ready} /> })}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
      />
      {/* After the table: it sticks to the foot of the window, so ticking a row never moves the table. */}
      {selection && ready && (
        <Bulk ready={ready} selection={selection} choose={choose} pack={pack} request={request} open={openPreview} />
      )}
      {ready && ready.assessed > 0 && notAssessed}
    </section>
  );
}

/** "Showing 8 of 8" on one page; past it, which rows this page holds, with Previous and Next (44 px targets). */
function Footer({ view }: { view: Ready }) {
  const t = useTranslations('ranking');
  const tp = useTranslations('pager');
  const shown = view.matching.length;
  return (
    <Pager
      page={view.page}
      pages={view.pages}
      onPage={view.onPageChange}
      summary={
        view.pages <= 1
          ? t('footer', { shown, assessed: view.assessed })
          : t('pages.footer', {
              from: view.from + 1,
              to: view.from + view.rows.length,
              shown,
              assessed: view.counted,
            })
      }
      label={tp('label')}
      previousLabel={tp('previous')}
      nextLabel={tp('next')}
      status={tp('status', { page: view.page + 1, pages: view.pages })}
    />
  );
}

// Built outside render's component definitions, as the ranking table's cells are.
const notAssessedColumns = (
  [candidate, status, actions]: [string, string, string],
  jobId: string,
  duplicates: DuplicatesView | undefined,
  retry: CvRetryView | undefined,
  assess: AssessFullyView | undefined,
): DataTableColumn<CandidateRow>[] => [
  { id: 'candidate', header: candidate, cell: (row) => <NameCell row={row} jobId={jobId} duplicates={duplicates} /> },
  {
    id: 'status',
    header: status,
    cell: (row) => (
      <span className="flex flex-col gap-1">
        <ScoreCell row={row} retry={retry} />
        {row.mentions && <Mentions mentions={row.mentions} />}
      </span>
    ),
  },
  {
    id: 'actions',
    header: actions,
    actions: true,
    cell: (row) =>
      row.addCv ? (
        <AddCvLink row={row} jobId={jobId} />
      ) : row.assess && assess ? (
        <AssessRow row={row} view={assess} />
      ) : null,
  },
];

/** Someone with no CV: it is added on the job's Add CVs page, which knows them by the address in it (AIV-P1-782). */
function AddCvLink({ row, jobId }: { row: CandidateRow; jobId: string }) {
  const t = useTranslations('ranking');
  const name = labelName(row, t('unnamed'), t('nameNotReadFile', { file: row.fileName ?? '' }));
  return (
    // jobPageHref builds the path from the job id, which typed routes cannot check.
    <Link
      href={jobPageHref(jobId, 'import') as Route}
      aria-label={t('addCvFor', { name })}
      className={buttonClassName('secondary')}
    >
      {t('addCv')}
    </Link>
  );
}

/** "At least 1 of 3 must-haves mentioned in CV: …" (AIV-P2-159): the person's claim, never a score (AGENTS.md 1.6). */
function Mentions({ mentions }: { mentions: NonNullable<CandidateRow['mentions']> }) {
  const t = useTranslations('inbox');
  const named = mentions.filter((m) => m.mention === 'mentioned').map((m) => m.name);
  return (
    <span className="text-meta text-text-2">
      {mentions.every((m) => m.mention === 'cannot_tell')
        ? t('mention.cannot_tell')
        : t('cv.mentions', {
            mentioned: named.length,
            total: mentions.length,
            rest: mentions.length - named.length,
          })}
      {named.length > 0 && `: ${named.join(t('listSeparator'))}`}
    </span>
  );
}

/**
 * "1 not assessed yet" (AIV-P1-322): the applicants the ranking does not hold yet, each named with where its CV is and,
 * where a person can act, "Try again". Nobody silently drops out (AGENTS.md 1.5).
 */
function NotAssessed({
  rows,
  view,
  duplicates,
  retry,
  assess,
}: {
  rows: CandidateRow[];
  view: Ready;
  duplicates?: DuplicatesView | undefined;
  retry?: CvRetryView | undefined;
  assess?: AssessFullyView | undefined;
}) {
  const t = useTranslations('ranking');
  const tc = useTranslations('tableCards');
  const columns = notAssessedColumns(
    [t('columns.candidate'), t('notAssessed.status'), t('columns.actions')],
    view.jobId,
    duplicates,
    retry,
    assess,
  );
  const held = rows.flatMap((row) =>
    // SAFETY: a CV that could not be read is never taken into "Assess all" (AIV-P1-776); its row keeps its own button.
    row.held && row.assess && row.cv?.state !== 'unreadable' && !assess?.queued.has(row.assess.candidateId)
      ? [{ ...row.assess, name: row.name }]
      : [],
  );
  return (
    <section aria-labelledby="not-assessed" className="flex flex-col gap-2">
      {/* Beside the heading, not at the end: the assistant's corner button covered it there (AIV-P1-801). */}
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="not-assessed" className="font-display text-section text-text">
          {t('notAssessed.count', { count: rows.length + view.uncounted })}
        </h2>
        {/* shortcut: over ASSESS_MAX the button takes the first ASSESS_MAX (and says so); batch them if a job holds more. */}
        {assess && held.length > 1 && <AssessAll targets={held.slice(0, ASSESS_MAX)} view={assess} />}
      </div>
      {view.uncounted > 0 && (
        <p className="text-body text-text-2">{t('notAssessed.inTable', { count: view.uncounted })}</p>
      )}
      {rows.length > 0 && (
        <DataTable
          caption={t('notAssessed.label')}
          columns={columns}
          rows={rows}
          getRowId={(row) => row.id}
          emptyMessage={null}
          stackBelow={{
            title: 'candidate',
            action: 'actions',
            sortLabel: tc('sortLabel'),
            ascendingLabel: tc('ascending'),
            descendingLabel: tc('descending'),
          }}
        />
      )}
    </section>
  );
}
