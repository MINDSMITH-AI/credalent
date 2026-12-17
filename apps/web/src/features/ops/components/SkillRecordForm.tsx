'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Field, FieldError, Input, Label, RepeatingGroup, Select, Textarea } from '@credalent/ui';
import { LEVELS } from '../domain/catalogueForm.ts';
import type { SkillRow } from '../domain/catalogueEditor.ts';
import type { RecordFormProps } from '../domain/catalogueForm.ts';
import { masterDataHref } from '../domain/masterData.ts';
import {
  competencyOptions,
  IMPORTANCE_LEVELS,
  LINK_ROLES,
  SKILL_CATEGORIES,
  type SkillProposalSeed,
  type SkillValues,
} from '../domain/skillForm.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import { DuplicateNotice, FormSection, ReasonSection, RecordForm, useFieldError } from './CatalogueFormParts.tsx';

// A skill's page form (AIV-P1-558, DESIGN.md Forms): identity, content (category, description and the five level
// descriptions), relations (aliases and links to competencies as repeating rows) and the publish reason. No artboard
// draws it yet (ArchIntelligence board 8 names the Skills library only), so nothing is ported from one.

/** Add a skill, or edit one; its key is fixed once saved. `seed` is the review-queue proposal the save approves. */
export function SkillRecordForm({
  draft,
  form,
  archive,
  entry,
  row,
  seed,
}: RecordFormProps<SkillValues> & { row?: SkillRow | undefined; seed?: SkillProposalSeed | undefined }) {
  const t = useTranslations('ops.catalogue.editor');
  const ts = useTranslations('ops.catalogue.skills.form');
  const tp = useTranslations('proficiency');
  const adding = row === undefined;
  const error = useFieldError(form);
  const { values, onChange, onBlur } = form;
  const options = competencyOptions(draft);
  const aliasesError = error('aliases');
  const linksError = error('links');
  const setAlias = (i: number, patch: Partial<SkillValues['aliases'][number]>) =>
    onChange({ aliases: values.aliases.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const setLink = (i: number, patch: Partial<SkillValues['links'][number]>) =>
    onChange({ links: values.links.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  return (
    <>
      <RecordForm
        form={form}
        entry={entry}
        publishOnly={seed !== undefined}
        onArchive={
          row && (() => archive.onChangeState({ entry: 'skill', skill: row.key }, row.name, row.status, 'archived'))
        }
      >
        {seed && (
          <aside className="flex flex-col gap-1 rounded-md border border-border p-4">
            <h2 className="text-body font-bold text-text">{ts('proposal.title')}</h2>
            <p className="text-meta text-text-2">{ts('proposal.lead')}</p>
            {seed.excerpt && <blockquote className="text-body text-text">{seed.excerpt}</blockquote>}
          </aside>
        )}
        <FormSection title={ts('sections.skill.title')} lead={ts('sections.skill.lead')}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={t('fields.name')} error={error('name')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={120}
                  value={values.name}
                  onChange={(event) => onChange({ name: event.target.value })}
                  onBlur={() => onBlur('name')}
                />
              )}
            </Field>
            <Field
              label={t('fields.key')}
              help={adding ? t('fields.keyHint') : t('fields.keyFixed')}
              error={error('key')}
            >
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  spellCheck={false}
                  readOnly={!adding}
                  value={values.key}
                  onChange={(event) => onChange({ key: event.target.value })}
                  onBlur={() => onBlur('key')}
                />
              )}
            </Field>
          </div>
          <DuplicateNotice form={form} href={masterDataHref('skills')} />
        </FormSection>
        <FormSection title={ts('sections.content.title')} lead={ts('sections.content.lead')}>
          <Field label={ts('fields.category')} error={error('category')}>
            {(control) => (
              <Select
                {...control}
                className="max-w-64"
                value={values.category}
                onChange={(event) => onChange({ category: (event.target.value || '') as SkillValues['category'] })}
                onBlur={() => onBlur('category')}
              >
                <option value="" disabled>
                  {ts('fields.chooseCategory')}
                </option>
                {SKILL_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {ts(`categories.${category}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={ts('fields.description')} error={error('description')}>
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={1000}
                className="resize-y"
                value={values.description}
                onChange={(event) => onChange({ description: event.target.value })}
                onBlur={() => onBlur('description')}
              />
            )}
          </Field>
          {/* A fixed set, so a grid of rows (a label column and a textarea) with no add or remove; an error sits under its row. */}
          <fieldset className="flex flex-col gap-5">
            <legend className="mb-1 text-label text-text">{t('fields.levels')}</legend>
            {LEVELS.map((level) => {
              const message = error(`levels.${level}`);
              const id = `skill-level-${level}`;
              return (
                <div
                  key={level}
                  className="grid grid-cols-[110px_1fr] items-start gap-x-5 max-sm:grid-cols-1 max-sm:gap-y-1.5"
                >
                  <Label htmlFor={id} className="pt-2.5 max-sm:pt-0">
                    {tp('level', { level })}
                  </Label>
                  <div className="flex flex-col gap-1.5">
                    <Textarea
                      id={id}
                      rows={3}
                      maxLength={500}
                      className="resize-y"
                      aria-invalid={message ? true : undefined}
                      aria-describedby={message ? `${id}-error` : undefined}
                      value={values.levels[level]}
                      onChange={(event) => onChange({ levels: { ...values.levels, [level]: event.target.value } })}
                      onBlur={() => onBlur(`levels.${level}`)}
                    />
                    {message && <FieldError id={`${id}-error`}>{message}</FieldError>}
                  </div>
                </div>
              );
            })}
          </fieldset>
        </FormSection>
        <FormSection title={ts('sections.relations.title')} lead={ts('sections.relations.lead')}>
          <RepeatingGroup
            legend={ts('fields.aliases')}
            hint={ts('fields.aliasesHint')}
            count={values.aliases.length}
            addLabel={ts('fields.addAlias')}
            removeLabel={(i) =>
              t('fields.remove', { value: values.aliases[i]?.alias.trim() || ts('fields.aliasRow', { n: i + 1 }) })
            }
            onAdd={() => onChange({ aliases: [...values.aliases, { alias: '', context: '' }] })}
            onRemove={(i) => onChange({ aliases: values.aliases.filter((_, j) => j !== i) })}
            error={aliasesError && <FieldError id="skill-aliases-error">{aliasesError}</FieldError>}
            errorId="skill-aliases-error"
            columns="sm:grid-cols-[2fr_1fr]"
          >
            {(i) => {
              const message = error(`aliases.${i}`);
              return (
                <>
                  <Input
                    aria-label={ts('fields.aliasRow', { n: i + 1 })}
                    aria-invalid={message ? true : undefined}
                    maxLength={120}
                    value={values.aliases[i]?.alias ?? ''}
                    onChange={(event) => setAlias(i, { alias: event.target.value })}
                    onBlur={() => onBlur(`aliases.${i}`)}
                  />
                  <Select
                    aria-label={ts('fields.contextRow', { n: i + 1 })}
                    value={values.aliases[i]?.context ?? ''}
                    onChange={(event) => setAlias(i, { context: event.target.value })}
                  >
                    <option value="">{ts('fields.noContext')}</option>
                    {draft.familyOptions.map((family) => (
                      <option key={family.key} value={family.key}>
                        {family.label}
                      </option>
                    ))}
                  </Select>
                </>
              );
            }}
          </RepeatingGroup>
          <RepeatingGroup
            legend={ts('fields.links')}
            columns="sm:grid-cols-[2fr_1fr_1fr]"
            hint={ts('fields.linksHint')}
            count={values.links.length}
            addLabel={ts('fields.addLink')}
            removeLabel={(i) => ts('fields.removeLink', { n: i + 1 })}
            onAdd={() =>
              onChange({
                links: [...values.links, { target: '', importance: IMPORTANCE_LEVELS[2], role: 'supporting' }],
              })
            }
            onRemove={(i) => onChange({ links: values.links.filter((_, j) => j !== i) })}
            error={linksError && <FieldError id="skill-links-error">{linksError}</FieldError>}
            errorId="skill-links-error"
          >
            {(i) => {
              const message = error(`links.${i}`);
              return (
                <>
                  <Select
                    aria-label={ts('fields.linkRow', { n: i + 1 })}
                    aria-invalid={message ? true : undefined}
                    value={values.links[i]?.target ?? ''}
                    onChange={(event) => setLink(i, { target: event.target.value })}
                    onBlur={() => onBlur(`links.${i}`)}
                  >
                    <option value="" disabled>
                      {ts('fields.chooseCompetency')}
                    </option>
                    {options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                    {/* A link to a competency since renamed or archived stays listed, so saving does not drop it unseen. */}
                    {values.links[i]?.target && !options.some((option) => option.value === values.links[i]?.target) && (
                      <option value={values.links[i]?.target}>{ts('fields.gone')}</option>
                    )}
                  </Select>
                  <Select
                    aria-label={ts('fields.importanceRow', { n: i + 1 })}
                    value={String(values.links[i]?.importance ?? '')}
                    onChange={(event) => setLink(i, { importance: Number(event.target.value) })}
                  >
                    {IMPORTANCE_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {ts('fields.importance', { level })}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label={ts('fields.roleRow', { n: i + 1 })}
                    value={values.links[i]?.role ?? 'supporting'}
                    onChange={(event) =>
                      setLink(i, { role: event.target.value === 'fundamental' ? 'fundamental' : 'supporting' })
                    }
                  >
                    {LINK_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {ts(`roles.${role}`)}
                      </option>
                    ))}
                  </Select>
                </>
              );
            }}
          </RepeatingGroup>
        </FormSection>
        <ReasonSection form={form} />
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
