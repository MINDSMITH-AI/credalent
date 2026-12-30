'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { ProtectedLine } from '@credalent/jobs';
import { Button, Dialog, DialogClose, DialogFooter, IconButton, Input, Label, Select, Textarea } from '@credalent/ui';
import { Pencil } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useId } from 'react';
import { JobFactsFields } from '@/features/job-new/index.ts';
import { factErrors, type FactValues } from '@/features/job-new/domain/jobFacts.ts';
import { DESCRIPTION_MAX, TEXT_MAX } from '@/features/job-new/domain/jobNew.ts';
import { SENIORITY_LEVELS, SENIORITY_TRACKS, WORK_PATTERNS, type EditDetailsView } from '../domain/editDetails.ts';
import { jobPageHref } from '../domain/jobHeader.ts';
import { ApplicationDaysFields } from './ApplicationDaysFields.tsx';
import { ListedWordingNote } from './ListedWordingNote.tsx';

// AIV-P1-556 deviation: the seniority's track and level selects, as on Add a job; no artboard draws them yet.
/**
 * "Edit job details" in the job header's menu (AIV-P1-207): the job's title, description, location and next deadline
 * (AIV-P2-018, what "Jobs by pace" on My desk measures it against), prefilled, with
 * Save as the one primary button. The scoring guide never changes here; the form says so and links to it.
 * With the days public applications open and close (AIV-P3-017).
 * A listed job's title or description that asks for a protected trait is quoted under the description (AIV-P1-773).
 * Deviations: the Rubric artboard draws no edit form for the job fields (this ticket adds it), nor the application days
 * (no artboard draws them); a controller hook with
 * the add-a-job zod rules instead of React Hook Form, which is not installed (AGENTS.md 4 allows a small form).
 */
