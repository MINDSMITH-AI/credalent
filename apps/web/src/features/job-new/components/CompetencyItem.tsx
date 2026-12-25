// One competency of artboard 3.2c's accordion list (AIV-P1-698): number, name, skill chips, weight stepper and Mandatory or
// Desirable; open, its level, "Evidence that counts", Edit and Remove. Deviations are listed in CompetencyDraft.tsx.
import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Button, Chip, EvidenceHighlight, Input, Label, Select, Stepper, Textarea } from '@credalent/ui';
import { Check, Minus, Pencil, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { SkillTags } from './SkillTags.tsx';
import type { DraftCompetency, DraftRow, RowErrors, SkillTag } from '../domain/draft.ts';

export type RowHandlers = {
  onEdit: (id: string) => void;
  /** Closes the edit only when the row passes (AIV-P1-482); otherwise it stays with its field errors. */
  onDone: (id: string) => void;
  onChange: (id: string, change: Partial<DraftCompetency>) => void;
  /** The name was left: its error may show from now. */
  onTouch: (id: string) => void;
  onRemove: (id: string) => void;
  onRestore: (id: string) => void;
  /** The weight stepper: the other weights share the rest at once (AIV-P1-698). */
  onStep: (id: string, weightPercent: number) => void;
  /** Opens one row, or none. */
  onOpen: (id: string | null) => void;
  /** Opens a row and moves the focus to its name. */
  onSelect: (id: string) => void;
};

type Props = {
  row: DraftRow;
  /** The "Missing skills" tab filters it out. */
  hidden: boolean;
  /** Its place in the list, and its number in "Your description". */
  number: number;
  open: boolean;
  editing: boolean;
  focus: boolean;
  /** Its line is marked in "Your description", so the row does not repeat the quote. */
  mapped: boolean;
  /** The most the stepper gives it: every other kept competency keeps at least 1%. */
  maxWeight: number;
  error: RowErrors[string] | undefined;
  refused: boolean;
  /** It was just removed: Restore takes the focus its Remove button had. */
  removed: boolean;
  /** The name of the pack the row came from; null for any other row. */
  packLabel: string | null;
  tags: SkillTag[];
  skillNames: readonly string[];
  skills: {
    onAdd: (rowId: string, name: string) => void;
    onRemove: (rowId: string, name: string) => void;
    onPick: (rowId: string, name: string) => void;
  };
  on: RowHandlers;
};

const LEVELS = [1, 2, 3, 4, 5] as const;
// Stable, so it runs once when the element mounts or is first asked to take the focus, not on every render.
export const focusOnMount = (element: HTMLElement | null) => element?.focus();

export function CompetencyExcerpts({ row }: { row: DraftRow }) {
  const t = useTranslations('jobDraft');
  return row.excerpts.map((excerpt) => (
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
}

export function CompetencyItem(props: Props) {
  const t = useTranslations('jobDraft');
  const tp = useTranslations('proficiency');
  const { row, on, editing, error } = props;
  const name = row.name || t('newCompetency');
  const field = (label: string) => ({ 'aria-label': `${label}, ${name}` });
  const nameId = `${row.id}-name-error`;
  const weightId = `${row.id}-weight-error`;
  const nameError = error?.name && (
    <p id={nameId} className="text-meta font-bold text-err-text">
      {t('nameRequired')}
    </p>
  );
  const weightError = error?.weight && (
    <p id={weightId} className="text-meta font-bold text-err-text">
      {t('weightRange')}
    </p>
  );
  const refused = props.refused && (
    // An alert, so the refusal is read out where the recruiter is.
    <p id={`${row.id}-type-error`} role="alert" className="text-meta font-bold text-err-text">
      {t('regionalDesirable')}
    </p>
  );

  // A removed competency of the description, or one the recruiter added: named, with Restore.
  if (row.removed)
    return (
      <li
        hidden={props.hidden}
        className={`flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-3 ${props.hidden ? '' : 'flex'}`}
      >
        <span className="text-label text-text-2">{t('removed', { name })}</span>
        <Button
          ref={props.removed ? focusOnMount : undefined}
          aria-label={t('restore', { name })}
          onClick={() => {
            on.onRestore(row.id);
            on.onSelect(row.id);
          }}
        >
          <Undo2 aria-hidden="true" className="size-4" />
          {t('restoreAction')}
        </Button>
      </li>
    );

  const other = row.type === 'mandatory' ? 'desirable' : 'mandatory';
  return (
    <li hidden={props.hidden}>
      <Accordion
        open={props.open}
        onOpenChange={(open) => {
          if (!open && editing) on.onDone(row.id);
          on.onOpen(open ? row.id : null);
        }}
        {...(props.open && { className: 'bg-brand-subtle' })}
        toggleLabel={t('showDetails', { name })}
        leading={
          <span
            aria-hidden="true"
            // In the warning colour with no skill yet; its words say so below the name.
            className={`grid size-6.5 shrink-0 place-items-center self-start rounded-full text-meta font-bold ${
              props.tags.some((tag) => !tag.suggested)
                ? 'bg-action text-on-action'
                : 'bg-warn-bg text-warn-text inset-ring-2 inset-ring-warn-border'
            }`}
          >
            {props.number}
          </span>
        }
        title={
          // The target of its number in "Your description" and of its block in the summary.
          <span
            id={`competency-${row.id}`}
            tabIndex={-1}
            ref={props.focus ? focusOnMount : undefined}
            onFocus={() => on.onOpen(row.id)}
            className="wrap-anywhere"
          >
            {name}
          </span>
        }
        meta={
          <div className="mt-1 flex flex-col items-start gap-1.5">
            {row.origin === 'suggested_by_aivera' && <Chip>{t('suggestedBy')}</Chip>}
            {props.packLabel && <Chip>{t('fromPack', { industry: props.packLabel })}</Chip>}
            {row.deprecated && (
              <Chip icon={<TriangleAlert aria-hidden="true" className="size-3.5" />}>{t('deprecated')}</Chip>
            )}
            {!editing && nameError}
            {!editing && weightError}
            {!editing && refused}
            <SkillTags
              competency={name}
              tags={props.tags}
              options={props.skillNames}
              onAdd={(skill) => props.skills.onAdd(row.id, skill)}
              onRemove={(skill) => props.skills.onRemove(row.id, skill)}
              onPick={(skill) => props.skills.onPick(row.id, skill)}
            />
          </div>
        }
        action={
          editing ? undefined : (
            // Stacked, so the name and its skill chips keep the row's width; in a line on a phone, where it has its own.
            <div data-dense className="flex flex-col items-end gap-2 self-start max-sm:flex-row max-sm:items-center">
              <Stepper
                value={row.weightPercent}
                min={1}
                max={props.maxWeight}
                step={5}
                valueText={t('weight', { weight: row.weightPercent })}
                label={t('weightOf', { name })}
                decreaseLabel={t('lower', { name })}
                increaseLabel={t('raise', { name })}
                onValueChange={(weight) => on.onStep(row.id, weight)}
              />
              <Button
                size="compact"
                aria-label={t('switchType', { type: t(`types.${row.type}`), name, other: t(`types.${other}`) })}
                onClick={() => on.onChange(row.id, { type: other })}
              >
                {row.type === 'mandatory' ? (
                  <Check aria-hidden="true" className="size-3.5" />
                ) : (
                  <Minus aria-hidden="true" className="size-3.5" />
                )}
                {t(`types.${row.type}`)}
              </Button>
            </div>
          )
        }
      >
        {editing ? (
          <div className="flex max-w-xl flex-col gap-2">
            <Input
              {...field(t('fields.name'))}
              ref={error?.weight && !error.name ? undefined : focusOnMount}
              value={row.name}
              maxLength={120}
              aria-invalid={error?.name}
              aria-describedby={error?.name ? nameId : undefined}
              onChange={(e) => on.onChange(row.id, { name: e.target.value })}
              onBlur={() => on.onTouch(row.id)}
            />
            {nameError}
            <Textarea
              {...field(t('fields.evidence'))}
              rows={2}
              value={row.evidenceExpected}
              maxLength={400}
              onChange={(e) => on.onChange(row.id, { evidenceExpected: e.target.value })}
            />
            <div className="flex flex-wrap items-start gap-2">
              <div className="flex items-center gap-2">
                <Label htmlFor={`${row.id}-weight`}>{t('fields.weight')}</Label>
                <Input
                  id={`${row.id}-weight`}
                  {...field(t('fields.weight'))}
                  // The field to fix takes the focus when the row opens for it (AIV-P1-010).
                  ref={error?.weight && !error.name ? focusOnMount : undefined}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  className="w-20 min-w-20"
                  value={row.weightPercent}
                  aria-invalid={error?.weight}
                  aria-describedby={error?.weight ? weightId : undefined}
                  onChange={(e) => on.onChange(row.id, { weightPercent: e.target.valueAsNumber || 0 })}
                />
              </div>
              <div className="min-w-40 flex-1">
                <Select
                  {...field(t('fields.level'))}
                  value={row.levelNeeded}
                  onChange={(e) => on.onChange(row.id, { levelNeeded: Number(e.target.value) })}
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
                  {...field(t('fields.type'))}
                  value={row.type}
                  aria-describedby={props.refused ? `${row.id}-type-error` : undefined}
                  onChange={(e) =>
                    on.onChange(row.id, { type: e.target.value === 'desirable' ? 'desirable' : 'mandatory' })
                  }
                >
                  <option value="mandatory">{t('types.mandatory')}</option>
                  <option value="desirable">{t('types.desirable')}</option>
                </Select>
              </div>
            </div>
            {weightError}
            {refused}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-meta font-bold text-text-2 uppercase">{t('levelHeading')}</span>
              <fieldset aria-label={t('levelOf', { name })} className="flex items-center">
                {LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-label={tp('level', { level })}
                    aria-pressed={level === row.levelNeeded}
                    onClick={() => on.onChange(row.id, { levelNeeded: level })}
                    className="grid h-11 w-7 cursor-pointer place-items-center rounded-control"
                  >
                    <span
                      className={`h-2.5 w-5.5 rounded-full ${
                        level <= row.levelNeeded ? 'bg-action' : 'bg-score-track inset-ring-1 inset-ring-border-strong'
                      }`}
                    />
                  </button>
                ))}
              </fieldset>
              <span className="text-meta text-text-2">{tp('level', { level: row.levelNeeded })}</span>
            </div>
            {row.evidenceExpected && (
              <div className="flex flex-col gap-1">
                <span className="text-meta font-bold text-text-2 uppercase">{t('evidenceHeading')}</span>
                <p className="text-label text-text">{row.evidenceExpected}</p>
              </div>
            )}
            {props.tags.map(
              (tag) =>
                tag.quote &&
                !tag.suggested && (
                  <p key={tag.name} className="text-meta text-text-2">
                    {t('skills.quoted', { name: tag.name, quote: tag.quote })}
                  </p>
                ),
            )}
            {row.why === null ? (
              !props.mapped && <CompetencyExcerpts row={row} />
            ) : (
              <details className="text-meta text-text">
                <summary className="cursor-pointer font-bold underline underline-offset-2">{t('whySuggested')}</summary>
                <p className="mt-1">{row.why}</p>
                <CompetencyExcerpts row={row} />
              </details>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {/* One button for Edit and Done, so focus stays on it when editing ends. */}
          <Button
            aria-label={editing ? undefined : t('edit', { name })}
            onClick={() => (editing ? on.onDone(row.id) : on.onEdit(row.id))}
          >
            {editing ? (
              <Check aria-hidden="true" className="size-4" />
            ) : (
              <Pencil aria-hidden="true" className="size-4" />
            )}
            {editing ? t('done') : t('editAction')}
          </Button>
          <Button aria-label={t('remove', { name })} onClick={() => on.onRemove(row.id)}>
            <Trash2 aria-hidden="true" className="size-4" />
            {t('removeAction')}
          </Button>
        </div>
      </Accordion>
    </li>
  );
}
