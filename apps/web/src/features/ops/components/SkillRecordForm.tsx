'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, FieldError, Input, Select, Textarea } from '@credalent/ui';
import { ExternalLink, Layers, Plus, X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { SkillRow } from '../domain/catalogueEditor.ts';
import type { RecordFormProps } from '../domain/catalogueForm.ts';
import { masterDataHref } from '../domain/masterData.ts';
import { keyFromName, SKILL_CATEGORIES, type SkillProposalSeed, type SkillValues } from '../domain/skillForm.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import {
  DuplicateNotice,
  EditorColumns,
  FormSection,
  KeyField,
  LevelsTable,
  RecordForm,
  useFieldError,
} from './CatalogueFormParts.tsx';

/*
 * The skill editor, from the owner's mockup docs/01-design/artboards/master-data/edit-skill.png (AIV-P1-683, AIV-P1-558).
 * Deviations:
 * - The level label is a brand tag (the mockup's blue pill), drawn from tokens.
 * - An alias's job family (which tells two skills' same alias apart) is kept as it is and not shown; a new alias has none.
 * - Linked competencies are read-only here: links are managed on the competency's page, and a save sends them back as
 *   they are. A link to a kit competency shows its name like the others.
 * - The reason is required to publish a skill, as before (the mockup marks it required too); a draft takes one if given.
 * - A proposal from the review queue shows what the assistant saw above the cards (not in the mockup).
 */

/** Add a skill, or edit one; its key is fixed once saved. `seed` is the review-queue proposal the save approves. */
export function SkillRecordForm({
  form,
  archive,
  entry,
  row,
  seed,
}: RecordFormProps<SkillValues> & { row?: SkillRow | undefined; seed?: SkillProposalSeed | undefined }) {
  const t = useTranslations('ops.catalogue.editor');
  const ts = useTranslations('ops.catalogue.skills.form');
  const adding = row === undefined;
  const error = useFieldError(form);
  const { values, onChange, onBlur } = form;
  const addAliasRef = useRef<HTMLButtonElement>(null);
  const [alias, setAlias] = useState<string | null>(null);
  const aliasesError = error('aliases');
  // Enter adds the alias and keeps the box open for the next one; leaving the box adds what it holds and closes it.
  const addAlias = (next: string | null) => {
    const text = alias?.trim();
    if (text) onChange({ aliases: [...values.aliases, { alias: text, context: null }] });
    setAlias(next);
  };

  return (
    <>
      <RecordForm
        form={form}
        entry={entry}
        publishOnly={seed !== undefined}
        reasonRequired
        onArchive={
          row && (() => archive.onChangeState({ entry: 'skill', skill: row.key }, row.name, row.status, 'archived'))
        }
      >
        {seed && (
          <Card as="aside" contentClassName="flex flex-col gap-1">
            <h2 className="text-body font-bold text-text">{ts('proposal.title')}</h2>
            <p className="text-meta text-text-2">{ts('proposal.lead')}</p>
            {seed.excerpt && <blockquote className="text-body text-text">{seed.excerpt}</blockquote>}
          </Card>
        )}
        <EditorColumns columns="lg:grid-cols-2">
          <FormSection title={t('cards.skillDetails.title')} lead={t('cards.skillDetails.lead')}>
            <Field label={t('fields.name')} error={error('name')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={120}
                  value={values.name}
                  onChange={(event) =>
                    onChange({
                      name: event.target.value,
                      // A new key follows the name until it is edited on its own.
                      ...(adding &&
                        values.key === keyFromName(values.name) && { key: keyFromName(event.target.value) }),
                    })
                  }
                  onBlur={() => onBlur('name')}
                />
              )}
            </Field>
            <DuplicateNotice form={form} href={masterDataHref('skills')} />
            <KeyField
              adding={adding}
              value={values.key}
              error={error('key')}
              onChange={(key) => onChange({ key })}
              onBlur={() => onBlur('key')}
            />
            <Field label={ts('fields.category')} error={error('category')}>
              {(control) => (
                <Select
                  {...control}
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
            <Field label={t('fields.description')} error={error('description')}>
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
            <fieldset
              className="flex flex-col gap-2"
              aria-describedby={aliasesError ? 'aliases-error' : 'aliases-help'}
            >
              <legend className="text-label text-text">{ts('fields.aliases')}</legend>
              <p id="aliases-help" className="text-meta text-text-3">
                {ts('fields.aliasesHint')}
              </p>
              <ul className="flex flex-wrap items-center gap-2">
                {values.aliases.map((a, i) => (
                  // An alias may repeat until the save refuses it, so its place is its identity.
                  // oxlint-disable-next-line react/no-array-index-key -- see the line above
                  <li key={i}>
                    <span className="inline-flex min-h-11 items-center gap-1 rounded-control border border-border bg-surface-subtle ps-3 text-body text-text">
                      {a.alias}
                      <button
                        type="button"
                        aria-label={t('fields.remove', { value: a.alias })}
                        className="grid size-11 place-items-center rounded-control text-text-2 hover:text-text"
                        onClick={() => {
                          onChange({ aliases: values.aliases.filter((_, j) => j !== i) });
                          addAliasRef.current?.focus();
                        }}
                      >
                        <X aria-hidden="true" className="size-4" />
                      </button>
                    </span>
                  </li>
                ))}
                <li>
                  {alias === null ? (
                    <Button ref={addAliasRef} onClick={() => setAlias('')}>
                      <Plus aria-hidden="true" className="size-4" />
                      {ts('fields.addAlias')}
                    </Button>
                  ) : (
                    <Input
                      // Focused as it opens, in place of the "Add alias" button that opened it.
                      ref={(input) => input?.focus()}
                      aria-label={ts('fields.newAlias')}
                      maxLength={120}
                      className="w-56"
                      value={alias}
                      onChange={(event) => setAlias(event.target.value)}
                      onBlur={() => addAlias(null)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          addAlias('');
                        }
                        if (event.key === 'Escape') setAlias(null);
                      }}
                    />
                  )}
                </li>
              </ul>
              {aliasesError && <FieldError id="aliases-error">{aliasesError}</FieldError>}
            </fieldset>
          </FormSection>

          <div className="flex flex-col gap-6">
            <FormSection title={t('cards.proficiency.title')} lead={t('cards.proficiency.lead')}>
              <LevelsTable
                caption={t('cards.proficiency.title')}
                textHeader={t('table.ability')}
                levels={values.levels}
                error={error}
                pill
                onChange={(levels) => onChange({ levels })}
                onBlur={onBlur}
              />
            </FormSection>
            <FormSection
              title={t('cards.linkedCompetencies.title')}
              lead={t('cards.linkedCompetencies.lead')}
              action={
                <Link
                  href={masterDataHref('competencies') as Route}
                  className="inline-flex min-h-11 items-center gap-1.5 text-label text-action-text underline-offset-2 hover:underline"
                >
                  {t('cards.linkedCompetencies.manage')}
                  <ExternalLink aria-hidden="true" className="size-4" />
                </Link>
              }
            >
              {values.links.length === 0 ? (
                <p className="text-body text-text-2">{t('cards.linkedCompetencies.none')}</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {values.links.map((link) => (
                    <li
                      key={`${link.packKey ?? ''}:${link.competency}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border px-3 text-body text-text"
                    >
                      <Layers aria-hidden="true" className="size-4 text-text-2" />
                      {link.competency}
                    </li>
                  ))}
                </ul>
              )}
            </FormSection>
          </div>
        </EditorColumns>
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
