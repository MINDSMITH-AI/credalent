'use client';
// AIV-P1-713: the global Interviews page's filters (RX-Interviews.dc.html). Deviations: no Date filter, because the
// calendar's Today, Previous and Next and its date already move the day on show; no "Show all jobs" button, "Clear filters" does it; no "All" tab, the tabs are Today, Upcoming, To schedule, Scorecards due, Completed and Cancelled; filter order is Job, Interviewer, Round, Status, and the status choices are the interview statuses; the choices are only the jobs, rounds
// and interviewers among the member's own rows, so a job they cannot see is never offered.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label, Select } from '@credalent/ui';
import { SlidersHorizontal } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, useState } from 'react';
import { filterOptions, jobInterviewsPath, type InterviewFiltersView } from '../domain/filters.ts';
import { INTERVIEW_STATUSES } from '@credalent/interviews';

/** The job's workspace: the same page the scorecard's trail names. */
export const jobHref = (jobId: string) => jobInterviewsPath(jobId) as Route;

export function InterviewFilters({
  view,
  options,
  showJob = true,
}: {
  view: InterviewFiltersView;
  options: ReturnType<typeof filterOptions>;
  /** False on a job's own tab: the job is the page's, so there is no job filter. */
  showJob?: boolean;
}) {
  const t = useTranslations('interviews');
  const id = useId();
  const { filters } = view;
  // On a phone five stacked filters pushed the calendar off the screen, so they fold behind one button (AIV-P1-787).
  const [open, setOpen] = useState(false);
  const job = showJob && options.jobs.find((option) => option.value === filters.job);
  const choose = (key: 'job' | 'interviewer' | 'round' | 'status') => (event: { target: { value: string } }) =>
    view.onFilter(key, event.target.value);
  return (
    <search aria-label={t('filters.label')} className="flex flex-col gap-3">
      <Button
        type="button"
        className="self-start md:hidden"
        aria-expanded={open}
        aria-controls={`${id}-fields`}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" />
        {t(view.active ? 'filters.toggleActive' : 'filters.toggle')}
      </Button>
      <div id={`${id}-fields`} className={`flex flex-wrap items-end gap-4 ${open ? '' : 'max-md:hidden'}`}>
        {showJob && (
          <Field id={`${id}-job`} label={t('filters.job')}>
            <Select id={`${id}-job`} value={filters.job ?? ''} onChange={choose('job')}>
              <option value="">{t('filters.allJobs')}</option>
              {options.jobs.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field id={`${id}-interviewer`} label={t('filters.interviewer')}>
          <Select id={`${id}-interviewer`} value={filters.interviewer ?? ''} onChange={choose('interviewer')}>
            <option value="">{t('filters.allInterviewers')}</option>
            {options.interviewers.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label ?? t('you')}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-round`} label={t('filters.round')}>
          <Select id={`${id}-round`} value={String(filters.round ?? '')} onChange={choose('round')}>
            <option value="">{t('filters.allRounds')}</option>
            {options.rounds.map(({ round, name }) => (
              <option key={round} value={round}>
                {name ?? t('roundNumber', { n: round })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-status`} label={t('filters.status')}>
          <Select id={`${id}-status`} value={filters.status ?? ''} onChange={choose('status')}>
            <option value="">{t('filters.allStatuses')}</option>
            {INTERVIEW_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`status.${status}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-search`} label={t('filters.search')}>
          {/* State only: the search is never in the address or the browser's storage (AGENTS.md 1.2). */}
          <Input
            id={`${id}-search`}
            type="search"
            autoComplete="off"
            value={view.search}
            onChange={(event) => view.onSearch(event.target.value)}
          />
        </Field>
        {view.active && (
          <Button type="button" onClick={view.onClear}>
            {t('filters.clear')}
          </Button>
        )}
      </div>
      {job && (
        <p className="text-meta text-text-2">
          {t('filters.filteredTo', { job: job.label })}{' '}
          <Link
            href={jobHref(job.value)}
            aria-label={t('filters.openJobFor', { job: job.label })}
            className="font-bold text-action-text underline"
          >
            {t('filters.openJob')}
          </Link>
        </p>
      )}
    </search>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-44 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** Stands in for the table while the filters match nothing. */
export function NoMatch({ onClear }: { onClear: () => void }) {
  const t = useTranslations('interviews');
  return (
    <span className="flex flex-col items-start gap-3">
      {t('filters.noMatch')}
      <Button type="button" onClick={onClear}>
        {t('filters.clear')}
      </Button>
    </span>
  );
}
