import { levelConflicts, nameKey, type Competency, type SkillChange } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Field,
  FieldError,
  IconButton,
  Input,
  Label,
  Note,
  PreviewConfirmCard,
  Select,
  Textarea,
} from '@credalent/ui';
import { Trash2 } from 'lucide-react';
import { useId } from 'react';
import {
  skillWeightsTotal,
  type RubricEditorView,
  type RubricView,
  type SkillIssue,
  type SkillsView,
  type SkillUpgradeView,
} from '../domain/rubric.ts';

// AIV-P1-560. Deviations from the R-Rubric artboard, which draws no skills: skills are listed under the competency they sit
// under in its details, with the skill score line and the pin in the card's footer; their editor is a stack of
// sections under the competency table in edit mode (DESIGN.md Forms: label above, one column under 640 px).

const LEVELS = [1, 2, 3, 4, 5] as const;
const TYPES = ['mandatory', 'desirable'] as const;

/** The skills a competency has, in its details: the skill, the level word, mandatory or desirable and its weight. */
export function CompetencySkills({
  skills,
  competency,
}: {
  skills: SkillsView['rows'];
  competency: Pick<Competency, 'name' | 'levelNeeded' | 'type'>;
}) {
  const t = useTranslations('rubric.skills');
  const tr = useTranslations('rubric');
  const tp = useTranslations('proficiency');
  const mine = skills.filter((s) => s.competencies.some((c) => nameKey(c) === nameKey(competency.name)));
  if (mine.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-2">
      <h3 className="text-eyebrow text-text-3 uppercase">{t('forCompetency')}</h3>
      <ul className="flex flex-col gap-2">
        {mine.map((s) => (
          <li key={s.skillKey} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold">{s.name}</span>
            <span className="text-meta text-text-2">{tp('level', { level: s.levelNeeded })}</span>
            <Chip {...(s.type === 'mandatory' && { tone: 'info' as const })}>{tr(`type.${s.type}`)}</Chip>
            {s.weightPercent !== null && (
              <span className="text-meta text-text-2">{t('weight', { weight: s.weightPercent })}</span>
            )}
            {s.source === 'workspace' && <Chip>{t('private')}</Chip>}
          </li>
        ))}
      </ul>
      <LevelConflicts skills={mine} competency={competency} />
    </div>
  );
}

/** A competency and a skill that name one need but ask different things of it are pointed out (AIV-P1-781). */
export function LevelConflicts({
  skills,
  competency,
}: {
  skills: SkillsView['rows'];
  competency: Pick<Competency, 'name' | 'levelNeeded' | 'type'>;
}) {
  const t = useTranslations('rubric.skills');
  const tr = useTranslations('rubric');
  const tp = useTranslations('proficiency');
  const asks = (a: Pick<Competency, 'levelNeeded' | 'type'>) =>
    [tp('level', { level: a.levelNeeded }), tr(`type.${a.type}`)].join(tr('separator'));
  return levelConflicts(skills, competency).map((s) => (
    <Note key={s.skillKey} tone="warn" lead={t('conflict')}>
      {t('conflictBody', { competency: competency.name, asks: asks(competency), skill: s.name, skillAsks: asks(s) })}
    </Note>
  ));
}

type SummaryProps = {
  skills: SkillsView;
  upgrade: SkillUpgradeView | null;
};

const issueKey: Record<SkillIssue, 'weightsTotalError' | 'weightsMixed' | 'competencyMissing'> = {
  weights: 'weightsTotalError',
  mixed: 'weightsMixed',
  competency: 'competencyMissing',
};

/**
 * The skills' footer line on the rubric (AIV-P1-560): the skill score is never made up, so a rubric with no skills says
 * "Skill score: Not assessed, no skill requirements set" and one with skills says where their score is shown (AIV-P1-563,
 * AIV-P1-801). The pin it holds, and "Upgrade to version N" for an editor, a preview that changes nothing until confirmed.
 */
export function SkillsSummary({ skills, upgrade }: SummaryProps) {
  const t = useTranslations('rubric.skills');
  const none = skills.rows.length === 0;
  const total = skillWeightsTotal(skills.rows);
  return (
    <div className="flex flex-col gap-2 border-t border-border px-6 py-4">
      <p className="text-meta font-bold text-text">{none ? t('none') : t('scoredApart')}</p>
      {!none && (
        <p className="text-meta text-text-2">
          {t('count', { count: skills.rows.length })}
          {skills.rows.some((s) => s.weightPercent !== null) && ` · ${t('weightsTotal', { total })}`}
        </p>
      )}
      {!none && skills.catalogueVersion !== null && skills.rows[0]?.pinned && (
        <p className="text-meta text-text-2">
          {skills.libraryRevision === null
            ? t('pinned', { catalogue: skills.catalogueVersion })
            : t('pinnedLibrary', { catalogue: skills.catalogueVersion, revision: skills.libraryRevision })}
        </p>
      )}
      {upgrade && <SkillUpgrade upgrade={upgrade} />}
    </div>
  );
}

