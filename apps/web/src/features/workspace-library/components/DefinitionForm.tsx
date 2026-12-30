'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PROFICIENCY_LEVELS, SKILL_CATEGORIES } from '@credalent/jobs';
import {
  Button,
  Card,
  Field,
  FieldError,
  FormFooter,
  Input,
  Label,
  RepeatingRows,
  Select,
  Textarea,
} from '@credalent/ui';
import type { FormEvent, ReactNode } from 'react';
import { LeaveDialog } from '@/features/forms';
import type { DefinitionFormView, DefinitionValues } from '../domain/definitionForm.ts';

// A workspace definition's page form (AIV-P1-559, DESIGN.md Forms): identity, content (the description and the five level
// descriptions) and, by kind, aliases or indicators. No artboard draws it yet (ArchIntelligence board 8 shows the
// library as a list), so nothing is ported from one. An override starts from the platform's text and saves only what
// was changed; an extension starts empty and adds to it; a private definition is all its own.

function Section({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <Card as="section" level={2} title={title} contentClassName="flex flex-col gap-5">
      <p className="-mt-2 text-body text-text-2">{lead}</p>
      {children}
    </Card>
  );
}

export function DefinitionForm({
  kind,
  mode,
  stored,
  form,
}: {
  kind: 'skill' | 'competency';
  mode: 'extends' | 'overrides' | 'new';
  /** The definition is saved already: its key and category are fixed. */
  stored: boolean;
  form: DefinitionFormView;
}) {
  const t = useTranslations('workspaceLibrary.form');
  const tp = useTranslations('proficiency');
  const tc = useTranslations('workspaceLibrary.categories');
  const tForm = useTranslations('forms');
  const { values, shown, onChange, onBlur, refusal, pending } = form;
  const own = mode === 'new';
  const optional = (label: string) => (own ? label : t('optional', { label }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void form.onSubmit();
  };
  const lists =
    kind === 'skill'
      ? ([['aliases', 'alias']] as const)
      : ([
          ['indicators', 'indicator'],
          ['negativeIndicators', 'negativeIndicator'],
        ] as const);
  return (
    <form ref={form.formRef} noValidate onSubmit={submit} className="flex max-w-200 flex-col gap-6">
      <Section title={t('identity.title')} lead={t(`identity.lead.${mode}`)}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label={t('fields.name')}
            help={own ? undefined : t('fields.nameFromPlatform')}
            error={shown.name ? t('problems.name') : undefined}
          >
            {(control) => (
              <Input
                {...control}
                maxLength={120}
                readOnly={!own}
                value={values.name}
                onChange={(event) => onChange({ name: event.target.value })}
                onBlur={() => onBlur('name')}
              />
            )}
          </Field>
          {own && (
            <Field
              label={t('fields.key')}
              help={stored ? t('fields.keyFixed') : t('fields.keyHelp')}
              error={shown.key ? t('problems.key') : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={48}
                  readOnly={stored}
                  value={values.key}
                  onChange={(event) => onChange({ key: event.target.value })}
                  onBlur={() => onBlur('key')}
                />
              )}
            </Field>
          )}
        </div>
        {own && kind === 'skill' && (
          <Field
            label={t('fields.category')}
            help={stored ? t('fields.categoryFixed') : undefined}
            error={shown.category ? t('problems.category') : undefined}
            className="sm:max-w-1/2"
          >
            {(control) => (
              <Select
                {...control}
                disabled={stored}
                value={values.category}
                onChange={(event) => onChange({ category: event.target.value as DefinitionValues['category'] })}
                onBlur={() => onBlur('category')}
              >
                <option value="" disabled>
                  {t('fields.categoryChoose')}
                </option>
                {SKILL_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {tc(category)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </Section>
      <Section title={t('content.title')} lead={t(`content.lead.${mode}`)}>
        <Field
          label={optional(t('fields.description'))}
          help={mode === 'extends' ? t('fields.addedAfter') : undefined}
          error={shown.description ? t('problems.description') : undefined}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={4}
              maxLength={1500}
              className="resize-y"
              value={values.description}
              onChange={(event) => onChange({ description: event.target.value })}
              onBlur={() => onBlur('description')}
            />
          )}
        </Field>
        {/* A fixed set, so a grid of rows (a label column and a textarea) with no add or remove. */}
        <fieldset
          className="flex flex-col gap-5"
          aria-describedby={shown.levels ? 'definition-levels-error' : undefined}
        >
          <legend className="mb-1 text-label text-text">{optional(t('fields.levels'))}</legend>
          {PROFICIENCY_LEVELS.map((level, i) => {
            const id = `definition-level-${level}`;
            const empty = shown.levels && !values.levels[i]?.trim();
            return (
              <div
                key={level}
                className="grid grid-cols-[110px_1fr] items-start gap-x-5 max-sm:grid-cols-1 max-sm:gap-y-2"
              >
                <Label htmlFor={id} className="pt-3 max-sm:pt-0">
                  {tp('level', { level })}
                </Label>
                <Textarea
                  id={id}
                  rows={3}
                  maxLength={600}
                  className="resize-y"
                  aria-invalid={empty ? true : undefined}
                  aria-describedby={empty ? 'definition-levels-error' : undefined}
                  value={values.levels[i] ?? ''}
                  onChange={(event) =>
                    onChange({ levels: values.levels.map((l, j) => (j === i ? event.target.value : l)) })
                  }
                  onBlur={() => onBlur('levels')}
                />
              </div>
            );
          })}
          {shown.levels && <FieldError id="definition-levels-error">{t('problems.levels')}</FieldError>}
        </fieldset>
      </Section>
      <Section title={t('lists.title')} lead={t(`lists.lead.${kind}`)}>
        {lists.map(([field, name]) => (
          <RepeatingRows
            key={field}
            legend={optional(t(`fields.${field}`))}
            hint={t(`fields.${field}Hint`)}
            values={values[field]}
            rowLabel={(n) => t(`fields.${name}Row`, { n })}
            removeLabel={(value) => t('remove', { value })}
            addLabel={t(`fields.add.${name}`)}
            maxLength={field === 'aliases' ? 120 : 300}
            error={() => undefined}
            onChange={(next) => onChange({ [field]: next })}
            onBlur={() => undefined}
          />
        ))}
      </Section>
      <FormFooter
        error={refusal ? t(`errors.${refusal}`) : undefined}
        unsaved={form.dirty ? t('unsaved') : undefined}
        cancel={
          <Button variant="ghost" onClick={form.onCancel}>
            {tForm('cancel')}
          </Button>
        }
        main={
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t('saving') : tForm('save')}
          </Button>
        }
      />
      <LeaveDialog open={form.guard.asking} onKeepEditing={form.guard.onKeepEditing} onDiscard={form.guard.onDiscard} />
    </form>
  );
}
