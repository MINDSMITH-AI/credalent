'use client';
// AIV-P1-465 deviation: no artboard draws Remove from job or Restore to job here; placed as the ticket says until the canvas does.
// Deviation (AIV-P1-357): below 640 px the table is a stack of cards (DataTable `stackBelow`), which no artboard draws: each candidate is a card (name first, then rank, score with its basis, and the other columns), none hidden; the next action is the card's last button.
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", provenance in plain words, and since
// AIV-P1-328 one score notation, "68 of 100"), not the artboard's terms.
// Deviations from Simple mode's board S.3 (AIV-P1-263, docs/01-design/artboards/SimpleResults.dc.html):
// - the Score cell is the shared ScoreWithUncertainty, "68 of 100", its bar and "up to 84 if claims hold" (AIV-P1-328),
//   not the board's "82%": one notation on every page. It holds no button (AIV-P1-332): "Show competencies", which
//   opens the row in the ranked list above, and "Re-assess" are in the row's "More actions" menu, an icon button with a tooltip;
// - the page's one primary button is the head's "Request evidence" (or "Compare top 3", AIV-P1-510); every row's next step is
//   secondary (AIV-P1-332, DESIGN.md: one primary per view);
// - the Verified cell is "72% verified" in words, not the board's five-segment meter: a meter of a percentage reads as
//   a rating, and the words say the same with no second encoding to keep in step;
// - the row keeps its cited reason line, the other columns behind "Columns" (AIV-P1-165) and the claims-only bands
//   (AIV-P1-244), which the board does not draw.

import type { Messages } from '@credalent/i18n';
import type { Stage } from '@credalent/intake';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  ArchiveIcon,
  BulkActionBar,
  Button,
  Card,
  Checkbox,
  IconChip,
  DataTable,
  FilterTabs,
  Input,
  Label,
  LevelMeter,
  Note,
  Select,
  ReviewBadge,
  StatusBadge,
  SuccessBanner,
  ValueBasis,
  buttonClassName,
  type DataTableColumn,
  type DataTableSort,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { KeyboardEvent, ReactNode } from 'react';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { scorecardHref } from '@/features/interviews/domain/interviews.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import type { DuplicatesView } from '../domain/duplicates.ts';
