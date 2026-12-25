'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Field, Input, Textarea } from '@credalent/ui';
import { Users } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { PlatformCompetencyRow } from '../domain/catalogueEditor.ts';
import { keyFromName, type PlatformCompetencyValues, type RecordFormProps } from '../domain/catalogueForm.ts';
import { jobTypeEditHref, masterDataHref } from '../domain/masterData.ts';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import { LinkedSkillsCard } from './LinkedSkillsCard.tsx';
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
 * The competency editor, from the owner's mockup docs/01-design/artboards/master-data/edit-competency.png (AIV-P1-683).
 * Deviations:
 * - "Indicative relevance %" is our importance from 1 (low) to 5 (high): a skill link's weight is importance, not a
 *   percentage (ADR-013 amendment); the ⓘ says so.
 * - Indicators and negative indicators are not on the form (the mockup has none): an edit keeps them as they are.
 * - "Link skill" is a secondary button that moves focus to the search; the footer's "Publish version" is the one primary.
 * - "Role" reads "Core or supporting" and "Competency rubric" reads "Scoring guide" (house copy rules ban "role" and
 *   "rubric"); it is a select in the row, so it can change without a dialog.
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
            <LinkedSkillsCard
              draft={draft}
              skills={values.skills}
              onChange={(skills) => onChange({ skills })}
              error={error('skills')}
            />

            {row && (
              <Card as="section" contentClassName="flex items-start gap-4">
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-card bg-surface-subtle text-text-2"
                >
                  <Users className="size-5" />
                </span>
                <div className="flex flex-col gap-1">
                  <h2 className="font-display text-section text-text">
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