function SkillUpgrade({ upgrade }: { upgrade: SkillUpgradeView }) {
  const t = useTranslations('rubric.skills.upgrade');
  const reasonId = useId();
  const { preview } = upgrade;
  const describe = (c: SkillChange) =>
    c.kind === 'added'
      ? t('changeAdded', { name: c.name })
      : c.kind === 'renamed'
        ? t('changeRenamed', { from: c.from, to: c.to })
        : c.kind === 'deprecated'
          ? t('changeDeprecated', { name: c.name })
          : t('changeLevelText', { name: c.name, level: c.level });
  const message = { upgraded: t('upgraded'), open: t('openFirst'), stale: t('stale'), failed: t('failed') }[
    upgrade.status as 'upgraded' | 'open' | 'stale' | 'failed'
  ];
  return (
    <div className="flex flex-col items-start gap-2">
      <PreviewConfirmCard
        title={t('title', { to: preview.toVersion })}
        trigger={<Button>{t('action', { version: preview.toVersion })}</Button>}
        open={upgrade.open}
        onOpenChange={upgrade.onOpenChange}
        closeLabel={t('close')}
        consequence={t('consequence', { from: preview.fromVersion, to: preview.toVersion })}
        confirmLabel={t('confirm')}
        pendingLabel={t('pending')}
        cancelLabel={t('cancel')}
        errorMessage={
          upgrade.status === 'open' ? t('openFirst') : upgrade.status === 'stale' ? t('stale') : t('failed')
        }
        confirmDisabled={!upgrade.reason.trim()}
        onConfirm={upgrade.onConfirm}
        onCancel={() => {}}
      >
        <div className="flex flex-col gap-4">
          {preview.changes.length === 0 ? (
            <p>{t('noChanges')}</p>
          ) : (
            <ul className="list-disc ps-5">
              {preview.changes.map((c) => (
                <li key={`${c.kind}-${c.key}`}>{describe(c)}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor={reasonId}>{t('reason')}</Label>
            <Textarea
              id={reasonId}
              required
              rows={3}
              maxLength={500}
              value={upgrade.reason}
              onChange={(e) => upgrade.onReason(e.target.value)}
            />
          </div>
        </div>
      </PreviewConfirmCard>
      {message && (
        <p role={upgrade.status === 'upgraded' ? 'status' : 'alert'} className="text-meta text-text-2">
          {message}
        </p>
      )}
    </div>
  );
}

/** Edit mode's skill requirements (AIV-P1-560): one section per skill, then the picker over the library. */
export function SkillsEditor({ editor }: { editor: RubricEditorView }) {
  const t = useTranslations('rubric.skills');
  const tr = useTranslations('rubric');
  const tp = useTranslations('proficiency');
  const pickId = useId();
  const skills = editor.skills ?? [];
  const options = editor.skillOptions ?? [];
  const total = skillWeightsTotal(skills);
  const change = editor.onSkillChange;
  return (
    <section aria-labelledby={`${pickId}-h`} className="flex flex-col gap-4 border-t border-border px-6 py-5">
      <div className="flex flex-col gap-1">
        <h3 id={`${pickId}-h`} className="font-display text-section text-text">
          {t('heading')}
        </h3>
        <p className="text-meta text-text-2">{t('intro')}</p>
      </div>
      {skills.length === 0 && <p className="text-body text-text-2">{t('none')}</p>}
      {skills.map((s, index) => (
        <Card
          as="fieldset"
          tone="inset"
          key={s.skillKey}
          legend={
            <span className="inline-flex flex-wrap items-center gap-2">
              {s.name}
              {s.source === 'workspace' && <Chip>{t('private')}</Chip>}
            </span>
          }
          contentClassName="flex flex-col gap-4"
        >
          <div className="grid gap-4 md:grid-cols-3">
            <Field label={t('level')}>
              {(props) => (
                <Select
                  {...props}
                  value={s.levelNeeded}
                  onChange={(e) => change?.(index, { levelNeeded: Number(e.target.value) })}
                >
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {tp('level', { level })}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('type')}>
              {(props) => (
                <Select
                  {...props}
                  value={s.type}
                  onChange={(e) => change?.(index, { type: TYPES.find((type) => type === e.target.value) ?? s.type })}
                >
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {tr(`type.${type}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('weightLabel')}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  className="w-32 tabular-nums"
                  value={s.weightPercent ?? ''}
                  onChange={(e) =>
                    change?.(index, {
                      weightPercent: e.target.value === '' ? null : Math.trunc(Number(e.target.value)),
                    })
                  }
                />
              )}
            </Field>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-label font-bold">{t('under')}</span>
              <div className="flex flex-wrap gap-x-5">
                {editor.competencies.map((c) => {
                  const on = s.competencies.some((name) => nameKey(name) === nameKey(c.name));
                  return (
                    <Checkbox
                      key={c.name}
                      checked={on}
                      label={c.name || tr('edit.unnamed')}
                      onChange={() =>
                        change?.(index, {
                          competencies: on
                            ? s.competencies.filter((name) => nameKey(name) !== nameKey(c.name))
                            : [...s.competencies, c.name],
                        })
                      }
                    />
                  );
                })}
              </div>
            </div>
            <IconButton
              label={t('removeShort')}
              aria-label={t('remove', { name: s.name })}
              icon={<Trash2 aria-hidden="true" className="size-4" />}
              onClick={() => editor.onSkillRemove?.(index)}
            />
          </div>
        </Card>
      ))}
      {skills.some((s) => s.weightPercent !== null) && (
        <p className="text-meta font-bold text-text">{t('weightsTotal', { total })}</p>
      )}
      {editor.skillIssue && <FieldError id={`${pickId}-issue`}>{t(issueKey[editor.skillIssue])}</FieldError>}
      {options.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('pick')} className="min-w-64">
            {(props) => (
              <Select
                {...props}
                value=""
                onChange={(e) => {
                  const option = options.find((o) => `${o.source}:${o.key}` === e.target.value);
                  if (option) editor.onSkillAdd?.(option);
                }}
              >
                <option value="" disabled>
                  {t('pickPlaceholder')}
                </option>
                {options.map((o) => (
                  <option key={`${o.source}:${o.key}`} value={`${o.source}:${o.key}`}>
                    {o.source === 'workspace' ? t('optionPrivate', { name: o.name }) : o.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      )}
    </section>
  );
}

export type { RubricView };