import { type CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import {
  HIDEABLE_COLUMNS,
  labelName,
  rowName,
  type CandidateRow,
  type CandidateScore,
  type HideableColumn,
  type RankingFilters,
} from '../domain/ranking.ts';
import type { ChooseView } from '../domain/choose.ts';
import { nextAction } from '../domain/nextAction.ts';
import { saysNothingInspected, type Glance } from '../domain/glance.ts';
import { SUGGESTIONS, bestAt, suggestion, verifiedPercent, type Suggestion } from '../domain/simple.ts';
import { packHref, type PackView } from '../domain/pack.ts';
import { MAX_COMPARE, MIN_COMPARE } from '@/features/compare/domain/compare.ts';
import { MAX_MESSAGE } from '@/features/message-candidates/domain/message.ts';
import { MAX_REQUEST, type CompareState } from '../domain/selection.ts';
import { AddToPack } from './AddToPack.tsx';
import { ChooseForInterview } from './ChooseForInterview.tsx';
import { DuplicateActions } from './DuplicateActions.tsx';
import { RowMenu } from './RowMenu.tsx';
import { removable, RemovedLine } from '@/features/remove-from-job';
import { NotYet, ScoreCell } from './ScoreCell.tsx';
import { StageLine } from './StageLine.tsx';
import { SORT_COLUMNS, type RankingSort } from '../domain/listState.ts';

// AIV-P1-034: the ranked candidates table, from the Candidates artboard (docs/01-design/artboards/Candidates.dc.html).
// Deviations, each for a later ticket or a rule:
// - AIV-P1-209: "Export CSV" sits beside Columns; the artboard draws no export. It is a plain link and always exports
//   the whole ranking, whatever the filters show;
// - AIV-P2-140: an archived person's name carries the shared Archived chip (icon and word); no artboard draws it;
// - AIV-P1-256 (owner's word, 4 Dec 2026): the candidate cell shows one status line under the stage line (the shared
//   StatusBadge: icon, words and colour), the same as on the profile's Fit card; the artboard draws none. When it says
//   "nothing inspected yet", the reason line drops its repeated lead and reads "Largest claim: …, claimed at N of 5. A
//   claim counts 0.", still called a claim (AGENTS.md 1.6). Never a verdict, the error or the amber status (1.5);
// - the "Who is ahead" proof map chart is StageChart (AIV-P1-035), titled "Who is ahead at each stage" (AIV-P1-510);
// - selection and the bulk bar (AIV-P1-036) use the shared DataTable and BulkActionBar: the bar is its own region above
//   the table, shown only while rows are selected, not the table card's top strip; the checkbox column has a
//   "Select all N shown" box where the artboard has a hidden "Compare" header; a row's box is named "Select <name>",
//   not "Select <name> to compare", as it serves every bulk action;
// - Compare takes 2 to 10 selected candidates, not the artboard's 3 (AIV-P1-047, owner decision 26 Nov 2026); outside
//   that, the disabled Compare button reads its reason ("Choose 2 or more to compare"), as a disabled Button does;
// - the bar has "Choose for interview" (AIV-P1-114, deviations in ChooseForInterview.tsx), "Add to decision pack"
//   (AIV-P2-010, deviations in AddToPack.tsx), "Request evidence" (the shared evidence request preview, AIV-P1-038/039,
//   deviations in EvidenceRequestPreview.tsx) and "Compare", which opens the comparison page (AIV-P1-047); "Message"
//   waits for Message candidates. The buttons keep the order they were added in, not the artboard's. Request evidence
//   takes up to 10 at a time (MAX_REQUEST), and past that reads its reason, as Compare does;
// - no "Compare 3 selected" primary button beside "Add candidates": the job header is shared by every job page
//   (AIV-P1-011), and the bar's Compare does the same;
// - only admins and recruiters select: interviewers and hiring owners get no checkboxes (the server decides);
// - the line under each name is the current interview round ("Round 1 on 20 Nov", "Round 1 complete", AIV-P2-007),
//   else the application's intake stage ("New"), not the artboard's "Evidence assessed";
// - "Last review" is "Last scored" (owner's decision): when the stored result last changed (an unchanged re-run stores nothing), in the workspace time zone
//   named in the header (AGENTS.md 3.9); it becomes "Last review" with scorecards (AIV-P2-006, #120);
// - "Next action" is the shared `nextAction` (AIV-P1-332), the same step Candidates shows: "Open decision pack",
//   "Open scorecard", "Schedule Round 1", "Open Round 2", "Record Round 1 decision", "Invite to interview" or "Request
//   evidence", never a "Not yet available" chip. Invite and Request evidence open their previews (nothing changes until
//   a person confirms); the column is not drawn when no row has a step;
// - "Stage: all" and "Missing evidence: any" are native selects, and the Columns menu a disclosure of checkboxes: no
//   menu or popover component exists in @credalent/ui, and a native control keeps its keyboard path; Escape closes it
//   and returns focus to "Columns" (AIV-P1-165 §17);
// - AIV-P1-496 (the artboard draws no sorting, no "Up to" or "Stage" column and no filters in the address): the
//   Score, Candidate, Up to and Stage headers are sort buttons with aria-sort; "Up to" is a column of its own, shown
//   by default and stating its basis once in its header (it adds one narrow numeric column, so the 1280 px fit is
//   tighter than before and is unchecked until the Playwright run); "Stage" is hidden until chosen in Columns; the
//   filters and sort are query parameters, the search text is not (AGENTS.md 1.2); "Clear filters" is on the empty
//   result; under another sort than Score the claims-only band headings are not drawn;
// - the table opens on "#", name, backed score, meets need and next action; "Weight on Strong evidence" (the artboard's
//   "Confidence": it is the share of the rubric's weight proven by Strong evidence, and says so), "Missing critical
//   evidence" (a count that opens to the competencies) and "Last scored" are in the Columns menu (AIV-P1-165 §9), so the
//   table fits 1280 px without sideways scroll;
// - under each assessed name, one line says what the rank rests on, linking to the cited item on the profile: the
//   competency that adds most to the backed score, or with nothing proven the largest claim, tagged "Claim awaiting
//   validation" (AIV-P1-165 §9, AGENTS.md 1.6); the artboard draws no such line;
// - a candidate not yet scored has one cell saying where the CV is, and the other cells are empty, not seven "Not yet
//   available" pills (AIV-P1-165 §9);
// - "Compare top 3" beside the filters opens the comparison of the three highest ranked (AIV-P1-165 §9), a secondary
//   button: the artboard's primary "Compare 3 selected" is the bulk bar's Compare;
// - one line above the table says how the list is ordered, with the "Observed" value-basis marker (AGENTS.md 1.7), and
//   the full explanation (the long intro, the band rule and the scores' basis) opens under "How this is ordered", a
//   native disclosure, closed until opened (AIV-P1-255, owner's word, 4 Dec 2026). The artboard draws the intro as a
//   paragraph under the title and no basis line;
// - the table lists every assessed candidate, with no "Show all" cut, so the heading ("8 assessed for this job"),
//   "Select all", the chart's "of N" and the footer ("Showing 8 of 8") use one number each (AIV-P1-322). Candidates not
//   yet assessed are named under the table, "1 not assessed yet", each saying where its CV is
//   with an icon and a word ("Reading the CV…", "We could not read this CV. Try again." with a secondary "Try again",
//   AIV-P1-165 §7 and AIV-P1-134), or "Not yet scored" (AGENTS.md 1.5: nobody drops out); an unnamed applicant shows
//   the CV's file name; "Assessing N CVs" sits above the table while any CV is read or assessed;
// - that line sits under the stages, not under the title: the job header is shared by every job page (AIV-P1-011);
// - when every assessed candidate's backed score is 0, the line is the "Not verified" tag and its sentence, saying the
//   order rests on claims, and the disclosure states that rule (AIV-P1-165 §9, AIV-P1-255; owner decision (a), 28 Nov:
//   claims still count zero): the artboard draws no such state;
// - no Credalent assistant panel: the assistant is AIV-P2-028 (#142);
// - admins and recruiters see a row's duplicates under the name (AIV-P1-018; deviations in DuplicateActions.tsx).
// - admins and recruiters get "Re-assess" in a scored row's "More actions" menu (AIV-P1-201, AIV-P1-332), which the
//   artboard does not draw; the row keeps its score and says it is being assessed again.
// - candidates whose backed score is 0 are grouped under "Claims only · up to N–M" band headings, read "Tied #4–6"
//   (or "Claims only" when alone in their band) and "up to N–M" in place of one rank and an exact "up to"
//   (AIV-P1-277), and are listed in application order (AIV-P1-160 option A, AIV-P1-244); the band width and its
//   basis, "Observed", are stated under "How this is ordered" (AIV-P1-255). The artboard draws a strictly ordered
//   list. The band header row has no artboard style: it takes the table header's subtle surface and the meta size,
//   semibold, in ink.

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
      /** The rule that really ordered the rows: 'claims' when every backed score is 0 (AIV-P1-165 §9). */
      orderBasis: 'backed' | 'claims' | 'none';
      /** A claims-only row's band, for the rule line and its width (AIV-P1-244); null when no backed score is 0. */
      claimsBand: CandidateScore['band'];
      /** Every assessed candidate: the table's whole, "Showing N of {assessed}" (AIV-P1-322). */
      assessed: number;
      /** Applicants not assessed yet, named under the table (AGENTS.md 1.5). */
      notAssessed: CandidateRow[];
      /** Every row whose CV is being read or assessed: "Assessing N CVs". */
      assessing: number;
      /** The assessed rows the filters match, in rank order. */
      rows: CandidateRow[];
      filters: RankingFilters;
      onFiltersChange: (change: Partial<RankingFilters>) => void;
      /** "Clear filters" on the empty result (AIV-P1-496). */
      onClearFilters: () => void;
      /** The column the rows are ordered by (AIV-P1-496). */
      sort: RankingSort;
      onSortChange: (sort: RankingSort) => void;
      /** False under another sort: the claims-only band headings belong to the assessment's order. */
      grouped: boolean;
      counts: Record<Suggestion, number>;
      panelId: string | null;
      onPanelChange: (personId: string) => void;
      stages: Stage[];
      missingChoices: string[];
      hidden: HideableColumn[];
      onToggleColumn: (column: HideableColumn) => void;
      /** "Compare top 3": the comparison of the three highest ranked; null while it is not offered. */
      compareTopHref: Route | null;
      /** Null when this member has no bulk action: no checkboxes and no bar (AIV-P1-036). */
      selection: {
        selectedIds: string[];
        onSelectedIdsChange: (ids: string[]) => void;
        notShown: number;
        /** Null while Compare is not offered (its flag). */
        compare: CompareState | null;
        onCompare: () => void;
        /** "Message" (AIV-P2-074): opens Message candidates with the selection; null while it is not offered. */
        onMessage: (() => void) | null;
      } | null;
    };

