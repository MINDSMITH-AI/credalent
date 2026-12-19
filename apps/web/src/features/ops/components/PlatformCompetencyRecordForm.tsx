'use client';

import { useTranslations } from '@credalent/i18n/react';
import { IMPORTANCE_LEVELS, LINK_ROLES } from '@credalent/jobs';
import { Button, Card, Field, FieldError, IconButton, Input, Select, Textarea } from '@credalent/ui';
import { Plus, Search, Users, X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { PlatformCompetencyRow } from '../domain/catalogueEditor.ts';
import {
  keyFromName,
  linkableSkills,
  type PlatformCompetencyValues,
  type RecordFormProps,
} from '../domain/catalogueForm.ts';
import { jobTypeEditHref, masterDataHref } from '../domain/masterData.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import {
  DuplicateNotice,
  EditorColumns,
  FormSection,
  InfoTip,
  KeyField,
  LevelsTable,
  RecordForm,
  dense,
  tableFrame,
  td,
  th,
  useFieldError,
} from './CatalogueFormParts.tsx';

/*
 * The competency editor, from the owner's mockup docs/01-design/artboards/master-data/edit-competency.png (AIV-P1-683).
 * Deviations:
 * - "Indicative relevance %" is our importance from 1 (low) to 5 (high): a skill link's weight is importance, not a
 *   percentage (ADR-013 amendment); the ⓘ says so.
 * - Indicators and negative indicators are not on the form (the mockup has none): an edit keeps them as they are.
 * - "Link skill" is a secondary button that moves focus to the search; the footer's "Publish version" is the one primary.
 * - "Role" reads "Core or supporting" and "Competency rubric" reads "Scoring guide" (house copy rules ban "role" and
 *   "rubric"); it is a select in the row, so it can change without a dialog.
 * - The reason is optional, as on every editor (the mockup marks it required).
 */

