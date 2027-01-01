import { useTranslations } from '@credalent/i18n/react';
import {
  Breadcrumb,
  Button,
  CheckIcon,
  IconButton,
  Note,
  PageHeader,
  StatusBadge,
  type ButtonProps,
  UploadIcon,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { rubricLabel } from '@/features/jobs-list/domain/jobsList.ts';
import { hasCount, JOB_PAGES, jobPageHref, type JobHeaderView, type JobPage } from '../domain/jobHeader.ts';
import { ApplicationsBadge } from './ApplicationsBadge.tsx';

// The step bar scrolls on one row; the tab being viewed is brought fully into it when it mounts, and nothing else moves,
// so the first tab is never clipped on a page near the start (AIV-P1-479). Only the bar scrolls: scrollIntoView also
// scrolled the window, so a page scrolled down before it hydrated jumped back up to the bar.
const showInBar = (el: HTMLElement | null) => {
  const bar = el?.closest('ol');
  if (!el || !bar) return;
  const step = el.getBoundingClientRect();
  const box = bar.getBoundingClientRect();
  if (step.right > box.right) bar.scrollLeft += step.right - box.right;
  if (step.left < box.left) bar.scrollLeft -= box.left - step.left;
};

// The pinned header's height, for what must clear it (globals.css --sticky-offset). Cleaned up when it leaves.
const publishHeight = (el: HTMLElement | null) => {
  if (!el || typeof ResizeObserver === 'undefined') return;
  const root = document.documentElement;
  const publish = () => root.style.setProperty('--job-header', `${el.offsetHeight}px`);
  publish();
  const watch = new ResizeObserver(publish);
  watch.observe(el);
  return () => {
    watch.disconnect();
    root.style.removeProperty('--job-header');
  };
};

const lock = (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

/** The word beside each state's icon (AIV-P1-479): status never rests on the icon or colour alone. */
const STATUS_KEY = {
  done: 'jobHeader.done',
  current: 'jobHeader.status.current',
  notStarted: 'jobHeader.status.notStarted',
  locked: 'jobHeader.status.locked',
  open: 'jobHeader.status.open',
  inProgress: 'jobHeader.status.inProgress',
} as const;

// The note is there when the page opens, so it takes the focus to be read out. Outside the component, so it runs once.
const focusOnArrival = (note: HTMLElement | null) => note?.focus();

/** Pages that draw their own step heading, so the header draws none (AIV-P1-453). */
// 'candidates' is the Ranking page, which asks its own question as a heading (AIV-P1-530).
const OWN_HEADING: readonly JobPage[] = ['import', 'candidates', 'calibrate', 'pack', 'evidence'];
const ADD_CVS_PAGES: readonly JobPage[] = JOB_PAGES.filter((page) => page !== 'import');

/**
 * The header's "Add CVs" button, the Add CVs dialog's trigger (it passes the dialog's props and ref through). An icon button
 * (owner, 10 Dec 2026, AIV-P1-453) and always secondary, so it looks and sits the same on every job page (AIV-P1-337); the page keeps the one primary.
 */
export function AddCvsButton(props: ButtonProps) {
  const t = useTranslations('jobHeader');
  return <IconButton {...props} variant="secondary" label={t('addCvs')} icon={<UploadIcon />} />;
}

/**
 * Every job page's header (AIV-P1-011): breadcrumb, title, where the job stands, and its stages as links. Deviations: the
 * Rubric artboard draws neither "Hiring owner: invited {name}, not yet accepted" (AIV-P1-280), nor an invite button (removed 18 Dec),
 * nor the application days' badge of a published job (AIV-P3-017: no artboard draws the dates), nor a closed job's line
 * "This job is closed. Reopen it to make changes." (AIV-P1-478: no artboard draws a closed job), nor the note under it that
 * a scorecard's last changes were not saved (AIV-P1-766).
 */
export function JobHeader({
  view,
  current,
  onDescription = false,
  onEditDescription,
  ownerAction,
  addCvs,
  jobActions,
  switcher,
  notice = null,
  invitedOwner = null,
  changesLost = false,
}: {
  view: JobHeaderView;
  /** The invitee's name while the job has no hiring owner and an invitation is open (AIV-P1-280). */
  invitedOwner?: string | null;
  current: JobPage | null;
  /** A scorecard change was refused because the job is closed: says it was not saved, beside the banner (AIV-P1-766). */
  changesLost?: boolean;
  /** The job description page: its own heading and no step marked current (AIV-P1-337). */
  onDescription?: boolean;
  /** "Edit" beside the description heading: opens the same edit-details dialog as the header button. */
  onEditDescription?: () => void;
  /** The hiring-owner controls inline after the hiring owner's name: "Change hiring owner" or "Assign one" (AIV-P1-097). */
  ownerAction?: ReactNode;
  /** The Add CVs dialog and its button, for admins and recruiters only; the add-applicants action checks it again. */
  addCvs?: ReactNode;
  /**
   * The job's own actions ("Close job", AIV-P1-206), secondary buttons beside "Add CVs", for admins and recruiters only;
   * the actions check it again. Deviation: the artboards draw no job menu, so they are plain icon buttons.
   */
  jobActions?: ReactNode;
  /** "Switch job" (AIV-P1-712), for every role: it lists only the jobs the member may see. */
  switcher?: ReactNode;
  /** Why a switch landed on the nearest open step instead of the one asked for (AIV-P1-712); null with none. */
  notice?: string | null;
}) {
  const t = useTranslations();
  const owner = view.hiringOwner
    ? t('jobHeader.hiringOwner', { name: view.hiringOwner })
    : invitedOwner
      ? t('jobHeader.invitedOwner', { name: invitedOwner })
      : t('jobHeader.noHiringOwner');
  // The hiring owner's "Change" sits inline after the name, so the meta line never grows a full-width control.
  const meta = [
    view.team,
    view.location,
    ...(view.workPattern ? [t(`jobNew.paste.workModes.${view.workPattern}`)] : []),
    <span key="owner" className="inline-flex flex-wrap items-baseline gap-x-2">
      {owner}
      {ownerAction}
    </span>,
    // An agency job ends on its client (Import, Evidence and Calibrate artboards), in-house on the assessed count
    // (Rubric artboard); the artboards disagree, so open question 5 of AIV-P1-100 stands.
    view.client ? t('jobHeader.client', { name: view.client }) : t('jobHeader.assessed', { count: view.assessed }),
  ].filter(Boolean); // No team or location: no separator either (AIV-P1-801).
  const marked = onDescription ? null : current;
  const heading = onDescription ? t('jobHeader.descriptionPage') : current && t(`jobHeader.stages.${current}`);
  return (
    // The title and step bar stay under the top bar while the page scrolls (owner, 19 Dec 2026), on screens tall enough to
    // leave room for the page under them; the page-coloured background hides what scrolls beneath.
    // data-page-header-group: this group sticks as a whole, so the page header inside it does not stick on its own.
    <div
      ref={publishHeight}
      data-page-header-group
      className="flex flex-col gap-6 [@media(min-height:50rem)]:sticky [@media(min-height:50rem)]:top-0 [@media(min-height:50rem)]:z-20 [@media(min-height:50rem)]:bg-bg [@media(min-height:50rem)]:pb-3"
    >
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb.label')}
            items={[
              <Link key="jobs" href="/app/jobs">
                {t('shell.nav.jobs')}
              </Link>,
              heading ? (
                <Link key="job" href={jobPageHref(view.jobId, 'rubric') as Route}>
                  {view.title}
                </Link>
              ) : (
                view.title
              ),
              ...(heading ? [heading] : []),
            ]}
          />
        }
        title={view.title}
        actionsTop
        description={
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-x-1">
              {meta.map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && ' · '}
                  <span>{part}</span>
                </Fragment>
              ))}
            </div>
            {/* The R-Rubric artboard's line under the H1 (AIV-P1-508), on its own line so no separator dangles. */}
            {current === 'rubric' && !onDescription && <p>{t('rubric.tagline')}</p>}
            {/* Where the job stands is a line of state, never beside the buttons (AIV-P1-694). */}
            <div className="flex flex-wrap items-center gap-2">
              {/* The job's status in the Jobs list's words (AIV-P1-711): Open, Draft or Closed. */}
              {/* A draft job has one badge, its scoring guide's below, which already says "Draft". */}
              {(view.closed || view.rubric.approved) && (
                <StatusBadge
                  status={view.closed ? 'informational' : 'supported'}
                  label={t(`jobsList.status.${view.closed ? 'closed' : 'open'}`)}
                />
              )}
              {/* Every open listed job: the days stop public applications, nothing else (AIV-P3-017). */}
              {view.published && !view.hidden && view.applications && <ApplicationsBadge notice={view.applications} />}
              <StatusBadge
                status={view.rubric.approved ? 'supported' : 'needsValidation'}
                label={t(`jobsList.rubric.${rubricLabel(view.rubric)}`)}
              />
            </div>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {switcher}
            {current && ADD_CVS_PAGES.includes(current) && addCvs}
            {jobActions}
          </div>
        }
      />
      {notice && (
        <output className="block">
          <Note className="max-w-none">{notice}</Note>
        </output>
      )}
      {/* AIV-P1-478: every tab says the job is closed; "Reopen job" is the header's own action, for admins and recruiters. */}
      {view.closed && (
        <output className="block">
          <Note className="max-w-none">{t('jobHeader.closedBanner')}</Note>
        </output>
      )}
      {view.closed && changesLost && (
        <Note
          tone="warn"
          lead={t('scorecard.lastChangesLost')}
          className="max-w-none"
          tabIndex={-1}
          ref={focusOnArrival}
        />
      )}
      <nav aria-label={t('jobHeader.stagesLabel')}>
        {/* Deviation (AIV-P1-255, owner's word, 4 Dec 2026): each step is a short line, not the artboards' card with a status line. */}
        {/* Every step is numbered and says Done, Now, Not started, Locked or Open in words beside its icon (AIV-P1-337); the bar
            scrolls sideways on one row, so a phone never wraps it. */}
        <ol className="scroll-cue grid auto-cols-[minmax(8rem,1fr)] grid-flow-col gap-2 overflow-x-auto pb-1">
          {view.stages.map(({ page, count, state, round }, index) => {
            const isCurrent = page === marked;
            const done = state === 'done';
            const locked = state === 'locked';
            const name = t(`jobHeader.stages.${page}`);
            const detail = round
              ? (round.name ?? t('interviews.roundNumber', { n: round.n }))
              : count > 0 && hasCount(page) && t(`jobHeader.detail.${page}`, { count });
            return (
              <li key={page} className="flex min-h-14">
                <Link
                  href={jobPageHref(view.jobId, page) as Route}
                  aria-current={isCurrent ? 'page' : undefined}
                  // The reason, once, as the tooltip; the page says it too (AIV-P1-479).
                  title={locked ? t('jobHeader.lockedReason') : undefined}
                  ref={isCurrent ? showInBar : undefined}
                  className={`flex w-full items-center gap-2 rounded-control border-2 px-2 py-1 text-meta text-text transition-colors duration-motion ease-case motion-reduce:transition-none hover:border-text-3 ${isCurrent ? 'border-action bg-brand-subtle' : 'border-border bg-surface'}`}
                >
                  <span
                    aria-hidden="true"
                    data-state={state}
                    className={`grid size-5 flex-none place-items-center rounded-full ${done || state === 'current' ? 'bg-action text-on-action' : 'border-2 border-border-strong'}`}
                  >
                    {done ? (
                      <CheckIcon className="size-3.5" />
                    ) : locked ? (
                      lock
                    ) : (
                      state === 'current' && <span className="size-2 rounded-full bg-on-action" />
                    )}
                  </span>
                  {/* The name, then the count and state; both wrap rather than cut a word off. */}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={isCurrent ? 'font-bold' : 'font-normal'}>
                      {t('jobHeader.numbered', { n: index + 1, label: name })}
                    </span>
                    {/* The state in words, so it never rests on the icon or colour alone. */}{' '}
                    <span className="text-text-2">
                      {detail && `${detail} · `}
                      {page === 'calibrate' && state !== 'locked'
                        ? view.calibration
                          ? t('jobHeader.calibrate.agreed', view.calibration)
                          : t('jobHeader.calibrate.optional')
                        : t(STATUS_KEY[state])}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>
      {/* Add CVs, Calibrate and Decision draw their own heading (Add CVs: the focus target after a save): one heading per step (AIV-P1-453). */}
      {heading && !(current && OWN_HEADING.includes(current)) && (
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h2 className="font-display text-section text-text">{heading}</h2>
          {onDescription && onEditDescription && (
            <Button variant="ghost" onClick={onEditDescription}>
              {t('jobHeader.descriptionEdit')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
