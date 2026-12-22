// Deviations from the RoleNew artboard (AIV-P1-165, #677 section 2):
// - A suggestion's "Why:" sentence and the description lines it rests on sit behind "Why suggested?"; the artboard
//   shows them open. The list of competencies leads.
// - "Copy competencies from an earlier job" is not on the artboard: it copies an earlier job's competencies into the
//   draft, asking first when it would replace competencies already there (AIV-P1-482).
// - AIV-P1-289: suggestions (Credalent's, a pack's) start unticked, with Add, where the artboard shows
//   them kept with Remove; the drafted ones alone start in the scoring guide. An unticked suggestion shows no weight,
//   level or type until added: they apply only once it is in the scoring guide.
// - AIV-P1-289, AIV-P1-482: weights rebalance to 100% on a tick, a removal or a new row, holding the weights the
//   recruiter typed; a typed weight changes only its row, and "Balance the others" proposes the rest. The artboard's
//   "Weights rebalance when you save" is not shown: the total is stated, and Save waits for 100%.
// - AIV-P1-484: the fairness guard's notes ("Renamed ...", "Left out: ... It asks for ...") are not on the artboard: each
//   renamed item and each description line left out is named under the list, with its reason, so a person sees what
//   the guard changed (AGENTS.md 1.5). The artboard shows one generic left-out line.
// - AIV-P1-485: after "Replace and draft" a plain notice lists the competencies added, removed and renamed; the
//   artboard has none.
// - AIV-P1-482: switching industry keeps the competencies the recruiter added, says so and offers Undo.
// - AIV-P1-507: the "Draft · N%" chip and its note show while there are kept competencies; N is their weight total.
// - AIV-P1-289: the left-out note quotes the line it left out, which the artboard does not show.
import type { ReactNode } from 'react';
import { useLocale, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  IconButton,
  RowActions,
  Chip,
  DataTable,
  EvidenceHighlight,
  Input,
  Label,
  PreviewConfirmCard,
  RadioGroup,
  Select,
  Textarea,
  type DataTableColumn,
} from '@credalent/ui';
import { Check, Pencil, Plus, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { SkillTags } from './SkillTags.tsx';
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

type RowHandlers = {
  onEdit: (id: string) => void;
  /** Closes the row only when it passes (AIV-P1-482); otherwise it stays open with its field errors. */
  onDone: (id: string) => void;
  onChange: (id: string, change: Partial<DraftCompetency>) => void;
  /** The name was left: its error may show from now. */
  onTouch: (id: string) => void;
  onRemove: (id: string) => void;
  onRestore: (id: string) => void;
};

type CompetencyDraftProps = RowHandlers & {
  result: DraftResult;
  rows: readonly DraftRow[];
  editingId: string | null;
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

type Row = DraftRow & {
  /** Its number in "Your description" (AIV-P1-697); undefined for a row not drawn from it. */
  number: number | undefined;
  /** Its line is marked in "Your description", so the row does not repeat the quote. */
  mapped: boolean;
  editing: boolean;
  on: RowHandlers;
  error: RowErrors[string] | undefined;
  refused: boolean;
  /** The name of the pack the row came from; null for any other row. */
  packLabel: string | null;
  tags: SkillTag[];
  skillNames: readonly string[];
  onAddSkill: (name: string) => void;
  onRemoveSkill: (name: string) => void;
  onPickSkill: (name: string) => void;
};

const LEVELS = [1, 2, 3, 4, 5] as const;
const strong = (chunks: ReactNode) => <strong className="font-bold">{chunks}</strong>;
// Stable, so it runs once when the field mounts (Edit or Add competency), not on every render.
const focusOnMount = (element: HTMLInputElement | null) => element?.focus();

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: 'competency' | 'weight' | 'level' | 'type' | 'actions' })[] =
  [
    { id: 'competency', cell: (row) => <CompetencyCell row={row} /> },
    { id: 'weight', numeric: true, cell: (row) => <WeightCell row={row} /> },
    { id: 'level', cell: (row) => <LevelCell row={row} /> },
    { id: 'type', cell: (row) => <TypeCell row={row} /> },
    { id: 'actions', actions: true, cell: (row) => <ActionsCell row={row} /> },
  ];