/** Add a platform competency, or edit it and the skills linked to it; its key is fixed once saved. */
export function PlatformCompetencyRecordForm({
  draft,
  form,
  archive,
  entry,
  row,
}: RecordFormProps<PlatformCompetencyValues> & { row?: PlatformCompetencyRow | undefined }) {
  const t = useTranslations('ops.catalogue.editor');
  const adding = row === undefined;
  const error = useFieldError(form);
  const { values, onChange, onBlur } = form;
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const nameOf = (key: string) => draft.skillEntries.find((k) => k.key === key)?.name ?? key;
  const matches = query.trim() ? linkableSkills(draft, values.skills, query).slice(0, 8) : [];
  const setSkill = (i: number, patch: Partial<PlatformCompetencyValues['skills'][number]>) =>
    onChange({ skills: values.skills.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const skillsError = error('skills');

  return (
    <>
      <RecordForm
        form={form}
        entry={entry}
        onArchive={
          row &&
          (() =>
            archive.onChangeState(
              { entry: 'platformCompetency', competency: row.key },
              row.name,
              row.status,
              'archived',
            ))
        }
      >
        <EditorColumns columns="lg:grid-cols-[6fr_5fr]">
          <FormSection title={t('cards.definition.title')} lead={t('cards.definition.lead')}>
            <div className="grid items-start gap-5 sm:grid-cols-2">
              <Field label={t('fields.name')} error={error('name')}>
                {(control) => (
                  <Input
                    {...control}
                    maxLength={200}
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
              <KeyField
                adding={adding}
                value={values.key}
                error={error('key')}
                onChange={(key) => onChange({ key })}
                onBlur={() => onBlur('key')}
              />
            </div>
            <DuplicateNotice form={form} href={masterDataHref('industry-packs')} />
            <Field label={t('fields.description')} error={error('meaning')}>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  maxLength={1000}
                  className="resize-y"
                  value={values.meaning}
                  onChange={(event) => onChange({ meaning: event.target.value })}
                  onBlur={() => onBlur('meaning')}
                />
              )}
            </Field>
            <Field label={t('fields.evidenceExpected')} error={error('evidence')}>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  maxLength={1000}
                  className="resize-y"
                  value={values.evidence}
                  onChange={(event) => onChange({ evidence: event.target.value })}
                  onBlur={() => onBlur('evidence')}
                />
              )}
            </Field>
            <div className="flex flex-col gap-1">
              <h3 className="font-display text-card text-text">{t('cards.rubric.title')}</h3>
              <p className="text-body text-text-2">{t('cards.rubric.lead')}</p>
            </div>
            <LevelsTable
              caption={t('cards.rubric.title')}
              textHeader={t('table.behaviour')}
              levels={values.levels}
              error={error}
              onChange={(levels) => onChange({ levels })}
              onBlur={onBlur}
            />
          </FormSection>

          <div className="flex flex-col gap-6">
            <FormSection
              title={t('cards.linkedSkills.title')}
              lead={t('cards.linkedSkills.lead')}
              action={
                <Button onClick={() => searchRef.current?.focus()}>
                  <Plus aria-hidden="true" className="size-4" />
                  {t('linkedSkills.link')}
                </Button>
              }
            >
              <div className="flex flex-col gap-2">
                <span className="relative block">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
                  />
                  <Input
                    ref={searchRef}
                    type="search"
                    aria-label={t('linkedSkills.search')}
                    placeholder={t('linkedSkills.search')}
                    className="ps-9"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </span>
                {query.trim() &&
                  (matches.length === 0 ? (
                    <p className="text-meta text-text-2">{t('linkedSkills.noMatch')}</p>
                  ) : (
                    <ul aria-label={t('linkedSkills.matches')} className="flex flex-col gap-1">
                      {matches.map((skill) => (
                        <li key={skill.key}>
                          <Button
                            variant="ghost"
                            className="w-full justify-start"
                            onClick={() => {
                              onChange({
                                skills: [...values.skills, { skill: skill.key, importance: 3, role: 'supporting' }],
                              });
                              setQuery('');
                              searchRef.current?.focus();
                            }}
                          >
                            <Plus aria-hidden="true" className="size-4" />
                            {t('linkedSkills.add', { name: skill.name })}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>
              <div className={tableFrame}>
                <table className="w-full text-text" {...dense}>
                  <caption className="sr-only">{t('cards.linkedSkills.title')}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className={th}>
                        {t('table.skill')}
                      </th>
                      <th scope="col" className={th}>
                        {t('table.role')}
                        <InfoTip text={t('table.roleTip')} />
                      </th>
                      <th scope="col" className={th}>
                        {t('table.importance')}
                        <InfoTip text={t('table.importanceTip')} />
                      </th>
                      <th scope="col" className={`${th} text-end`}>
                        {t('table.actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.skills.length === 0 && (
                      <tr>
                        <td colSpan={4} className={`${td} text-text-2`}>
                          {t('linkedSkills.none')}
                        </td>
                      </tr>
                    )}
                    {values.skills.map((link, i) => {
                      const name = nameOf(link.skill);
                      return (
                        <tr key={link.skill}>
                          <td className={`${td} font-bold`}>{name}</td>
                          <td className={`${td} py-1.5`}>
                            <Select
                              aria-label={t('linkedSkills.roleOf', { name })}
                              className="min-w-36"
                              value={link.role}
                              onChange={(event) =>
                                setSkill(i, {
                                  role: event.target.value === 'fundamental' ? 'fundamental' : 'supporting',
                                })
                              }
                            >
                              {LINK_ROLES.map((role) => (
                                <option key={role} value={role}>
                                  {t(`role.${role}`)}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className={`${td} py-1.5`}>
                            <Select
                              aria-label={t('linkedSkills.importanceOf', { name })}
                              className="min-w-20"
                              value={String(link.importance)}
                              onChange={(event) => setSkill(i, { importance: Number(event.target.value) })}
                            >
                              {IMPORTANCE_LEVELS.map((level) => (
                                <option key={level} value={level}>
                                  {level}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className={`${td} py-1.5`}>
                            <span className="flex justify-end">
                              <IconButton
                                label={t('fields.remove', { value: name })}
                                icon={<X aria-hidden="true" className="size-4" />}
                                onClick={() => {
                                  onChange({ skills: values.skills.filter((_, j) => j !== i) });
                                  searchRef.current?.focus();
                                }}
                              />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {skillsError && <FieldError id="linked-skills-error">{skillsError}</FieldError>}
            </FormSection>

            {row && (
              <Card as="section" contentClassName="flex items-start gap-4">
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-card bg-surface-subtle text-text-2"
                >
                  <Users className="size-5" />
                </span>
                <div className="flex flex-col gap-1">
                  <h2 className="font-display text-card text-text">
                    {t('cards.usedBy.title', { count: row.jobTypes.length })}
                  </h2>
                  {row.jobTypes.length === 0 ? (
                    <p className="text-body text-text-2">{t('cards.usedBy.none')}</p>
                  ) : (
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body">
                      {row.jobTypes.map((jobType) => (
                        <li key={jobType.key}>
                          <Link href={jobTypeEditHref(jobType.key) as Route} className="underline underline-offset-2">
                            {jobType.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            )}
          </div>
        </EditorColumns>
      </RecordForm>
      <CatalogueStateDialog view={archive} />
    </>
  );
}
