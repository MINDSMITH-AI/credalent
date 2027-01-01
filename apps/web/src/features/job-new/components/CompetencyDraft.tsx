// Add a job, step 2 (artboard 3.2c RoleNew3.dc.html, AIV-P1-698; first RoleNew, AIV-P1-008): "What Credalent took out" as
// an accordion list, then Credalent's suggestions folded to one line. Deviations from the artboard:
// - The app's words: Mandatory and Desirable (not Must and Nice), and the levels Foundation to Expert (AIV-P1-557).
// - A row's keyboard control is the shared Accordion's chevron at its end, not the competency's name (a click on the name
//   opens it too). The tabs are the shared FilterTabs (a radio group, not ARIA tabs).
// - The stepper and Mandatory/Desirable are stacked at the row's end, not side by side, so the name and chips keep its width.
// - The stepper moves in steps of 5 and the other weights share the rest at once; a weight typed in Edit changes only its
//   row, and "Balance the others" proposes the rest (AIV-P1-289, AIV-P1-482).
// - The open row's details are stacked, not three columns, on the shared Accordion's grey body (not brand-tinted); the
//   "Missing skills" count is the shared FilterTabs' neutral one, not the warning colour.
// - The stepper, Mandatory/Desirable and the level pips are 44 px targets (the house minimum), not the artboard's 30.
// - Why a skill was missed, or that none is intended, is not drawn: there is no data for it. A competency with none says "No
//   skills yet", with its suggested skills and "Add all".
// - Edit opens fields in the row (name, evidence, typed weight, level, type) with Done.
// - Skill chips keep their own look: a skill the catalogue lacks says "not in the catalogue" instead of a warn chip with a
//   flag, and the page title above is unchanged.
// - The suggestions are neutral, not the artboard's violet: violet is the assistant's alone (DESIGN.md).
// - "Credalent suggests" holds Credalent's and the industry kit's competencies; one added moves up into the list, one removed
//   moves back (AIV-P1-289: suggestions start out of the guide). Their "Why:" sits behind "Why suggested?".
// - The industry choice, "Copy competencies from an earlier job" and the role templates are not on the artboard: they sit
//   below the suggestions.
// - The sticky "Weights 100%" bar, "Discard", "Save draft" and "Send to hiring owner" are not ported (not this ticket): the
//   total stays under the list, and Cancel, "Save draft" and Save are in the page's bottom bar.
// - AIV-P1-289, AIV-P1-482: weights rebalance to 100% on a tick, a removal or a new row, holding the weights the recruiter
//   typed. Save waits for 100%.
// - AIV-P1-484: the fairness guard's renames are named under the list, with their reason (AGENTS.md 1.5).
// - AIV-P1-485: after "Replace and draft" a plain notice lists the competencies added, removed and renamed.
// - AIV-P1-482: switching industry keeps the competencies the recruiter added, says so and offers Undo.
// - AIV-P1-507: the "Draft · N%" chip and its note show while there are kept competencies; N is their weight total.
// - AIV-P1-289: the left-out note quotes the line it left out, which the artboard does not show.
import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  Button,
  Card,
  Chip,
  EvidenceHighlight,
  FilterTabs,
  IconButton,
  Label,
  PreviewConfirmCard,
  RadioGroup,
  Select,
  Skeleton,
} from '@credalent/ui';
import { Plus, TriangleAlert } from 'lucide-react';
import { CompetencyExcerpts, CompetencyItem, type RowHandlers } from './CompetencyItem.tsx';
import {
  RUBRIC_MAX,
  isSuggestion,
  type Choice,
  type DraftCompetency,
  type DraftResult,
  type DraftRow,
  type RedraftChange,
  type RowErrors,
  type SkillTag,
} from '../domain/draft.ts';

