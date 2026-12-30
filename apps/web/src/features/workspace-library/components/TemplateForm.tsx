'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PROFICIENCY_LEVELS } from '@credalent/jobs';
import { Button, Card, Field, FormFooter, Input, RepeatingGroup, Select } from '@credalent/ui';
import type { FormEvent } from 'react';
import { LeaveDialog } from '@/features/forms';
import { seniorityValues, type Option, type TemplateFormView } from '../domain/templateForm.ts';

// A role template's page form (AIV-P1-559, DESIGN.md Forms): its name and seniority, then the competencies and skills a
// job starts from, as repeating rows. No artboard draws it yet (ArchIntelligence board 8), so nothing is ported from one.

function Fault({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="text-meta font-bold text-err-text">
      {children}
    </p>
  );
}

export function TemplateForm({
  form,
  competencies,
  skills,
}: {
  form: TemplateFormView;
  competencies: readonly Option[];
  skills: readonly Option[];
}) {
  const t = useTranslations('workspaceLibrary.template');
  const tf = useTranslations('workspaceLibrary.form');
  const tp = useTranslations('proficiency');
  const ts = useTranslations('workspaceLibrary.seniority');
  const tForm = useTranslations('forms');
  const { values, shown, refusal, pending } = form;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void form.onSubmit();
  };
  const levelOptions = PROFICIENCY_LEVELS.map((level) => (
    <option key={level} value={level}>
      {tp('level', { level })}
    </option>
  ));
  const entryOptions = (options: readonly Option[]) => (
    <>
      <option value="" disabled>
        {t('choose')}
      </option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </>
  );
  const rowProblem = (key: string) => shown.rows[key] === true;
  const anyRow = (prefix: string) => Object.keys(shown.rows).some((k) => k.startsWith(prefix));
  return (
    <form ref={form.formRef} noValidate onSubmit={submit} className="flex max-w-200 flex-col gap-6">
      <Card as="section" level={2} title={t('identity.title')} contentClassName="flex flex-col gap-5">
        <p className="-mt-2 text-body text-text-2">{t('identity.lead')}</p>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('fields.name')} error={shown.name ? t('problems.name') : undefined}>
            {(control) => (
              <Input
                {...control}
                maxLength={120}
                value={values.name}
                onChange={(event) => form.onName(event.target.value)}
                onBlur={form.onBlurName}
              />
            )}
          </Field>
          <Field label={tf('optional', { label: t('fields.seniority') })} help={t('fields.seniorityHint')}>
            {(control) => (
              <Select {...control} value={values.seniority} onChange={(event) => form.onSeniority(event.target.value)}>
                <option value="">{t('seniorityNone')}</option>
                {seniorityValues.map(({ track, level, value }) => (
                  <option key={value} value={value}>
                    {ts(`${track}.${level}` as 'individual.senior')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </Card>
      <Card as="section" level={2} title={t('lists.title')} contentClassName="flex flex-col gap-5">
        <p className="-mt-2 text-body text-text-2">{t('lists.lead')}</p>
        <RepeatingGroup
          legend={t('fields.competencies')}
          hint={t('fields.competenciesHint')}
          count={values.competencies.length}
          addLabel={t('fields.addCompetency')}
          removeLabel={(i) => t('fields.removeCompetency', { n: i + 1 })}
          onAdd={form.onAddCompetency}
          onRemove={form.onRemoveCompetency}
          columns="sm:grid-cols-2"
          errorId="template-competencies-error"
          error={
            shown.competencies || anyRow('competencies.') ? (
              <Fault id="template-competencies-error">{t('problems.competencies')}</Fault>
            ) : undefined
          }
        >
          {(i) => {
            const row = values.competencies[i];
            if (!row) return null;
            return (
              <>
                <Select
                  aria-label={t('fields.competencyRow', { n: i + 1 })}
                  aria-invalid={rowProblem(`competencies.${i}.key`) || undefined}
                  value={row.ref}
                  onChange={(event) => form.onCompetency(i, { ref: event.target.value })}
                  className="sm:col-span-2"
                >
                  {entryOptions(competencies)}
                </Select>
                <Select
                  aria-label={t('fields.levelRow', { n: i + 1 })}
                  value={row.levelNeeded}
                  onChange={(event) => form.onCompetency(i, { levelNeeded: Number(event.target.value) })}
                >
                  {levelOptions}
                </Select>
                <Select
                  aria-label={t('fields.typeRow', { n: i + 1 })}
                  value={row.type}
                  onChange={(event) =>
                    form.onCompetency(i, { type: event.target.value === 'desirable' ? 'desirable' : 'mandatory' })
                  }
                >
                  <option value="mandatory">{t('types.mandatory')}</option>
                  <option value="desirable">{t('types.desirable')}</option>
                </Select>
                <Input
                  aria-label={t('fields.weightRow', { n: i + 1 })}
                  aria-invalid={rowProblem(`competencies.${i}.weightPercent`) || undefined}
                  inputMode="numeric"
                  maxLength={3}
                  value={row.weightPercent}
                  onChange={(event) => form.onCompetency(i, { weightPercent: event.target.value })}
                />
              </>
            );
          }}
        </RepeatingGroup>
        <RepeatingGroup
          legend={tf('optional', { label: t('fields.skills') })}
          hint={t('fields.skillsHint')}
          count={values.skills.length}
          addLabel={t('fields.addSkill')}
          removeLabel={(i) => t('fields.removeSkill', { n: i + 1 })}
          onAdd={form.onAddSkill}
          onRemove={form.onRemoveSkill}
          columns="sm:grid-cols-[2fr_1fr]"
          errorId="template-skills-error"
          error={anyRow('skills.') ? <Fault id="template-skills-error">{t('problems.skills')}</Fault> : undefined}
        >
          {(i) => {
            const row = values.skills[i];
            if (!row) return null;
            return (
              <>
                <Select
                  aria-label={t('fields.skillRow', { n: i + 1 })}
                  aria-invalid={rowProblem(`skills.${i}.key`) || undefined}
                  value={row.ref}
                  onChange={(event) => form.onSkill(i, { ref: event.target.value })}
                >
                  {entryOptions(skills)}
                </Select>
                <Select
                  aria-label={t('fields.skillLevelRow', { n: i + 1 })}
                  value={row.levelNeeded}
                  onChange={(event) => form.onSkill(i, { levelNeeded: Number(event.target.value) })}
                >
                  {levelOptions}
                </Select>
              </>
            );
          }}
        </RepeatingGroup>
      </Card>
      <FormFooter
        error={refusal ? tf(`errors.${refusal}`) : undefined}
        unsaved={form.dirty ? tf('unsaved') : undefined}
        cancel={
          <Button variant="ghost" onClick={form.onCancel}>
            {tf('cancel')}
          </Button>
        }
        main={
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? tf('saving') : tForm('save')}
          </Button>
        }
      />
      <LeaveDialog open={form.guard.asking} onKeepEditing={form.guard.onKeepEditing} onDiscard={form.guard.onDiscard} />
    </form>
  );
}