export function EditJobDetails({
  view,
  jobId,
  published,
  flagged,
}: {
  view: EditDetailsView;
  jobId: string;
  published: boolean;
  /** Lines of the title and description, as typed, that ask for a protected trait (AIV-P1-773); empty when not listed. */
  flagged: Pick<ProtectedLine, 'line' | 'asks'>[];
}) {
  const t = useTranslations('jobHeader.details');
  const tCard = useTranslations('jobHeader.owner');
  const ta = useTranslations('access');
  const tDays = useTranslations('applicationDates');
  const tSeniority = useTranslations('seniority');
  const tNew = useTranslations('jobNew');
  const tFacts = useTranslations('jobFacts');
  const tForm = useTranslations('forms');
  const track = SENIORITY_TRACKS.find((value) => value === view.values.seniorityTrack);
  // The facts line goes as soon as the fields are fixed.
  const badFacts = view.failed === 'facts' ? (Object.keys(factErrors(view.values)) as (keyof FactValues)[]) : [];
  const failed = view.failed === 'facts' && badFacts.length === 0 ? null : view.failed;
  const id = useId();
  return (
    <Dialog
      title={t('title')}
      closeLabel={tCard('close')}
      open={view.open}
      onOpenChange={view.onOpenChange}
      trigger={<IconButton variant="secondary" label={t('open')} icon={<Pencil className="size-4" />} />}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          // The one required field: a refused save shows it, not the foot of a scrolled dialog (AIV-P1-689).
          if (!view.values.title.trim()) event.currentTarget.querySelector('input')?.focus();
          void view.onSave();
        }}
      >
        <p className="text-body text-text-2">
          {t('rubricUnchanged')}{' '}
          {/* The header stays mounted across job pages, so the dialog closes as the link leaves for the rubric. */}
          <DialogClose asChild>
            <Link href={jobPageHref(jobId, 'rubric') as Route} className="underline underline-offset-2">
              {t('rubricLink')}
            </Link>
          </DialogClose>
        </p>
        {published && <p className="text-body text-text-2">{t('published')}</p>}
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-title`}>{t('jobTitle')}</Label>
          <Input
            id={`${id}-title`}
            maxLength={TEXT_MAX}
            aria-required="true"
            aria-invalid={view.titleError || undefined}
            aria-describedby={view.titleError ? `${id}-title-error` : undefined}
            value={view.values.title}
            onChange={(event) => view.onChange('title', event.target.value)}
          />
          {view.titleError && (
            <span id={`${id}-title-error`} role="alert" className="text-meta text-err-text">
              {t('titleRequired')}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-description`}>{t('description')}</Label>
          <Textarea
            id={`${id}-description`}
            rows={8}
            maxLength={DESCRIPTION_MAX}
            value={view.values.description}
            onChange={(event) => view.onChange('description', event.target.value)}
          />
          <ListedWordingNote lines={flagged} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-location`}>{t('location')}</Label>
          <Input
            id={`${id}-location`}
            maxLength={TEXT_MAX}
            value={view.values.location}
            onChange={(event) => view.onChange('location', event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-team`}>{tNew('department')}</Label>
          <Input
            id={`${id}-team`}
            maxLength={TEXT_MAX}
            value={view.values.team}
            onChange={(event) => view.onChange('team', event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-work-mode`}>
            {tNew('paste.workMode')}
            <span className="ms-1 font-normal text-text-2">{tNew('optional')}</span>
          </Label>
          <Select
            id={`${id}-work-mode`}
            value={view.values.workPattern}
            onChange={(event) => view.onChange('workPattern', event.target.value)}
          >
            <option value="">{tNew('paste.workModeNotStated')}</option>
            {WORK_PATTERNS.map((mode) => (
              <option key={mode} value={mode}>
                {tNew(`paste.workModes.${mode}`)}
              </option>
            ))}
          </Select>
        </div>
        <JobFactsFields values={view.values} onChange={view.onChange} invalid={view.failed === 'facts'} />
        {/* AIV-P1-556: the seniority, as Add a job sets it; one track's levels only. */}
        <div className="flex flex-wrap gap-3">
          <div className="flex min-w-40 flex-1 flex-col gap-2">
            <Label htmlFor={`${id}-seniority-track`}>
              {tNew('seniorityTrack')}
              <span className="ms-1 font-normal text-text-2">{tNew('optional')}</span>
            </Label>
            <Select
              id={`${id}-seniority-track`}
              value={view.values.seniorityTrack}
              onChange={(event) => view.onChange('seniorityTrack', event.target.value)}
            >
              <option value="">{tNew('seniorityNotSet')}</option>
              {SENIORITY_TRACKS.map((value) => (
                <option key={value} value={value}>
                  {tSeniority(`tracks.${value}`)}
                </option>
              ))}
            </Select>
          </div>
          {track && (
            <div className="flex min-w-40 flex-1 flex-col gap-2">
              <Label htmlFor={`${id}-seniority-level`}>{tNew('seniorityLevel')}</Label>
              <Select
                id={`${id}-seniority-level`}
                value={view.values.seniorityLevel}
                onChange={(event) => view.onChange('seniorityLevel', event.target.value)}
                aria-invalid={view.failed === 'seniority' || undefined}
                aria-describedby={view.failed === 'seniority' ? `${id}-failed` : undefined}
              >
                <option value="" disabled>
                  {tNew('chooseLevel')}
                </option>
                {SENIORITY_LEVELS[track].map((value) => (
                  <option key={value} value={value}>
                    {tSeniority(`levels.${value}`)}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-body font-bold">{t('deadline')}</legend>
          <p id={`${id}-deadline-help`} className="text-meta text-text-2">
            {t('deadlineHelp')}
          </p>
          <div className="flex flex-wrap gap-3">
            <div className="flex min-w-40 flex-1 flex-col gap-2">
              <Label htmlFor={`${id}-deadline-kind`}>{t('deadlineKind')}</Label>
              <Select
                id={`${id}-deadline-kind`}
                value={view.values.deadlineKind}
                onChange={(event) => view.onChange('deadlineKind', event.target.value)}
              >
                <option value="shortlist">{t('kinds.shortlist')}</option>
                <option value="decision">{t('kinds.decision')}</option>
              </Select>
            </div>
            <div className="flex min-w-40 flex-1 flex-col gap-2">
              <Label htmlFor={`${id}-deadline-on`}>{t('deadlineOn')}</Label>
              <Input
                id={`${id}-deadline-on`}
                type="date"
                aria-describedby={`${id}-deadline-help`}
                value={view.values.deadlineOn}
                onChange={(event) => view.onChange('deadlineOn', event.target.value)}
              />
            </div>
          </div>
        </fieldset>
        <ApplicationDaysFields
          openOn={view.values.applicationsOpenOn}
          closeOn={view.values.applicationsCloseOn}
          onChange={view.onChange}
          invalid={view.failed === 'daysOrder'}
          errorId={`${id}-failed`}
        />
        <DialogFooter
          cancel={
            <DialogClose asChild>
              <Button type="button">{tCard('cancel')}</Button>
            </DialogClose>
          }
          main={
            <Button type="submit" variant="primary">
              {view.pending ? t('saving') : tForm('save')}
            </Button>
          }
        >
          {failed && (
            <p id={`${id}-failed`} role="alert" className="w-full text-meta text-err-text">
              {failed === 'saveForbidden'
                ? ta('saveForbidden')
                : failed === 'daysOrder'
                  ? tDays('orderError')
                  : failed === 'seniority'
                    ? tNew('errors.seniority')
                    : failed === 'facts'
                      ? tFacts('invalid', { fields: badFacts.map((f) => tFacts(f)).join(', ') })
                      : t('failed')}
            </p>
          )}
        </DialogFooter>
      </form>
    </Dialog>
  );
}