type CompetencyDraftProps = RowHandlers & {
  result: DraftResult;
  rows: readonly DraftRow[];
  editingId: string | null;
  /** The open competency, and the one whose name takes the focus (AIV-P1-698). */
  openId: string | null;
  focusId: string | null;
  /** The kept competencies with no skill yet (the controller's summary). */
  summary: { missing: readonly string[] };
  /** A description is being read: the list shows its loading state. */
  reading: boolean;
  /** The row the recruiter last removed, announced until it is restored. */
  removedId: string | null;
  drafting: boolean;
  /** The title as typed, for "Credalent reads the description for Senior AI Engineer". */
  title: string;
  /** The chosen job type's "Evidence that counts" line, translated; null before a job type is chosen. */
  evidence: string | null;
  /** Fields to fix in kept rows, once a save was tried (AIV-P1-010). */
  errors: RowErrors;
  /** The chosen industry, whose pack's suggestions are rows (AIV-P1-064); null for none. */
  industry: string | null;
  /** The industries to choose from, from the published catalogue, in its order. */
  packs: readonly Choice[];
  /** "More from this pack": the pack's other competencies, each with Add. */
  more: readonly DraftCompetency[];
  /** The competency named as a regional hint that the recruiter last tried to make mandatory. */
  refusedId: string | null;
  onIndustry: (key: string | null) => void;
  /** "Add industry skills" or "Not this industry" is open: the industries to choose from show. */
  industriesOpen: boolean;
  onToggleIndustries: () => void;
  /** The earlier jobs whose rubric can be copied (AIV-P1-165), each named apart (AIV-P1-482); empty when none. */
  earlierJobs: readonly { value: string; label: string; title: string }[];
  /** Copies that job's competencies into the draft; `from` is the job as the list names it, `title` its title. */
  onDuplicate: (jobId: string, from: string, title: string) => void;
  /** The workspace's role templates (AIV-P1-559), to start the draft from; empty when it has none. */
  templates: readonly { value: string; label: string }[];
  /** Fills the draft from that template; the recruiter reviews it and saves it as the job's unapproved rubric. */
  onTemplate: (templateId: string, name: string) => void;
  /** A copy waiting for "Replace", with the job's title and how many competencies it would replace; null otherwise. */
  copying: { title: string; count: number } | null;
  onConfirmCopy: () => void;
  onCancelCopy: () => void;
  /** The kept weights' total. */
  total: number;
  /** A save was tried while the weights did not total 100. */
  totalRefused: boolean;
  /** Adding or removing a competency just changed other weights (AIV-P1-289): the page says so. */
  rebalanced: boolean;
  /** "Balance the others": the rows whose weight would change, while its preview asks; null otherwise. */
  balancing: readonly { name: string; from: number; to: number }[] | null;
  /** Opens the preview, or shows the weight to fix first. */
  onBalance: () => void;
  onConfirmBalance: () => void;
  onCancelBalance: () => void;
  /** How many competencies the recruiter added an industry switch kept, with Undo; null when no notice shows. */
  industryKept: number | null;
  /** What the last redraft changed (AIV-P1-485); null when nothing shows. */
  redraftNotice: RedraftChange | null;
  onUndoIndustry: () => void;
  onAddFromPack: (competency: DraftCompetency) => void;
  onStep: (id: string, weightPercent: number) => void;
  onOpen: (id: string | null) => void;
  onSelect: (id: string) => void;
  /** A save was tried with no competency kept. */
  emptyRubric: boolean;
  onAdd: () => void;
  onUseStarters: () => void;
  /** The skill tags under each competency, with adding and removing one (AIV-P1-670). */
  skills: {
    forRow: (rowId: string) => SkillTag[];
    onAdd: (rowId: string, name: string) => void;
    onRemove: (rowId: string, name: string) => void;
    onPick: (rowId: string, name: string) => void;
    /** Names outside the catalogue filed for the operator's review (AIV-P1-558). */
    forReview: number;
  };
  /** The catalogue's skill names "Add a skill" suggests. */
  skillNames: readonly string[];
  /**
   * Each kept description competency's number and the description spans marked with it in "Your description" (AIV-P1-697):
   * a row whose line is marked there shows its number here instead of repeating the quote.
   */
  description: { numbers: Record<string, number>; citations: { sourceId: string }[] };
};

const strong = (chunks: ReactNode) => <strong className="font-bold">{chunks}</strong>;

