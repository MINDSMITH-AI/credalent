'use client';

// The interview rounds of a job, or the workspace default (AIV-P2-096). Deviation: no artboard draws this editor; it is
// built from the Case file tokens and the shared form controls, as the settings form is. Save is the primary
// button on the workspace default's page (AIV-P1-381) and a secondary on a job's Interviews tab, which already has its
// one primary action ("Go to ranking") when it is empty. Each round's
// Move up, Move down and Remove are icon buttons, their words in a tooltip and the name (AIV-P1-319).
import { useTranslations } from '@credalent/i18n/react';
import { ROUND_FORMATS, ROUND_NAME_MAX, type RoundFormat } from '@credalent/interviews';
import { Button, Card, Checkbox, FormFooter, IconButton, Input, Label, RadioGroup, Select } from '@credalent/ui';
import { LeaveDialog } from '@/features/forms';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { fixed, roundControlId, testsOf, type RoundPlanView, type Tests } from '../domain/roundPlan.ts';

export function RoundPlanEditor({ view }: { view: RoundPlanView }) {
  const t = useTranslations('roundPlan');
  const tForm = useTranslations('forms');
  const ta = useTranslations('access');
  const { outcome } = view;
  const said =
    outcome === null
      ? ''
      : outcome === 'saveFailed' || outcome === 'saveForbidden'
        ? ta(outcome)
        : t(`outcomes.${outcome}`);
  // On the workspace default's page a save that did not happen is said in the bar (AIV-P1-765).
  const barError = view.jobId === null && !view.saving && outcome !== 'saved' ? said : '';
  const choosable = view.competencies !== null && view.competencies.length > 0;
  // The default's page title is the H1, so its rounds sit one level down; a job's plan has its own H2 above them.
  const RoundHeading = view.jobId === null ? 'h2' : 'h3';
  const tests: Tests[] = view.jobId === null || !choosable ? ['gaps', 'none'] : ['gaps', 'chosen', 'none'];
  return (
    <Card>
      <section
        {...(view.jobId === null ? { 'aria-label': t('title') } : { 'aria-labelledby': 'round-plan-title' })}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          {/* The workspace default's page header already says it (AIV-P1-338); a job's plan names itself here. */}
          {view.jobId !== null && (
            // Focusable from script only: "Edit rounds" moves the focus here (AIV-P1-292).
            <h2 id="round-plan-title" tabIndex={-1} className="font-display text-section text-text">
              {t('title')}
            </h2>
          )}
        </div>
        <ol className="flex flex-col gap-3">
          {view.rounds.map((round, i) => {
            const label = t('roundNumber', { n: i + 1 });
            const shown = testsOf(round, choosable);
            const key = view.keys[i] ?? String(i);
            const inUse = fixed(i, view.roundsInUse);
            return (
              <Card as="li" tone="inset" key={key} contentClassName="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-col">
                    <RoundHeading className="font-bold text-text">{label}</RoundHeading>
                    {/* Held interviews are numbered by their round's place, so it stays where it is. */}
                    {inUse && <span className="text-meta text-text-2">{t('inUse')}</span>}
                  </span>
                  {view.canEdit && (
                    <span className="flex flex-wrap gap-2">
                      <IconButton
                        id={roundControlId(key, 'up')}
                        label={t('up')}
                        icon={<ArrowUp aria-hidden="true" className="size-4" />}
                        disabled={i === 0 || i <= view.roundsInUse}
                        onClick={() => view.onMove(i, i - 1)}
                        aria-label={t('moveUp', { round: label })}
                      />
                      <IconButton
                        id={roundControlId(key, 'down')}
                        label={t('down')}
                        icon={<ArrowDown aria-hidden="true" className="size-4" />}
                        disabled={i === view.rounds.length - 1 || inUse}
                        onClick={() => view.onMove(i, i + 1)}
                        aria-label={t('moveDown', { round: label })}
                      />
                      <IconButton
                        label={t('remove')}
                        icon={<Trash2 aria-hidden="true" className="size-4" />}
                        disabled={view.rounds.length === 1 || inUse}
                        onClick={() => view.onRemove(i)}
                        aria-label={t('removeRound', { round: label })}
                      />
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-4">
                  <div className="flex min-w-0 flex-[2_1_240px] flex-col gap-2">
                    <Label htmlFor={`round-${key}-name`}>{t('name')}</Label>
                    <Input
                      id={`round-${key}-name`}
                      value={round.name ?? ''}
                      maxLength={ROUND_NAME_MAX}
                      disabled={!view.canEdit}
                      aria-describedby={`round-${key}-name-hint`}
                      onChange={(e) => view.onName(i, e.target.value)}
                    />
                    <p id={`round-${key}-name-hint`} className="text-meta text-text-2">
                      {t('nameHint', { round: label })}
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-[1_1_180px] flex-col gap-2">
                    <Label htmlFor={`round-${key}-format`}>{t('format')}</Label>
                    <Select
                      id={`round-${key}-format`}
                      value={round.format}
                      disabled={!view.canEdit}
                      onChange={(e) => view.onFormat(i, e.target.value as RoundFormat)}
                    >
                      {ROUND_FORMATS.map((format) => (
                        <option key={format} value={format}>
                          {t(`formats.${format}`)}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
                <RadioGroup
                  legend={t('tests', { round: label })}
                  name={`round-${key}-tests`}
                  options={tests.map((value) => ({ value, label: t(`testsOptions.${value}`) }))}
                  value={shown}
                  disabled={!view.canEdit}
                  onValueChange={(value) => view.onTests(i, value as Tests)}
                />
                {shown === 'chosen' && (
                  <fieldset className="flex flex-col gap-2 ps-6">
                    <legend className="sr-only">{t('competencies', { round: label })}</legend>
                    {view.competencies?.map((c) => (
                      <Checkbox
                        key={c.id}
                        label={c.name}
                        checked={round.competencyIds?.includes(c.id) ?? false}
                        disabled={!view.canEdit}
                        onChange={(e) => view.onToggle(i, c.id, e.target.checked)}
                      />
                    ))}
                  </fieldset>
                )}
              </Card>
            );
          })}
        </ol>
        {view.canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <Button id={roundControlId('add')} disabled={!view.canAdd} onClick={view.onAdd}>
              {t('add')}
            </Button>
            {/* The workspace's rounds are their page's one form: Save is in the page's bottom bar (AIV-P1-761). A
                job's rounds are one section of its Interviews tab, so their Save stays with them. */}
            {view.jobId === null ? (
              <FormFooter
                error={barError || undefined}
                unsaved={view.dirty ? tForm('unsaved') : undefined}
                main={
                  <Button variant="primary" disabled={view.saving} onClick={view.onSave}>
                    {tForm('save')}
                  </Button>
                }
              />
            ) : (
              <Button disabled={view.saving} onClick={view.onSave}>
                {tForm('save')}
              </Button>
            )}
            {/* Stays mounted so the change of its text is announced. */}
            <output className="text-meta text-text-2">
              {/* "Rounds saved." goes if something was typed while saving: the bar says "Unsaved changes". */}
              {view.saving
                ? t('saving')
                : barError || (outcome === 'saved' && view.jobId === null && view.dirty)
                  ? ''
                  : said}
            </output>
          </div>
        )}
      </section>
      <LeaveDialog open={view.guard.asking} onKeepEditing={view.guard.onKeepEditing} onDiscard={view.guard.onDiscard} />
    </Card>
  );
}