type ColumnId = keyof Messages['ranking']['columns'];

/** What a bulk action hands the bar's onPreview: which action, and the ids it acts on. */
type BulkPreview = { action: 'choose' | 'pack' | 'request' | 'compare' | 'message'; ids: readonly string[] };

/** Remove from job (AIV-P1-465): opens its preview for one row, or restores a removed one. */
export type RemoveRowView = {
  onRemove: (row: CandidateRow) => void;
  onRestore: (row: CandidateRow) => void;
  pending: boolean;
};

/** "Request evidence" (AIV-P1-038/039): opens its preview for the selected applications; the app renders the preview. */
export type RequestEvidenceView = {
  onPreview: (applicationIds: readonly string[]) => void;
  onCancel: () => void;
  preview: ReactNode;
};

// A row not yet scored says where its CV is once, in the score cell; its other cells stay empty (AIV-P1-165 §9).
const scored = (render: (score: CandidateScore) => ReactNode) => (row: CandidateRow) =>
  row.score ? render(row.score) : null;

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<CandidateRow>, 'header'> & { id: ColumnId })[] = [
  // A removed row holds no position (AIV-P1-465).
  { id: 'rank', cell: (row) => (row.score && !row.removal ? <RankCell score={row.score} /> : null) },
  { id: 'candidate', sortable: true, cell: (row) => <NameCell row={row} /> },
  { id: 'score', numeric: true, sortable: true, cell: (row) => <ScoreCell row={row} /> },
  // The ceiling if every open claim holds, on its own column to sort by (AIV-P1-496); the score cell keeps its words.
  { id: 'upTo', numeric: true, sortable: true, cell: scored((s) => s.upperBound) },
  { id: 'stage', sortable: true, cell: (row) => <StageText stage={row.stage} /> },
  { id: 'verified', cell: scored((s) => <VerifiedCell score={s} />) },
  {
    id: 'suggestion',
    // A row with no evidence to score reads "Needs evidence", as its bucket counts it (AIV-P1-325).
    cell: (row) => (row.score ? <SuggestionBadge score={row.score} /> : row.noEvidence ? <NeedsEvidenceBadge /> : null),
  },
  { id: 'meetsNeed', cell: scored((s) => <MeetsNeedCell score={s} />) },
  { id: 'confidence', cell: scored((s) => <ConfidenceCell score={s} />) },
  { id: 'missing', cell: scored((s) => <MissingCell score={s} />) },
  // shortcut: "Last scored" is the latest assessment; rename it "Last review" and add scorecards with AIV-P2-006 (#120).
  { id: 'lastScored', cell: scored((s) => <ScoredCell score={s} />) },
  // The component gives it the job and the previews (AIV-P1-332).
  { id: 'nextAction', cell: () => null },
  // "More actions": "Show competencies" and "Re-assess" (AIV-P1-332); the component gives it the panel and retry.
  { id: 'actions', cell: () => null },
];