/** Add a job, step 2 "Competencies, drafted and suggested" (artboard 3.2c, AIV-P1-008, AIV-P1-009, AIV-P1-698). */
export function CompetencyDraft(props: CompetencyDraftProps) {
  const t = useTranslations('jobDraft');
  const names = new Intl.ListFormat(useLocale(), { type: 'conjunction' });
  const tJob = useTranslations('jobNew');
  const ta = useTranslations('access');
  const { result, rows, industry } = props;
  const [tab, setTab] = useState<'all' | 'missing'>('all');
  // A row removed under "Missing skills" stays there with Restore, until the tab changes or it is restored.
  const [removedUnderTab, setRemovedUnderTab] = useState<string | null>(null);
  const packLabel = (key: string | undefined) => props.packs.find((p) => p.key === key)?.label ?? null;
  // A removed suggestion waits in the folded card. One of a kit no longer chosen has no place there, so it stays listed.
  const waitsInFold = (row: DraftRow) => isSuggestion(row) && (!row.pack || row.pack.key === industry);
  const on: RowHandlers = {
    onEdit: props.onEdit,
    onDone: props.onDone,
    onChange: props.onChange,
    onTouch: props.onTouch,
    onRemove: (id) => {
      // A suggestion leaves the list for the folded card below: that card's line takes the focus its button had.
      const row = rows.find((r) => r.id === id);
      if (row && waitsInFold(row)) document.querySelector<HTMLElement>('#job-draft-suggestions button')?.focus();
      if (tab === 'missing') setRemovedUnderTab(id);
      props.onRemove(id);
    },
    onRestore: (id) => {
      setRemovedUnderTab(null);
      props.onRestore(id);
    },
    onStep: props.onStep,
    onOpen: props.onOpen,
    onSelect: props.onSelect,
  };
  // The list: every kept competency, and a removed one that does not wait in the folded card, to restore.
  const listed = rows.filter((row) => !row.removed || !waitsInFold(row));
  const unticked = rows.filter((row) => row.removed && waitsInFold(row));
  const suggested = unticked.filter((row) => row.origin === 'suggested_by_aivera');
  const fromPack = unticked.filter((row) => row.pack);
  const kept = rows.filter((row) => !row.removed);
  const { missing } = props.summary;
  // The open, edited and just-removed rows stay, so a row never leaves from under the recruiter's focus.
  // Under "Missing skills" a row that gets its first skill opens, so it does not leave from under the focus.
  const keepShown = (change: (rowId: string, name: string) => void) => (rowId: string, name: string) => {
    if (tab === 'missing') props.onOpen(rowId);
    change(rowId, name);
  };
  const skills = {
    onAdd: keepShown(props.skills.onAdd),
    onRemove: keepShown(props.skills.onRemove),
    onPick: keepShown(props.skills.onPick),
  };
  const inTab = (row: DraftRow) =>
    tab === 'all' || [...missing, props.openId, props.editingId, removedUnderTab].includes(row.id);
  const industryLabel = industry && packLabel(industry);
  const detected = result.status === 'drafted' && result.industry?.key === industry ? result.industry : null;
  const drafted = result.status === 'drafted';
  const { total } = props;
  const removed = rows.find((row) => row.id === props.removedId && row.removed);
  const notice = {
    // The help before drafting sits above "Draft competencies" (AIV-P1-382), in the form.
    idle: null,
    invalid: null,
    needsJobType: null,
    empty: t('empty'),
    drafted: drafted && !result.competencies.some((c) => c.origin === 'from_description') ? t('none') : null,
    // Said beside "Draft competencies", the button that was pressed (AIV-P1-800).
    failed: null,
    budget: null,
    copied:
      result.status === 'copied'
        ? result.template
          ? t('templateCopied', { name: result.from, skipped: result.skipped ?? 0 })
          : t('copied', { job: result.from })
        : null,
    copyFailed: t('copyFailed'),
    saveFailed: ta('saveFailed'),
    saveForbidden: ta('saveForbidden'),
  }[result.status];
  const alert = ['copyFailed', 'saveFailed', 'saveForbidden'].includes(result.status);
  const suggestions = (list: readonly DraftRow[], label: string) =>
    list.length > 0 && (
      <ul aria-label={label} className="flex flex-col gap-2">
        {list.map((row) => (
          <li
            key={row.id}
            className="flex items-start gap-3 rounded-control border border-border bg-surface-subtle px-4 py-3 text-label"
          >
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
              <Chip>
                {row.origin === 'suggested_by_aivera'
                  ? t('suggestedBy')
                  : t('fromPack', { industry: packLabel(row.pack?.key) ?? '' })}
              </Chip>
              {row.deprecated && (
                <Chip icon={<TriangleAlert aria-hidden="true" className="size-3.5" />}>{t('deprecated')}</Chip>
              )}
              <span className="font-bold text-text">{row.name}</span>
              {row.evidenceExpected && (
                <span className="text-meta text-text-2">
                  {t('evidenceExpected', { evidence: row.evidenceExpected })}
                </span>
              )}
              {row.why !== null && (
                <details className="text-meta text-text">
                  <summary className="cursor-pointer font-bold underline underline-offset-2">
                    {t('whySuggested')}
                  </summary>
                  <p className="mt-1">{row.why}</p>
                  <CompetencyExcerpts row={row} />
                </details>
              )}
            </div>
            {kept.length < RUBRIC_MAX && (
              <IconButton
                label={t('addAction')}
                aria-label={t('addFromPack', { name: row.name })}
                icon={<Plus aria-hidden="true" className="size-4" />}
                onClick={() => {
                  props.onRestore(row.id);
                  props.onSelect(row.id);
                }}
              />
            )}
          </li>
        ))}
      </ul>
    );
  const hasPackChoices = drafted || props.earlierJobs.length > 0 || props.templates.length > 0;

  return (
    <>
      <Card as="section" aria-labelledby="job-draft-heading" aria-busy={props.drafting} flush>
        <div className="flex flex-col gap-3 p-6 max-sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-60">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 id="job-draft-heading" className="font-display text-section text-text">
                  {drafted ? t('tookOut') : t('heading')}
                </h2>
                {/* The weights' own total, never a figure of ours (AGENTS.md 1.7). */}
                {kept.length > 0 && <Chip>{t('draftChip', { total })}</Chip>}
              </div>
              {drafted && <p className="text-meta text-text-2">{t('tookOutHint')}</p>}
            </div>
            {result.status !== 'idle' && result.status !== 'invalid' && kept.length < RUBRIC_MAX && (
              <Button onClick={props.onAdd}>
                <Plus aria-hidden="true" className="size-4" />
                {t('add')}
              </Button>
            )}
          </div>
          {kept.length > 0 && <p className="text-body text-text-2">{t('draftedNote')}</p>}
          {/* Announces the wait and a removal: label changes and new rows are not read out, a polite region's text is. */}
          <output className="sr-only">
            {props.drafting
              ? tJob('drafting')
              : removed
                ? t('removed', { name: removed.name || t('newCompetency') })
                : ''}
          </output>
          {notice && (
            <p
              role={alert ? 'alert' : undefined}
              className={alert ? 'text-body font-bold text-text' : 'text-body text-text-2'}
            >
              {notice}
            </p>
          )}
          {props.redraftNotice && (
            <div className="flex flex-col gap-1 text-body text-text">
              <p>{t('redraftChanged', { now: props.redraftNotice.now, was: props.redraftNotice.was })}</p>
              {props.redraftNotice.added.length > 0 && (
                <p>{t('redraftAdded', { names: names.format(props.redraftNotice.added) })}</p>
              )}
              {props.redraftNotice.removed.length > 0 && (
                <p>{t('redraftRemoved', { names: names.format(props.redraftNotice.removed) })}</p>
              )}
              {props.redraftNotice.renamed.map((r) => (
                <p key={r.from}>{t('redraftRenamed', { from: r.from, to: r.to })}</p>
              ))}
            </div>
          )}
          {/* Lines left out are listed under "Your description" (AIV-P1-697); a rename stays with the competencies. */}
          {drafted &&
            result.guardNotes.map(
              (note) =>
                note.kind === 'renamed' && (
                  <p key={`r-${note.from}`} className="text-body text-text">
                    {t('renamed', { from: note.from, to: note.to })}
                  </p>
                ),
            )}
        </div>
        {props.reading && (
          <div className="flex flex-col gap-3 px-6 pb-6">
            {['w-full', 'w-11/12', 'w-4/5'].map((width) => (
              <Skeleton key={width} className={width} />
            ))}
          </div>
        )}
        {/* Hidden, not removed, while a new draft is read, so nothing typed is lost. */}
        <div hidden={props.reading}>
          {listed.length > 0 && (
            <>
              <div className="px-4">
                <FilterTabs
                  label={t('tabs.label')}
                  value={tab}
                  onValueChange={(value) => {
                    setTab(value === 'missing' ? 'missing' : 'all');
                    setRemovedUnderTab(null);
                    // "Missing skills" shows only those; the row being edited stays.
                    if (value === 'missing' && !props.editingId) props.onOpen(null);
                  }}
                  tabs={[
                    { value: 'all', label: t('tabs.all'), count: kept.length },
                    { value: 'missing', label: t('tabs.missing'), count: missing.length },
                  ]}
                />
              </div>
              <ul aria-label={t('listLabel')}>
                {listed.map((row) => (
                  <CompetencyItem
                    key={row.id}
                    // Hidden, not removed, so a row keeps its own state while the tab filters it out.
                    hidden={!inTab(row)}
                    row={row}
                    number={kept.indexOf(row) + 1}
                    open={row.id === props.openId}
                    editing={row.id === props.editingId}
                    focus={row.id === props.focusId}
                    mapped={props.description.citations.some((c) => c.sourceId === row.id)}
                    // Alone it holds 100%; with others, each of them keeps at least 1%.
                    minWeight={kept.length === 1 ? 100 : 1}
                    maxWeight={100 - (kept.length - 1)}
                    error={props.errors[row.id]}
                    refused={row.id === props.refusedId}
                    removed={row.id === props.removedId}
                    packLabel={packLabel(row.pack?.key)}
                    tags={props.skills.forRow(row.id)}
                    skillNames={props.skillNames}
                    skills={skills}
                    on={on}
                  />
                ))}
              </ul>
              {tab === 'missing' && missing.length === 0 && (
                <p className="border-t border-border px-6 py-3 text-body text-text-2">{t('nothingMissing')}</p>
              )}
            </>
          )}
          {drafted && listed.length === 0 && <p className="px-6 pb-3 text-body text-text-2">{t('noRows')}</p>}
        </div>
        <div className="flex flex-col gap-3 border-t border-border p-6 max-sm:p-4">
          {result.status === 'drafted' && result.skillsUnavailable && (
            <p className="text-body text-text">{t('skills.failed')}</p>
          )}
          {props.skills.forReview > 0 && (
            <p className="text-body text-text">{t('skills.review', { count: props.skills.forReview })}</p>
          )}
          {rows.some((row) => !row.removed) &&
            (total === 100 ? (
              <p className="text-meta font-bold text-text">{t('weightsTotal', { total })}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-meta font-bold text-text">{t('weightsOff', { total })}</p>
                <Button size="compact" onClick={props.onBalance}>
                  {t('balance')}
                </Button>
              </div>
            ))}
          <output className="block text-meta text-text">{props.rebalanced && t('rebalanced')}</output>
          {props.totalRefused && (
            <p role="alert" className="text-meta font-bold text-err-text">
              {t('weightsMust')}
            </p>
          )}
          {props.evidence && (
            <dl className="flex flex-wrap gap-x-2 text-meta">
              <dt className="font-bold text-text">{t('evidenceCounts')}</dt>
              <dd className="text-text-2">{props.evidence}</dd>
            </dl>
          )}
          {result.status !== 'idle' && result.status !== 'invalid' && rows.every((row) => row.removed) && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={props.onUseStarters}>{t('useStarters')}</Button>
            </div>
          )}
          {props.emptyRubric && (
            <p role="alert" className="text-meta font-bold text-err-text">
              {t('emptyRubric')}
            </p>
          )}
          {rows.length > 0 && <p className="text-meta text-text-2">{t('notSaved')}</p>}
        </div>
      </Card>
      {/* Also with only kept suggestions (a copied job's), so a removed one has this line to take the focus. */}
      {(drafted || rows.some(isSuggestion)) && (
        <Card as="section" aria-labelledby="job-draft-suggestions-title">
          <div id="job-draft-suggestions">
            <Accordion
              title={
                <span className="flex flex-col items-start gap-1">
                  <span id="job-draft-suggestions-title" className="text-meta font-bold text-text-2">
                    {t('suggestsTitle')}
                  </span>
                  <span>{t('suggestsCount', { count: unticked.length + props.more.length })}</span>
                </span>
              }
            >
              <div className="flex flex-col gap-3 pt-2">
                {/* All added: neither line, so it never reads as if none had been found. */}
                {drafted && suggested.length > 0 && (
                  <h3 className="text-body font-bold text-text">{t('suggestions', { count: suggested.length })}</h3>
                )}
                {drafted && !rows.some((row) => row.origin === 'suggested_by_aivera') && (
                  <p className="text-body text-text-2">{t('noSuggestions')}</p>
                )}
                {suggestions(suggested, t('suggestionsCaption'))}
                {industryLabel && (fromPack.length > 0 || props.more.length > 0) && (
                  <>
                    {fromPack.length > 0 && (
                      <h3 className="text-body font-bold text-text">
                        {t('packSuggestions', { key: industry, industry: industryLabel, count: fromPack.length })}
                      </h3>
                    )}
                    {suggestions(fromPack, t('packCaption', { industry: industryLabel }))}
                    {props.more.length > 0 && (
                      <>
                        <h3 className="text-body font-bold text-text">{t('more')}</h3>
                        <ul className="flex flex-col gap-2">
                          {props.more.map((c) => (
                            <li key={c.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="font-bold text-text">{c.name}</span>
                              <span className="text-meta text-text-2">
                                {t('evidenceExpected', { evidence: c.evidenceExpected })}
                              </span>
                              {kept.length < RUBRIC_MAX && (
                                <IconButton
                                  label={t('addAction')}
                                  aria-label={t('addFromPack', { name: c.name })}
                                  icon={<Plus aria-hidden="true" className="size-4" />}
                                  onClick={() => props.onAddFromPack(c)}
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </>
                )}
                {industryLabel &&
                  fromPack.length === 0 &&
                  props.more.length === 0 &&
                  !rows.some((row) => row.pack?.key === industry) && (
                    <p className="text-body text-text-2">{t('packEmpty', { industry: industryLabel })}</p>
                  )}
              </div>
            </Accordion>
          </div>
        </Card>
      )}
      {hasPackChoices && (
        <Card contentClassName="flex flex-col gap-3">
          {props.earlierJobs.length > 0 && (
            // Its own form, beside step 1's: choosing a job here posts nothing of the job being added.
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const jobId = String(new FormData(e.currentTarget).get('source') ?? '');
                const from = props.earlierJobs.find((job) => job.value === jobId);
                if (from) props.onDuplicate(jobId, from.label, from.title);
              }}
            >
              <div className="flex flex-col gap-1">
                <Label htmlFor="job-draft-source">{t('duplicate')}</Label>
                <Select id="job-draft-source" name="source" defaultValue="" required>
                  <option value="" disabled>
                    {t('duplicateChoose')}
                  </option>
                  {props.earlierJobs.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" disabled={props.drafting}>
                {t('duplicateAction')}
              </Button>
            </form>
          )}
          {props.templates.length > 0 && (
            // Its own form, as the earlier jobs': choosing a template here posts nothing of the job being added.
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const id = String(new FormData(e.currentTarget).get('template') ?? '');
                const from = props.templates.find((template) => template.value === id);
                if (from) props.onTemplate(id, from.label);
              }}
            >
              <div className="flex flex-col gap-1">
                <Label htmlFor="job-draft-template">{t('template')}</Label>
                <Select id="job-draft-template" name="template" defaultValue="" required>
                  <option value="" disabled>
                    {t('templateChoose')}
                  </option>
                  {props.templates.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" disabled={props.drafting}>
                {t('templateAction')}
              </Button>
            </form>
          )}
          {drafted && (
            <>
              {detected && industryLabel && (
                <div className="mt-3 flex flex-col gap-1">
                  <p className="text-body text-text">
                    {t.rich('industryDetected', {
                      key: industry,
                      industry: industryLabel,
                      strong,
                    })}
                  </p>
                  {detected.excerpts.map((excerpt) => (
                    <p key={`${excerpt.start}-${excerpt.end}`} className="text-meta text-text-2">
                      {t('citedFrom')}{' '}
                      <EvidenceHighlight
                        text={excerpt.text}
                        citations={[{ start: excerpt.start, end: excerpt.end, sourceId: 'description' }]}
                        markLabel={t('markLabel')}
                        source={t('descriptionSource')}
                      />
                    </p>
                  ))}
                </div>
              )}
              {!detected && industryLabel && (
                <p className="mt-3 text-body text-text">{t('industryChosen', { industry: industryLabel })}</p>
              )}
              {props.industryKept !== null && (
                <output className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-body text-text">{t('industryKept', { count: props.industryKept })}</span>
                  <Button size="compact" onClick={props.onUndoIndustry}>
                    {t('undo')}
                  </Button>
                </output>
              )}
              {/* A real button (AIV-P1-165). The group stays open after a choice, with the chosen industry marked. */}
              <div>
                <Button
                  variant="ghost"
                  size="compact"
                  aria-expanded={props.industriesOpen}
                  aria-controls="job-draft-industries"
                  onClick={props.onToggleIndustries}
                >
                  {industry ? t('notThisIndustry') : t('addIndustry')}
                </Button>
                <div id="job-draft-industries" hidden={!props.industriesOpen} className="mt-2">
                  <RadioGroup
                    legend={t('industries')}
                    value={industry ?? ''}
                    onValueChange={(value) => props.onIndustry(value || null)}
                    options={[...props.packs, null].map((pack) => ({
                      value: pack?.key ?? '',
                      label: pack ? (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          {pack.label}
                          {pack.deprecated && (
                            <Chip icon={<TriangleAlert aria-hidden="true" className="size-3.5" />}>
                              {t('deprecated')}
                            </Chip>
                          )}
                        </span>
                      ) : (
                        t('noIndustry')
                      ),
                    }))}
                  />
                </div>
              </div>
            </>
          )}
        </Card>
      )}
      <PreviewConfirmCard
        open={props.balancing !== null}
        onOpenChange={(open) => !open && props.onCancelBalance()}
        title={t('balanceTitle')}
        confirmLabel={t('balanceConfirm')}
        pendingLabel={t('balanceConfirm')}
        cancelLabel={t('balanceCancel')}
        consequence={t('balanceConsequence')}
        errorMessage={ta('saveFailed')}
        closeLabel={tJob('close')}
        onConfirm={props.onConfirmBalance}
        onCancel={props.onCancelBalance}
      >
        <ul className="list-disc ps-5">
          {props.balancing?.map((change, i) => (
            <li key={i}>
              {t('balanceRow', { name: change.name || t('newCompetency'), from: change.from, to: change.to })}
            </li>
          ))}
        </ul>
      </PreviewConfirmCard>
      <PreviewConfirmCard
        open={props.copying !== null}
        onOpenChange={(open) => !open && props.onCancelCopy()}
        title={t('replaceTitle', { count: props.copying?.count ?? 0, job: props.copying?.title ?? '' })}
        confirmLabel={t('replace')}
        pendingLabel={t('replace')}
        cancelLabel={t('keepMine')}
        errorMessage={ta('saveFailed')}
        closeLabel={tJob('close')}
        onConfirm={props.onConfirmCopy}
        onCancel={props.onCancelCopy}
      />
    </>
  );
}