/** Add a job, step 2 "Competencies, drafted and suggested" (RoleNew artboard, AIV-P1-008, AIV-P1-009). */
export function CompetencyDraft(props: CompetencyDraftProps) {
  const t = useTranslations('jobDraft');
  const names = new Intl.ListFormat(useLocale(), { type: 'conjunction' });
  const tJob = useTranslations('jobNew');
  const ta = useTranslations('access');
  const { result, rows, industry } = props;
  const packLabel = (key: string | undefined) => props.packs.find((p) => p.key === key)?.label ?? null;
  const columns = cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }));
  const tc = useTranslations('tableCards');
  const stack = {
    title: 'competency',
    action: 'actions',
    sortLabel: tc('sortLabel'),
    ascendingLabel: tc('ascending'),
    descendingLabel: tc('descending'),
  };
  const on = {
    onEdit: props.onEdit,
    onDone: props.onDone,
    onChange: props.onChange,
    onTouch: props.onTouch,
    onRemove: props.onRemove,
    onRestore: props.onRestore,
  };
  const toRows = (list: DraftRow[]) =>
    list.map((row) => ({
      ...row,
      editing: row.id === props.editingId,
      on,
      error: props.errors[row.id],
      refused: row.id === props.refusedId,
      packLabel: packLabel(row.pack?.key),
      tags: props.skills.forRow(row.id),
      skillNames: props.skillNames,
      number: props.description.numbers[row.id],
      mapped: props.description.citations.some((c) => c.sourceId === row.id),
      onAddSkill: (name: string) => props.skills.onAdd(row.id, name),
      onRemoveSkill: (name: string) => props.skills.onRemove(row.id, name),
      onPickSkill: (name: string) => props.skills.onPick(row.id, name),
    }));
  const suggested = rows.filter((row) => row.origin === 'suggested_by_aivera');
  // A competency kept from another industry's kit (AIV-P1-482) is listed with the recruiter's own.
  const fromPack = rows.filter((row) => row.pack && row.pack.key === industry);
  const own = rows.filter((row) => row.origin !== 'suggested_by_aivera' && !fromPack.includes(row));
  const kept = (origin: DraftRow['origin']) => rows.filter((row) => row.origin === origin && !row.removed).length;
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
    failed: t('failed'),
    budget: t('budget'),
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
  const alert = ['failed', 'budget', 'copyFailed', 'saveFailed', 'saveForbidden'].includes(result.status);

  return (
    <Card
      as="section"
      aria-labelledby="job-draft-heading"
      aria-busy={props.drafting}
      contentClassName="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="job-draft-heading" className="font-display text-section text-text">
          {t('heading')}
        </h2>
        {/* The weights' own total, never a figure of ours (AGENTS.md 1.7). */}
        {rows.some((row) => !row.removed) && <Chip>{t('draftChip', { total })}</Chip>}
      </div>
      {rows.some((row) => !row.removed) && <p className="text-body text-text-2">{t('draftedNote')}</p>}
      {/* Announces the wait and a removal: label changes and new rows are not read out, a polite region's text is. */}
      <output className="sr-only">
        {props.drafting ? tJob('drafting') : removed ? t('removed', { name: removed.name || t('newCompetency') }) : ''}
      </output>
      {notice && (
        <p
          role={alert ? 'alert' : undefined}
          className={alert ? 'text-body font-bold text-text' : 'text-body text-text-2'}
        >
          {notice}
        </p>
      )}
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
        <h3 className="text-body font-bold text-text">{t('fromDescription', { count: kept('from_description') })}</h3>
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
      {(own.length > 0 || drafted) && (
        <DataTable
          caption={t('caption')}
          columns={columns}
          stackBelow={stack}
          rows={toRows(own)}
          getRowId={(row) => row.id}
          emptyMessage={t('noRows')}
        />
      )}
      {result.status === 'drafted' && result.skillsUnavailable && (
        <p className="text-body text-text">{t('skills.failed')}</p>
      )}
      {props.skills.forReview > 0 && (
        <p className="text-body text-text">{t('skills.review', { count: props.skills.forReview })}</p>
      )}
      {drafted && (
        <h3 className="mt-3 text-body font-bold text-text">{t('suggestions', { count: suggested.length })}</h3>
      )}
      {drafted && suggested.length === 0 && <p className="text-body text-text-2">{t('noSuggestions')}</p>}
      {suggested.length > 0 && (
        <DataTable
          caption={t('suggestionsCaption')}
          columns={columns}
          stackBelow={stack}
          rows={toRows(suggested)}
          getRowId={(row) => row.id}
          emptyMessage={t('noRows')}
        />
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
                        <Chip icon={<TriangleAlert aria-hidden="true" className="size-3.5" />}>{t('deprecated')}</Chip>
                      )}
                    </span>
                  ) : (
                    t('noIndustry')
                  ),
                }))}
              />
            </div>
          </div>
          {industryLabel && fromPack.length === 0 && props.more.length === 0 && (
            <p className="text-body text-text-2">{t('packEmpty', { industry: industryLabel })}</p>
          )}
          {industryLabel && (fromPack.length > 0 || props.more.length > 0) && (
            <>
              <h3 className="mt-3 text-body font-bold text-text">
                {t('packSuggestions', {
                  key: industry,
                  industry: industryLabel,
                  count: fromPack.length,
                })}
              </h3>
              {fromPack.length > 0 && (
                <DataTable
                  caption={t('packCaption', { industry: industryLabel })}
                  columns={columns}
                  stackBelow={stack}
                  rows={toRows(fromPack)}
                  getRowId={(row) => row.id}
                  emptyMessage={t('noRows')}
                />
              )}
              {props.more.length > 0 && (
                <>
                  <h3 className="mt-3 text-body font-bold text-text">{t('more')}</h3>
                  <ul className="flex flex-col gap-2">
                    {props.more.map((c) => (
                      <li key={c.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-bold text-text">{c.name}</span>
                        <span className="text-meta text-text-2">
                          {t('evidenceExpected', { evidence: c.evidenceExpected })}
                        </span>
                        {rows.filter((row) => !row.removed).length < RUBRIC_MAX && (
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
        </>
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
      {result.status !== 'idle' && result.status !== 'invalid' && (
        <div className="flex flex-wrap gap-2">
          {rows.filter((row) => !row.removed).length < RUBRIC_MAX && <Button onClick={props.onAdd}>{t('add')}</Button>}
          {rows.every((row) => row.removed) && <Button onClick={props.onUseStarters}>{t('useStarters')}</Button>}
        </div>
      )}
      {props.emptyRubric && (
        <p role="alert" className="text-meta font-bold text-err-text">
          {t('emptyRubric')}
        </p>
      )}
      {rows.length > 0 && <p className="text-meta text-text-2">{t('notSaved')}</p>}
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
    </Card>
  );
}

function useFieldLabel(row: Row) {
  const t = useTranslations('jobDraft');
  return (label: string) => ({ 'aria-label': `${label}, ${row.name || t('newCompetency')}` });
}

/** A kept row's field to fix before saving (AIV-P1-010), shown in edit and view mode. */
function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="text-meta font-bold text-err-text">
      {children}
    </p>
  );
}

function CompetencyCell({ row }: { row: Row }) {
  const t = useTranslations('jobDraft');
  const label = useFieldLabel(row);
  const nameError = row.error?.name && <FieldError id={`${row.id}-name-error`}>{t('nameRequired')}</FieldError>;
  if (row.editing)
    return (
      // The target of its number's link in "Your description" while it is edited, too (AIV-P1-697).
      <div id={`competency-${row.id}`} tabIndex={-1} className="flex min-w-40 flex-col gap-2">
        <Input
          {...label(t('fields.name'))}
          ref={row.error?.weight && !row.error.name ? undefined : focusOnMount}
          value={row.name}
          maxLength={120}
          aria-invalid={row.error?.name}
          aria-describedby={row.error?.name ? `${row.id}-name-error` : undefined}
          onChange={(e) => row.on.onChange(row.id, { name: e.target.value })}
          onBlur={() => row.on.onTouch(row.id)}
        />
        {nameError}
        <Textarea
          {...label(t('fields.evidence'))}
          rows={2}
          value={row.evidenceExpected}
          maxLength={400}
          onChange={(e) => row.on.onChange(row.id, { evidenceExpected: e.target.value })}
        />
        {/* Level and type are chosen here, not in their narrow columns, so the edit row fits a 1366 px screen. */}
        <EditChoices row={row} />
      </div>
    );
  // An unticked suggestion is listed in full, to be added (AIV-P1-289); any other removed row is named as removed.
  if (row.removed && !isSuggestion(row))
    return <span className="text-text-2">{t('removed', { name: row.name || t('newCompetency') })}</span>;
  const excerpts = row.excerpts.map((excerpt) => (
    <p key={`${excerpt.start}-${excerpt.end}`} className="text-meta text-text-2">
      {t('citedFrom')}{' '}
      <EvidenceHighlight
        text={excerpt.text}
        citations={[{ start: excerpt.start, end: excerpt.end, sourceId: 'description' }]}
        markLabel={t('markLabel')}
        source={t('descriptionSource')}
      />
    </p>
  ));
  return (
    <div className="flex max-w-xl flex-col items-start gap-1">
      {row.origin === 'suggested_by_aivera' && <Chip>{t('suggestedBy')}</Chip>}
      {row.packLabel && <Chip>{t('fromPack', { industry: row.packLabel })}</Chip>}
      {row.deprecated && (
        <Chip icon={<TriangleAlert aria-hidden="true" className="size-3.5" />}>{t('deprecated')}</Chip>
      )}
      {/* The target of its number's link in "Your description" (AIV-P1-697). */}
      <span id={`competency-${row.id}`} tabIndex={-1} className="flex items-center gap-2 font-bold text-text">
        {row.number !== undefined && (
          <span
            aria-hidden="true"
            className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-action text-meta font-bold text-on-action"
          >
            {row.number}
          </span>
        )}
        {row.name || t('newCompetency')}
      </span>
      {nameError}
      {row.evidenceExpected && (
        <span className="text-meta text-text-2">
          {row.origin !== 'suggested_by_aivera' && row.origin !== 'domain_pack'
            ? row.evidenceExpected
            : t('evidenceExpected', { evidence: row.evidenceExpected })}
        </span>
      )}
      <SkillTags
        competency={row.name || t('newCompetency')}
        tags={row.tags}
        options={row.skillNames}
        onAdd={row.onAddSkill}
        onRemove={row.onRemoveSkill}
        onPick={row.onPickSkill}
      />
      {/* A suggestion's reasoning, and the lines it rests on, only behind "Why suggested?" (AIV-P1-165). */}
      {row.why === null ? (
        !row.mapped && excerpts
      ) : (
        <details className="text-meta text-text">
          <summary className="cursor-pointer font-bold underline underline-offset-2">{t('whySuggested')}</summary>
          <p className="mt-1">{row.why}</p>
          {excerpts}
        </details>
      )}
    </div>
  );
}

function WeightCell({ row }: { row: Row }) {
  const t = useTranslations('jobDraft');
  const label = useFieldLabel(row);
  if (row.removed) return null;
  const error = row.error?.weight && <FieldError id={`${row.id}-weight-error`}>{t('weightRange')}</FieldError>;
  if (!row.editing)
    return (
      <>
        {t('weight', { weight: row.weightPercent })}
        {error}
      </>
    );
  return (
    <>
      <Input
        {...label(t('fields.weight'))}
        // The field to fix gets focus when the row opens for it (AIV-P1-010); otherwise the name does.
        ref={row.error?.weight && !row.error.name ? focusOnMount : undefined}
        type="number"
        inputMode="numeric"
        min={1}
        max={100}
        className="w-20 min-w-20"
        value={row.weightPercent}
        aria-invalid={row.error?.weight}
        aria-describedby={row.error?.weight ? `${row.id}-weight-error` : undefined}
        onChange={(e) => row.on.onChange(row.id, { weightPercent: e.target.valueAsNumber || 0 })}
      />
      {error}
    </>
  );
}

function LevelCell({ row }: { row: Row }) {
  const tp = useTranslations('proficiency');
  if (row.removed) return null;
  return tp('level', { level: row.levelNeeded });
}

function TypeCell({ row }: { row: Row }) {
  const t = useTranslations('jobDraft');
  if (row.removed) return null;
  return t(`types.${row.type}`);
}

function EditChoices({ row }: { row: Row }) {
  const t = useTranslations('jobDraft');
  const tp = useTranslations('proficiency');
  const label = useFieldLabel(row);
  return (
    <div className="flex flex-wrap items-start gap-2">
      <div className="min-w-40 flex-1">
        <Select
          {...label(t('fields.level'))}
          value={row.levelNeeded}
          onChange={(e) => row.on.onChange(row.id, { levelNeeded: Number(e.target.value) })}
        >
          {LEVELS.map((level) => (
            <option key={level} value={level}>
              {tp('level', { level })}
            </option>
          ))}
        </Select>
      </div>
      <div className="min-w-32 flex-1">
        <Select
          {...label(t('fields.type'))}
          value={row.type}
          aria-describedby={row.refused ? `${row.id}-type-error` : undefined}
          onChange={(e) =>
            row.on.onChange(row.id, { type: e.target.value === 'desirable' ? 'desirable' : 'mandatory' })
          }
        >
          <option value="mandatory">{t('types.mandatory')}</option>
          <option value="desirable">{t('types.desirable')}</option>
        </Select>
        {/* An alert, so the refusal is read out where the recruiter is. */}
        {row.refused && (
          <p id={`${row.id}-type-error`} role="alert" className="text-meta font-bold text-err-text">
            {t('regionalDesirable')}
          </p>
        )}
      </div>
    </div>
  );
}

function ActionsCell({ row }: { row: Row }) {
  const t = useTranslations('jobDraft');
  const name = row.name || t('newCompetency');
  const toggle = !row.removed ? 'removeAction' : isSuggestion(row) ? 'addAction' : 'restoreAction';
  const Icon = !row.removed ? Trash2 : isSuggestion(row) ? Plus : Undo2;
  return (
    <RowActions
      actions={[
        // One button for Edit and Done, so focus stays on it when editing ends.
        ...(row.removed
          ? []
          : [
              {
                id: 'edit',
                label: row.editing ? t('done') : t('editAction'),
                ...(!row.editing && { name: t('edit', { name }) }),
                icon: row.editing ? (
                  <Check aria-hidden="true" className="size-4" />
                ) : (
                  <Pencil aria-hidden="true" className="size-4" />
                ),
                onClick: () => (row.editing ? row.on.onDone(row.id) : row.on.onEdit(row.id)),
              },
            ]),
        // One button for Remove and Restore (Add for a suggestion), in the same place, so focus stays on it.
        {
          id: 'remove',
          label: t(toggle),
          name: !row.removed
            ? t('remove', { name })
            : isSuggestion(row)
              ? t('addFromPack', { name })
              : t('restore', { name }),
          icon: <Icon aria-hidden="true" className="size-4" />,
          onClick: () => (row.removed ? row.on.onRestore(row.id) : row.on.onRemove(row.id)),
        },
      ]}
    />
  );
}