/**
 * Who is ahead and how sure we are. Every applicant stays visible; ranking orders attention (AGENTS.md 1.5).
 * `duplicates` drives the rows' merge and undo previews (AIV-P1-018); `choose` and `pack`, when this member may use
 * them, the previews of "Choose for interview" (AIV-P1-114) and "Add to decision pack" (AIV-P2-010).
 */
export function RankingTable({
  view,
  duplicates,
  choose,
  pack,
  request,
  retry,
  remove,
}: {
  view: RankingTableView;
  duplicates?: DuplicatesView;
  choose?: ChooseView | undefined;
  pack?: PackView | undefined;
  request?: RequestEvidenceView | undefined;
  /** "Try again" on a CV that could not be read or assessed (AIV-P1-134); a row offers it only when the server allows. */
  retry?: CvRetryView | undefined;
  /** "Remove from job" and "Restore to job" (AIV-P1-465), for admins and recruiters; the app renders the preview. */
  remove?: RemoveRowView | undefined;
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
  // No row with a step: the column is not drawn (AIV-P1-332).
  const anyNext = rows.some((row) => nextAction(row) !== null || (remove && row.removal));
  // Nor the menu column when no row has a menu: nothing scored to show and no re-assess for this member.
  const anyMenu = rows.some(
    (row) => row.score !== null || (row.reassess !== undefined && retry !== undefined) || (remove && removable(row)),
  );
  const columns = cells
    .filter((column) => !(ready && isHideable(column.id) && ready.hidden.includes(column.id)))
    .filter((column) => column.id !== 'nextAction' || anyNext)
    .filter((column) => column.id !== 'actions' || anyMenu)
    .map((column) => ({
      ...column,
      ...(column.id === 'candidate' && ready && { cell: nameCell(ready.jobId, duplicates) }),
      ...(column.id === 'nextAction' &&
        ready && {
          cell: nextCell(
            ready.jobId,
            choose && ((row) => openPreview('choose', [row.id])),
            request && ((row) => openPreview('request', [row.id])),
            remove,
          ),
        }),
      ...(column.id === 'actions' &&
        ready && {
          cell: actionsCell(retry, ready.onPanelChange, remove, pack && ((row) => openPreview('pack', [row.id]))),
        }),
      // A row assessed with nothing found says so with its "Re-assess" (AIV-P1-468).
      ...(column.id === 'score' && { cell: scoreCell(retry) }),
      // The ceiling is a figure read from the assessment: its basis is stated once, in the header (AGENTS.md 1.7).
      ...(column.id === 'upTo' && { basis: { kind: 'observed' as const, label: t('observed') }, width: '8rem' }),
      // The date column names the workspace time zone it shows (AGENTS.md 3.9).
      header:
        column.id === 'lastScored' ? t('lastScoredIn', { timeZone: zoneLabel(timeZone) }) : t(`columns.${column.id}`),
    }));

  return (
    <div className="flex flex-col gap-4 self-stretch">
      {/* One line (AIV-P1-255): how the list is ordered and its basis; the detail is one keystroke away. */}
      <div className="flex flex-wrap items-center gap-x-3 text-body text-text-2">
        {ready?.orderBasis === 'claims' ? (
          <>
            <StatusBadge status="informational" label={t('allZero.tag')} />
            <span className="font-bold text-text">{t('allZero.banner')}</span>
          </>
        ) : (
          <span>{t('introShort')}</span>
        )}
        <ValueBasis basis="observed" label={t('observed')} />
        {/* Open, it takes the row under the line; its state is in neither the URL nor browser storage. */}
        <details className="open:basis-full">
          <summary className="w-fit cursor-pointer rounded-xs py-2 text-text underline underline-offset-2">
            {t('howOrdered')}
          </summary>
          <div className="flex max-w-[72ch] flex-col gap-2 pb-1 text-meta leading-6">
            {ready?.orderBasis === 'claims' && ready.claimsBand && (
              <p>{t('allZero.order', { width: ready.claimsBand.width })}</p>
            )}
            {ready?.claimsBand && (
              // Inline, not flex: a flex row puts the marker alone on a line above this long rule.
              <p>
                <ValueBasis basis="observed" label={t('observed')} />{' '}
                {t('bands.rule', { width: ready.claimsBand.width, date: ready.claimsBand.measured })}
              </p>
            )}
            <p>{t('basis')}</p>
          </div>
        </details>
      </div>
      {ready?.awaitingRubric && (
        <Note className="max-w-none">
          <span className="font-bold">{t('awaitingRubric')}</span>{' '}
          {/* jobPageHref builds the path from the job id, which typed routes cannot check. */}
          <Link href={jobPageHref(ready.jobId, 'rubric') as Route} className="underline underline-offset-3">
            {t('sendRubric')}
          </Link>
        </Note>
      )}
      {duplicates && <SuccessBanner>{duplicates.done && t(`duplicates.done.${duplicates.done}`)}</SuccessBanner>}
      {ready && ready.assessed > 0 && (
        <>
          <h2 className="font-display text-section text-text">{t('simple.everyone', { count: ready.assessed })}</h2>
          {/* AIV-P1-263: each bucket narrows the list shown; every row keeps its overall rank and nothing changes. */}
          <FilterTabs
            label={t('simple.filterLabel')}
            value={ready.filters.suggestion}
            onValueChange={(value) => ready.onFiltersChange({ suggestion: SUGGESTIONS.find((s) => s === value) ?? '' })}
            tabs={[
              { value: '', label: t('simple.filterAll'), count: ready.assessed },
              ...SUGGESTIONS.map((s) => ({ value: s, label: t(`suggestion.${s}`), count: ready.counts[s] })),
            ]}
          />
          <Toolbar view={ready} />
        </>
      )}
      {ready?.canExport && ready.assessed === 0 && (
        <div className="flex justify-end">
          <ExportLink view={ready} />
        </div>
      )}
      {choose && <SuccessBanner>{choose.done !== null && t('choose.done', { count: choose.done })}</SuccessBanner>}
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
      {selection && (
        <BulkActionBar<BulkPreview>
          label={t('bulk.label')}
          selectedIds={selection.selectedIds}
          selectedLabel={t('bulk.selected', { count: selection.selectedIds.length })}
          hiddenLabel={selection.notShown > 0 ? t('bulk.notShown', { count: selection.notShown }) : undefined}
          actions={[
            ...(choose
              ? [
                  {
                    id: 'chooseForInterview',
                    label: t('bulk.choose'),
                    preview: (ids: readonly string[]) => ({ action: 'choose' as const, ids }),
                  },
                ]
              : []),
            ...(pack
              ? [
                  {
                    id: 'addToPack',
                    label: t('bulk.pack'),
                    preview: (ids: readonly string[]) => ({ action: 'pack' as const, ids }),
                  },
                ]
              : []),
            ...(request
              ? [
                  {
                    id: 'requestEvidence',
                    label:
                      selection.selectedIds.length > MAX_REQUEST
                        ? t('bulk.requestTooMany', { max: MAX_REQUEST })
                        : t('bulk.request'),
                    disabled: selection.selectedIds.length > MAX_REQUEST,
                    preview: (ids: readonly string[]) => ({ action: 'request' as const, ids }),
                  },
                ]
              : []),
            ...(selection.onMessage
              ? [
                  {
                    id: 'message',
                    label:
                      selection.selectedIds.length > MAX_MESSAGE
                        ? t('bulk.messageTooMany', { max: MAX_MESSAGE })
                        : t('bulk.message'),
                    disabled: selection.selectedIds.length > MAX_MESSAGE,
                    preview: (ids: readonly string[]) => ({ action: 'message' as const, ids }),
                  },
                ]
              : []),
            ...(selection.compare
              ? [
                  {
                    id: 'compare',
                    label: t(`bulk.compare.${selection.compare}`, { min: MIN_COMPARE, max: MAX_COMPARE }),
                    disabled: selection.compare !== 'ready',
                    preview: (ids: readonly string[]) => ({ action: 'compare' as const, ids }),
                  },
                ]
              : []),
          ]}
          // Compare and Message change nothing: each opens its page with the selected candidates, where Message's own
          // confirm card stands before anything is sent (AGENTS.md 1.5). The others open their previews.
          onPreview={({ action, ids }) =>
            action === 'compare'
              ? selection.onCompare()
              : action === 'message'
                ? selection.onMessage?.()
                : openPreview(action, ids)
          }
        />
      )}
      {ready && ready.assessing > 0 && (
        <output className="flex flex-wrap items-center gap-2 text-body text-text">
          <StatusBadge status="informational" label={t('assessing', { count: ready.assessing })} />
        </output>
      )}
      <DataTable
        caption={t('caption')}
        columns={columns}
        stackBelow={{
          title: 'candidate',
          action: 'nextAction',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={rows}
        getRowId={(row) => row.id}
        {...(ready?.sort &&
          ready.onSortChange && {
            sort: { columnId: ready.sort.column, direction: ready.sort.direction },
            onSortChange: ({ columnId, direction }: DataTableSort) => {
              const column = SORT_COLUMNS.find((c) => c === columnId);
              if (column) ready.onSortChange({ column, direction });
            },
          })}
        // Claims-only rows share a tied band of the "up to" score (AIV-P1-244): a row-group header in ink names it. The
        // heading shows no range: each row shows its exact figure, so AIV-P1-488 supersedes AIV-P1-277's "band, never exact".
        group={{
          key: (row) => (ready?.grouped && row.score?.band ? `${row.score.band.from}` : null),
          // "Tied" only heads a band of two or more: a band of one person is not tied to anyone.
          heading: (row) =>
            t(
              rows.filter((r) => r.score?.band?.from === row.score?.band?.from).length > 1
                ? 'bands.heading'
                : 'bands.single',
            ),
        }}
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
        {...(ready && ready.assessed > 0 && { footer: t('footer', { shown: rows.length, assessed: ready.assessed }) })}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
      />
      {ready && ready.notAssessed.length > 0 && (
        <NotAssessed rows={ready.notAssessed} view={ready} duplicates={duplicates} retry={retry} />
      )}
    </div>
  );
}

/**
 * "1 not assessed yet" (AIV-P1-322; no "Run first pass" link since AIV-P1-496): the applicants the ranking does not hold yet, each named with
 * where its CV is and, where a person can act, "Try again". Nobody silently drops out (AGENTS.md 1.5).
 */
function NotAssessed({
  rows,
  view,
  duplicates,
  retry,
}: {
  rows: CandidateRow[];
  view: Extract<RankingTableView, { status: 'ready' }>;
  duplicates?: DuplicatesView | undefined;
  retry?: CvRetryView | undefined;
}) {
  const t = useTranslations('ranking');
  return (
    <Card as="section" tone="inset" aria-labelledby="not-assessed" contentClassName="flex flex-col gap-2">
      <h2 id="not-assessed" className="flex flex-wrap items-center gap-x-3 text-body text-text">
        <span className="font-bold">{t('notAssessed.count', { count: rows.length })}</span>
        {/* AIV-P1-496: no link. The Inbox's "Run first pass" is not this candidate's; each row says where its CV is. */}
      </h2>
      <ul aria-label={t('notAssessed.label')} className="flex flex-col divide-y divide-border">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-2 text-body">
            <span>
              <NameCell row={row} jobId={view.jobId} duplicates={duplicates} />
            </span>
            <ScoreCell row={row} retry={retry} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * "Export CSV" (AIV-P1-209). Deviation: the Candidates artboard draws no export; it is a secondary action beside
 * Columns. A plain link, not a Next Link: a prefetch would write an export to the audit log. It always holds the whole
 * ranking, whatever the filters show, so nobody is dropped silently; with no candidates it holds the header only.
 */
function ExportLink({ view }: { view: Extract<RankingTableView, { status: 'ready' }> }) {
  const t = useTranslations('ranking');
  if (!view.canExport) return null;
  return (
    <>
      <a
        href={`/app/jobs/${view.jobId}/ranking/export`}
        aria-describedby="ranking-export-hint"
        className={buttonClassName('secondary')}
      >
        {t('export.button')}
      </a>
      <span id="ranking-export-hint" className="sr-only">
        {t('export.hint')}
      </span>
    </>
  );
}

function Toolbar({ view }: { view: Extract<RankingTableView, { status: 'ready' }> }) {
  const t = useTranslations('ranking');
  const { filters, onFiltersChange } = view;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-80 min-w-55 flex-1">
          <Label htmlFor="ranking-search" className="sr-only">
            {t('search')}
          </Label>
          <svg {...icon} strokeWidth={2} className={iconAt}>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <Input
            id="ranking-search"
            type="search"
            className="ps-9"
            placeholder={t('search')}
            value={filters.query}
            onChange={(event) => onFiltersChange({ query: event.target.value })}
          />
        </div>
        <Label htmlFor="ranking-stage" className="sr-only">
          {t('stageFilter')}
        </Label>
        <span className="relative">
          <svg {...icon} strokeWidth={2} className={iconAt}>
            {filterLines}
          </svg>
          <Select
            id="ranking-stage"
            className="w-auto ps-9"
            value={filters.stage}
            onChange={(event) => onFiltersChange({ stage: view.stages.find((s) => s === event.target.value) ?? '' })}
          >
            <option value="">{t('stageAll')}</option>
            {view.stages.map((stage) => (
              <option key={stage} value={stage}>
                {t('stageOption', { stage: t(`stages.${stage}`) })}
              </option>
            ))}
          </Select>
        </span>
        <Label htmlFor="ranking-missing" className="sr-only">
          {t('missingFilter')}
        </Label>
        <span className="relative">
          <svg {...icon} strokeWidth={2} className={iconAt}>
            {filterLines}
          </svg>
          <Select
            id="ranking-missing"
            className="w-auto ps-9"
            value={filters.missing}
            onChange={(event) => onFiltersChange({ missing: event.target.value })}
          >
            <option value="">{t('missingAny')}</option>
            {view.missingChoices.map((name) => (
              <option key={name} value={name}>
                {t('missingOption', { name })}
              </option>
            ))}
          </Select>
        </span>
        {/* "Compare top 3" moved to the page's header with Simple mode (AIV-P1-263, board S.3). */}
        <div className="ms-auto flex items-center gap-2">
          <ExportLink view={view} />
          {/* shortcut: a native disclosure, so a click outside does not close it; use a menu component once
              @credalent/ui has one. */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbles up from the
              summary and the checkboxes inside; the disclosure itself takes no other input */}
          <details className="relative" onKeyDown={closeOnEscape}>
            <summary className={buttonClassName('secondary')}>
              <svg {...icon} className="size-4">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16M15 4v16" />
              </svg>
              {t('columnsMenu')}
            </summary>
            <fieldset className="absolute end-0 z-20 mt-1 flex min-w-56 flex-col rounded-card border border-border bg-surface-raised px-3 py-2 shadow-pop">
              <legend className="sr-only">{t('columnsLegend')}</legend>
              {HIDEABLE_COLUMNS.map((column) => (
                <Checkbox
                  key={column}
                  checked={!view.hidden.includes(column)}
                  onChange={() => view.onToggleColumn(column)}
                  label={t(`columns.${column}`)}
                />
              ))}
            </fieldset>
          </details>
        </div>
      </div>
    </div>
  );
}

// The artboard's icons (Candidates.dc.html): decorative, as the label names each control.
const icon = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;
const iconAt = 'pointer-events-none absolute start-3 top-3 z-10 size-4 text-text-3';
const filterLines = <path d="M4 6h16M7 12h10M10 18h4" />;
const isHideable = (id: string): id is HideableColumn => HIDEABLE_COLUMNS.some((column) => column === id);

/** Escape closes the Columns menu and returns focus to its button (AIV-P1-165 §17). */
function closeOnEscape(event: KeyboardEvent<HTMLDetailsElement>) {
  const menu = event.currentTarget;
  if (event.key !== 'Escape' || !menu.open) return;
  menu.open = false;
  menu.querySelector('summary')?.focus();
}

// The candidate cell with the job its profile link opens for and the rows' duplicate actions, built outside render's
// component definitions.
const nameCell = (jobId: string, duplicates?: DuplicatesView) => (row: CandidateRow) => (
  <NameCell row={row} jobId={jobId} duplicates={duplicates} />
);
const scoreCell = (retry: CvRetryView | undefined) => (row: CandidateRow) => <ScoreCell row={row} retry={retry} />;
type RowAct = ((row: CandidateRow) => void) | undefined;
const nextCell = (jobId: string, onInvite: RowAct, onRequest: RowAct, remove?: RemoveRowView) => (row: CandidateRow) =>
  row.removal && remove ? (
    <RestoreButton row={row} remove={remove} />
  ) : (
    <NextActionCell
      row={row}
      jobId={jobId}
      onInvite={onInvite && (() => onInvite(row))}
      onRequest={onRequest && (() => onRequest(row))}
    />
  );
const actionsCell =
  (
    retry: CvRetryView | undefined,
    onShow: (personId: string) => void,
    remove?: RemoveRowView,
    onAddToPack?: (row: CandidateRow) => void,
  ) =>
  (row: CandidateRow) => (
    <RowMenu
      row={row}
      retry={retry}
      onShow={() => onShow(row.personId)}
      onRemove={remove && removable(row) ? () => remove.onRemove(row) : undefined}
      // A pack holds assessed people only (AIV-P2-010), so an unscored row is not offered it.
      onAddToPack={onAddToPack && row.score && !row.removal ? () => onAddToPack(row) : undefined}
    />
  );

/** "Restore to job" on a removed row (AIV-P1-465): it returns to the stage it was removed from. */
function RestoreButton({ row, remove }: { row: CandidateRow; remove: RemoveRowView }) {
  const t = useTranslations('removeFromJob');
  const tr = useTranslations('ranking');
  return (
    <Button
      size="compact"
      variant="secondary"
      disabled={remove.pending}
      aria-label={t('restoreFor', { name: labelName(row, tr('unnamed'), tr('nameNotRead')) })}
      onClick={() => remove.onRestore(row)}
    >
      {remove.pending ? t('restoring') : t('restore')}
    </Button>
  );
}

function StageText({ stage }: { stage: Stage }) {
  const t = useTranslations('ranking');
  return t(`stages.${stage}`);
}

function NameCell({
  row,
  jobId,
  duplicates,
}: {
  row: CandidateRow;
  jobId?: string;
  duplicates?: DuplicatesView | undefined;
}) {
  const t = useTranslations('ranking');
  // An unread CV's file name is not a person's name (AIV-P1-172): it is the secondary line, on the page only.
  const name = rowName(row, t('unnamed'), t('nameNotRead'));
  const best = row.score && bestAt(row.score.skills);
  return (
    <>
      {jobId ? (
        // profileHref builds the path from opaque ids, which typed routes cannot check.
        <Link
          href={profileHref(row.personId, jobId) as Route}
          className="font-bold text-text underline-offset-2 hover:underline"
        >
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
      {/* AIV-P2-140: an archived person keeps their rank and score; the icon and the word say so. */}
      {row.archived && <IconChip icon={<ArchiveIcon />} label={t('archived')} className="ms-2" />}
      {row.fileName && <span className="block text-meta text-text-2">{row.fileName}</span>}
      <span className="block text-meta text-text-2">
        <StageLine row={row} />
      </span>
      {row.removal && <RemovedLine removal={row.removal} />}
      {/* Simple mode (AIV-P1-263): the suggestion column carries the status; the name says what they are best at. */}
      {best && <span className="block text-meta text-text-2">{t('simple.bestAt', { skill: best })}</span>}
      {jobId && row.score?.reason && (
        <ReasonLine reason={row.score.reason} glance={row.score.glance} personId={row.personId} jobId={jobId} />
      )}
      {row.duplicates && duplicates && (
        <DuplicateActions rowId={row.id} duplicates={row.duplicates} view={duplicates} />
      )}
    </>
  );
}

/**
 * Why the row ranks where it does, in one line citing the evidence item on the profile (AIV-P1-165 §9). A claim is
 * tagged a claim and said to count 0: it never reads as backing (AGENTS.md 1.6). Under a status that already says
 * nothing was inspected (AIV-P1-256) the claim's line is short: "Largest claim: …, claimed at N of 5. A claim counts 0."
 */
export function ReasonLine({
  reason,
  glance,
  personId,
  jobId,
}: {
  reason: NonNullable<CandidateScore['reason']>;
  glance: Glance | undefined;
  personId: string;
  jobId: string;
}) {
  const t = useTranslations();
  const short = reason.claim && saysNothingInspected(glance);
  return (
    <span className="mt-1 flex max-w-[64ch] flex-wrap items-center gap-x-1.5 gap-y-1 text-meta text-text-2">
      {/* Neutral words, as on the profile and in Compare: the amber pill read as a failed check (#677 §10, §11). */}
      {reason.claim && !short && <span className="font-bold text-text">{t('evidence.provenance.claim')}</span>}
      <span>
        {t(short ? 'ranking.reason.claimShort' : reason.claim ? 'ranking.reason.claim' : 'ranking.reason.backed')}{' '}
        {/* Built from opaque ids, which typed routes cannot check. */}
        <Link
          href={`${profileHref(personId, jobId)}#${evidenceAnchor(reason.itemId)}` as Route}
          className="text-text underline underline-offset-2"
        >
          {reason.competency}
        </Link>
        {t(reason.claim ? 'ranking.reason.claimLevel' : 'ranking.reason.backedLevel', { level: reason.level })}
      </span>
    </span>
  );
}

/**
 * A shared claims-only band reads "Tied #4–6" and a claims-only row alone in its band "Claims only": never a rank that
 * reads as a lead on claims (AIV-P1-277, AGENTS.md 1.6). Only backed candidates show a bare rank.
 */
export function RankWords({ score }: { score: Pick<CandidateScore, 'rank' | 'tiedTo' | 'band'> }) {
  const t = useTranslations('ranking');
  return score.tiedTo ? t('tied', { from: score.rank, to: score.tiedTo }) : score.band ? t('claimsOnly') : score.rank;
}

function RankCell({ score }: { score: CandidateScore }) {
  return (
    <span className="whitespace-nowrap text-text-2 tabular-nums">
      <RankWords score={score} />
    </span>
  );
}

function VerifiedCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  const percent = verifiedPercent(score);
  return percent === null ? (
    <NotYet />
  ) : (
    <span className="whitespace-nowrap tabular-nums">{t('simple.verifiedCell', { percent })}</span>
  );
}

/** A result citing no evidence (AIV-P1-325): its suggestion is to request evidence. */
function NeedsEvidenceBadge() {
  const t = useTranslations('ranking');
  return <ReviewBadge review="moreEvidence" label={t('suggestion.moreEvidence')} />;
}

/** A suggestion orders attention: "Interview" reads supported, every other one informational, never a warning (1.5). */
export function SuggestionBadge({ score }: { score: Pick<CandidateScore, 'backedScore' | 'verifiedScore'> }) {
  const t = useTranslations('ranking');
  const bucket = suggestion(score);
  return <ReviewBadge review={bucket} label={t(`suggestion.${bucket}`)} />;
}

export function MeetsNeedCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  return (
    <LevelMeter
      level={score.meetsNeed}
      of={score.competencyCount}
      label={t('meetsNeed', { meets: score.meetsNeed, count: score.competencyCount })}
    />
  );
}

function ConfidenceCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  return t(`confidence.${score.confidence}`);
}

function MissingCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  if (score.missing.length === 0) return <span className="text-meta text-text-2">{t('noneMissing')}</span>;
  // A native disclosure: the count opens to the competencies, by mouse or keyboard (AIV-P1-165 §9).
  return (
    <details className="min-w-36 text-meta text-text-2">
      <summary className="cursor-pointer rounded-xs text-text underline underline-offset-2">
        {t('missingCount', { count: score.missing.length })}
      </summary>
      <ul className="mt-1 flex flex-col gap-0.5">
        {score.missing.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </details>
  );
}

// One look for every next step, whether it opens a page or a preview (AIV-P1-530).
const NEXT_ACTION =
  'inline-flex min-h-11 cursor-pointer items-center font-bold whitespace-nowrap text-action-text underline underline-offset-2';

/**
 * The row's next step (AIV-P1-332), from the shared `nextAction`: the ranking and Candidates show the same one. Invite
 * and Request evidence are buttons that open their previews where the page holds them (`onInvite`, `onRequest`), links
 * to where they are done with `links` (Candidates), and words alone for a member who may not take them.
 */
export function NextActionCell({
  row,
  jobId,
  onInvite,
  onRequest,
  links = false,
}: {
  row: CandidateRow;
  jobId: string;
  onInvite?: (() => void) | undefined;
  onRequest?: (() => void) | undefined;
  links?: boolean;
}) {
  const t = useTranslations('ranking');
  const next = nextAction(row);
  if (!next) return null;
  const name = labelName(row, t('unnamed'), t('nameNotRead'));
  const round = (n: number, roundName: string | null) => roundName ?? t('roundNumber', { n });
  // Each href is built from opaque ids, which typed routes cannot check.
  const link = (href: string, label: string) => (
    <Link href={href as Route} aria-label={t('next.for', { action: label, name })} className={NEXT_ACTION}>
      {label}
    </Link>
  );
  // SAFETY: a state change only opens its preview; nothing changes until a person confirms (AGENTS.md 1.5).
  const act = (label: string, onClick: (() => void) | undefined, href: string) =>
    onClick ? (
      <button
        type="button"
        aria-label={t('next.for', { action: label, name })}
        onClick={onClick}
        className={NEXT_ACTION}
      >
        {label}
      </button>
    ) : links ? (
      link(href, label)
    ) : (
      <span>{label}</span>
    );
  switch (next.kind) {
    case 'openPack':
      return link(jobPageHref(jobId, 'pack'), t('next.openPack'));
    case 'openScorecard':
      return link(scorecardHref(next.interviewId), t('openScorecard'));
    case 'schedule':
      return link('/app/interviews', t('scheduleRound', { round: round(next.round, next.roundName) }));
    case 'openRound':
      return link(scorecardHref(next.interviewId), t('next.openRound', { round: round(next.round, next.roundName) }));
    case 'recordDecision':
      return link(jobPageHref(jobId, 'pack'), t('next.recordDecision', { round: round(next.round, next.roundName) }));
    case 'invite':
      // The ranking's ?invite= opens the choose preview for this application (AIV-P1-266).
      return act(t('next.invite'), onInvite, `${jobPageHref(jobId, 'candidates')}?invite=${row.id}`);
    case 'requestEvidence':
      // The profile holds "Request evidence" with its preview (AIV-P1-264).
      return act(t('next.requestEvidence'), onRequest, profileHref(row.personId, jobId));
  }
}

function ScoredCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  return <span className="whitespace-nowrap tabular-nums">{t('scoredOn', { value: score.assessedAt })}</span>;
}
