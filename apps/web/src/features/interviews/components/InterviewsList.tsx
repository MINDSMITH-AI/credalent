'use client';
// Built from docs/01-design/artboards/Interviews.dc.html (AIV-P2-002). Deviations:
// - Copy follows the plain-words pass (AIV-P1-165 §15), not the artboard's terms.
// - "Guide ready" (AIV-P2-003) shows only once the worker has stored the guide, and opens it on the scorecard page; until
//   then a scheduled interview says "No guide yet", and "Guide could not be generated" when the model could not write
//   one (AGENTS.md 1.6: nothing is claimed that cannot be opened). It sits beside "Start interview" when that shows.
// - The tabs are the shared FilterTabs (a radio group over one table), not two page links; its count sits in a pill.
// - The table is the shared DataTable: its cell padding and middle alignment, not the artboard's 14 px and top.
// - The summary line says "across 2 jobs", not "roles", and the error and loading texts follow the catalogue's one
//   wording ("We could not load the interviews. Try again.", "Loading interviews…"): packages/i18n's copy rules.
// - The summary line carries an "Observed" basis marker, which the artboard lacks (AGENTS.md 1.7), and is left out
//   until an interview is completed rather than saying "0 interviews".
// - An interview with no time ("Not scheduled yet", owner decision of 24 Nov 2026) is not on the artboard: it shows
//   "No time yet", and a Schedule action for admins and recruiters (AIV-P2-007). A completed row has no action.
// - "Scorecard due, 2 days" is a link to the scorecard, not plain text: it is the way to a scorecard whose interview
//   nobody started before its time passed.
// - "Start interview" on an interview that has not started (AIV-P1-165 §12), for its interviewer and for admins and
//   recruiters, where the artboard draws "Guide ready": it marks the interview started and opens its scorecard. It is
//   a secondary action, beside "Schedule" on a row with no time yet.
// - The rounds read "Round 1", "Round 2" and "Round 3", not "Round 1, structured screen" (AIV-P1-165 §12).
// - `empty`, when given, replaces the table while there is no interview at all: a job's Interviews tab says how to
//   choose candidates and offers "Go to ranking" (AIV-P1-165 §12). The artboard draws no empty state.
// - No search field, "Ask Credalent" or assistant panel: the shell leaves them out until they work (AIV-P1-095).
// - A round with several interviewers (AIV-P1-281) reads "N of M scorecards in" under its round, and offers "Add
//   interviewer" (a scheduled round) and "Not taking part" (one of several): the artboard draws one interviewer a round.
// - The status colours are the calendar's (AIV-P1-311, owner, 7 Dec 2026), not the artboard's neutral and orange, and a
//   "Cancelled" tab shows once an interview is.
// - "Reschedule" on a booked row (AIV-P1-310): not on this artboard.
// - "Create interview link" or "Make a new link", and "Link created, not emailed", on a booked row where Credalent sends no
//   email (AIV-P1-307): not on this artboard.
// - Schedule, Start interview, Reschedule, the meeting link, the interview link and the interviewers are icon buttons,
//   their words in a tooltip and the accessible name (AIV-P1-319, owner, 8 Dec 2026): the artboard draws text buttons,
//   and up to seven crowded the action column. "Plan Round 2", a completed row's one action, keeps its words.
// - a job's Interviews tab leaves the job's title off each row, which would repeat the page's own (AIV-P1-380); its
//   action column keeps its icon buttons: the "one labelled action and a More menu" of C-24 is a later ticket;
// - "Huda Client will join · suits …" under the candidate (AIV-P1-282), from the shortlist link: not on the artboard.
import type { InterviewStatus } from '@credalent/interviews';
import type { Messages } from '@credalent/i18n';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  Chip,
  DataTable,
  FilterTabs,
  IconButton,
  RowActions as IconRowActions,
  StatusBadge,
  SuccessBanner,
  ValueBasis,
  type ChipTone,
  type DataTableColumn,
} from '@credalent/ui';
import {
  BookOpen,
  CalendarClock,
  CalendarPlus,
  ClipboardList,
  Link as LinkIcon,
  Play,
  RefreshCw,
  UserMinus,
  UserPlus,
  Video,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { createContext, use, type ReactNode } from 'react';
import {
  parseView,
  rowAction,
  startable,
  VIEWS,
  type InterviewRow,
  type InterviewView,
  type PanelView,
  type PlanNextView,
  type StartView,
} from '../domain/interviews.ts';
import type { MeetingLinkView } from '../domain/meetingLink.ts';
import type { ScheduleView } from '../domain/schedule.ts';
import { MeetingLinkDialog } from './MeetingLinkDialog.tsx';
import { PanelDialog } from './PanelDialog.tsx';
import { ScheduleDialog } from './ScheduleDialog.tsx';

export type InterviewsListView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      view: InterviewView;
      onViewChange: (view: InterviewView) => void;
      rows: InterviewRow[];
      counts: Record<InterviewView, number>;
      /** People and jobs the completed interviews cover. */
      people: number;
      jobs: number;
      /** The Schedule dialog, for admins and recruiters; null for anyone else (AIV-P2-007). */
      schedule: ScheduleView | null;
      /** The meeting-link dialog, for admins and recruiters; null for anyone else (AIV-P1-197). */
      meetingLink: MeetingLinkView | null;
      /** "Start interview" (AIV-P1-165 §12). */
      start: StartView;
      /** "Plan the next round" (AIV-P2-096). */
      planNext: PlanNextView;
      /** "Add interviewer" and "Not taking part", for admins and recruiters; null for anyone else (AIV-P1-281). */
      panel: PanelView | null;
    };

const glyph = (children: ReactNode) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-3.5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);
// The artboard's two status icons, and a tick for completed.
const clock = glyph(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </>,
);
const microphone = glyph(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);
const tick = glyph(<path d="m5 12.5 4.5 4.5L19 7.5" />);

// Colour never alone: every status has its icon and its word (DESIGN.md).
const statuses: Record<InterviewStatus, { tone: ChipTone; icon: ReactNode }> = {
  to_schedule: { tone: 'neutral', icon: clock },
  // Upcoming blue, today orange, due red, done green (owner, 7 Dec 2026, AIV-P1-311), as on the calendar.
  scheduled: { tone: 'info', icon: clock },
  in_progress: { tone: 'warn', icon: microphone },
  scorecard_due: { tone: 'err', icon: clock },
  completed: { tone: 'ok', icon: tick },
  cancelled: { tone: 'neutral', icon: clock },
};

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<InterviewRow>, 'header'> & { id: keyof Messages['interviews']['columns'] })[] = [
  { id: 'candidate', cell: (row) => <CandidateCell row={row} /> },
  { id: 'round', cell: (row) => <RoundCell row={row} /> },
  { id: 'interviewer', cell: (row) => <InterviewerCell row={row} /> },
  { id: 'when', cell: (row) => <WhenCell row={row} /> },
  { id: 'status', cell: (row) => <StatusCell row={row} /> },
  { id: 'competencies', cell: (row) => <span className="text-meta text-text-2">{row.competencies.join(', ')}</span> },
  { id: 'action', cell: (row) => <ActionCell row={row} />, actions: true },
];

/** False on a job's own tab, where the job's title under every name would only repeat the page's. */
const ShowJob = createContext(true);

/** The tabs and table, for the calendar's List view. */
export const ListBody = createContext<ReactNode>(null);

/** What a row's actions call: `onSchedule` is null when this member cannot schedule (AIV-P2-007). */
export const RowActions = createContext<{
  onSchedule: ((row: InterviewRow) => void) | null;
  start: StartView | null;
  planNext: PlanNextView | null;
  onMeetingLink: ((row: InterviewRow) => void) | null;
  onPanel: PanelView['onOpen'] | null;
  /** "Create interview link" where Credalent's email is off, for who may schedule (AIV-P1-307); null elsewhere. */
  onLink: ((row: InterviewRow) => void) | null;
}>({ onSchedule: null, start: null, planNext: null, onMeetingLink: null, onPanel: null, onLink: null });

/**
 * Ongoing and completed interviews with what each must investigate (AIV-P2-002). `empty` stands in for the table while
 * there is no interview at all.
 */
export function InterviewsList({
  view,
  empty,
  guest,
  panelGuest,
  calendar,
  stacked = false,
  showJob = true,
  onScheduleClosed,
}: {
  view: InterviewsListView;
  empty?: ReactNode;
  /** The Interviews page's calendar (AIV-P1-311), which draws the tabs and table itself (`ListBody`) in List. */
  calendar?: ReactNode;
  /** A phone's width: each interview as a card, so nothing scrolls sideways (AIV-P1-311). */
  stacked?: boolean;
  showJob?: boolean;
  onScheduleClosed?: ((event: Event) => void) | undefined;
  /** "Invite a guest interviewer" in the Schedule dialog (AIV-P1-281). */
  guest?: ReactNode;
  /** The same in the Add interviewer dialog (AIV-P1-486). */
  panelGuest?: ReactNode;
}) {
  const t = useTranslations('interviews');
  const ready = view.status === 'ready';
  const total = ready ? view.counts.ongoing + view.counts.completed + view.counts.cancelled : 0;
  const schedule = ready ? view.schedule : null;
  const meetingLink = ready ? view.meetingLink : null;
  const panel = ready ? view.panel : null;
  if (ready && total === 0 && empty) return empty;
  const list = (
    <div className="flex flex-col gap-6">
      {ready && (
        <FilterTabs
          label={t('viewsLabel')}
          // "Cancelled" only once there is one: an interviewer marked not taking part (AIV-P1-281).
          tabs={VIEWS.filter((value) => value !== 'cancelled' || view.counts.cancelled > 0).map((value) => ({
            value,
            label: t(`views.${value}`),
            count: view.counts[value],
          }))}
          value={view.view}
          onValueChange={(value) => view.onViewChange(parseView(value))}
        />
      )}
      {stacked && ready && view.rows.length > 0 ? (
        <ul aria-label={t('caption')} className="flex flex-col">
          {view.rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 border-t border-border py-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CandidateCell row={row} />
                </div>
                <StatusCell row={row} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-meta">
                <WhenCell row={row} />
                <span>
                  <RoundCell row={row} />
                </span>
                <InterviewerCell row={row} />
              </div>
              {row.competencies.length > 0 && (
                <p className="text-meta text-text-2">
                  {t('schedule.competencies', { list: row.competencies.join(', ') })}
                </p>
              )}
              <ActionCell row={row} />
            </li>
          ))}
        </ul>
      ) : (
        <DataTable
          caption={t('caption')}
          columns={cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }))}
          rows={ready ? view.rows : []}
          getRowId={(row) => row.id}
          emptyMessage={
            total === 0 ? t('empty') : t(ready && view.view === 'completed' ? 'emptyCompleted' : 'emptyOngoing')
          }
          loading={view.status === 'loading'}
          loadingLabel={t('loading')}
          {...(view.status === 'error' && {
            error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
          })}
        />
      )}
      {ready && view.counts.completed > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
          {t(showJob ? 'summary' : 'summaryJob', {
            count: view.counts.completed,
            people: view.people,
            jobs: view.jobs,
          })}
          <ValueBasis basis="observed" label={t('observed')} />
        </p>
      )}
    </div>
  );
  return (
    <ShowJob value={showJob}>
      <div className="flex flex-col gap-6">
        {/* Mounted while empty, so what they say is announced; they take no room until then. */}
        <div className="-mb-6 flex flex-col has-[svg]:mb-0">
          {schedule && (
            <SuccessBanner>
              {schedule.done &&
                t(
                  `schedule.done.${schedule.canInvite && (schedule.done === 'scheduled' || schedule.done === 'moved') ? (`${schedule.done}Emailed` as const) : schedule.done}`,
                  { count: schedule.interviewerCount },
                )}
            </SuccessBanner>
          )}
          {meetingLink && (
            <SuccessBanner>{meetingLink.done && t(`meetingLink.done.${meetingLink.done}`)}</SuccessBanner>
          )}
        </div>
        <RowActions
          value={{
            onSchedule: schedule?.onOpen ?? null,
            start: ready ? view.start : null,
            planNext: ready ? view.planNext : null,
            onMeetingLink: meetingLink?.onOpen ?? null,
            onPanel: panel?.onOpen ?? null,
            // Where Credalent sends no email the recruiter sends the page link (AIV-P1-307); `onInvite` needs a booked time.
            onLink: schedule && !schedule.canInvite && schedule.canCopy ? schedule.onInvite : null,
          }}
        >
          {calendar ? <ListBody value={list}>{calendar}</ListBody> : list}
        </RowActions>
        {schedule && <ScheduleDialog view={schedule} guest={guest} onCloseAutoFocus={onScheduleClosed} />}
        {meetingLink && <MeetingLinkDialog view={meetingLink} />}
        {panel && schedule && <PanelDialog view={panel} interviewers={schedule.interviewers} guest={panelGuest} />}
        {/* "Plan the next round" (AIV-P2-096): stays mounted so its outcome is announced. */}
        {ready && !calendar && (
          <output className="text-meta text-text-2">
            {view.planNext.outcome ? t(`planNextOutcome.${view.planNext.outcome}`) : ''}
          </output>
        )}
      </div>
    </ShowJob>
  );
}

function CandidateCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const timeZone = useTimeZone();
  const join = row.ownerJoin;
  return (
    <>
      <span className="font-bold">{row.candidate ?? t('unnamed')}</span>
      {use(ShowJob) && <span className="block text-meta text-text-2">{row.job}</span>}
      {/* AIV-P1-282: "Huda Client will join · suits Tue 9 Dec 10:00–12:00 (Asia/Dubai)", from the shortlist link. */}
      {join && (
        <span className="block text-meta text-text">
          {[
            t('ownerJoin.willJoin', { client: join.client }),
            ...join.times.map((time) =>
              t('ownerJoin.suits', {
                start: new Date(time.start),
                end: new Date(time.end),
                timeZone: zoneLabel(timeZone),
              }),
            ),
          ].join(' · ')}
        </span>
      )}
    </>
  );
}

function RoundCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  return (
    <>
      <span className="whitespace-nowrap">{row.roundName ?? t('roundNumber', { n: row.round })}</span>
      {/* A round with several interviewers (AIV-P1-281): complete once every one's scorecard is in. */}
      {row.panel && (
        <span className="block text-meta whitespace-nowrap text-text-2">
          {t('panel.progress', { submitted: row.panel.submitted, of: row.panel.of })}
        </span>
      )}
      {/* AIV-P1-486: a guest put on the round before accepting. */}
      {row.guestsWaiting?.map(({ invitationId, name }) => (
        <span key={invitationId} className="block text-meta text-text-2">
          {t('panel.waiting', { name })}
        </span>
      ))}
    </>
  );
}

function InterviewerCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  return <span className="whitespace-nowrap">{row.interviewer ?? t('you')}</span>;
}

/** In the workspace time zone, which the IntlProvider carries. An overdue interview shows its day only, as the artboard does. */
function WhenCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const zone = zoneLabel(useTimeZone());
  if (!row.scheduledAt) return <span className="text-text-2">{t('when.none')}</span>;
  const at = new Date(row.scheduledAt);
  return (
    <span className="whitespace-nowrap tabular-nums">
      {row.today
        ? t('when.today', { at, zone })
        : t(row.status === 'scorecard_due' ? 'when.day' : 'when.at', { at, zone })}
    </span>
  );
}

function StatusCell({ row: { status, today, withdrawn, early } }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  return (
    <Chip
      {...statuses[status]}
      {...(status === 'scheduled' && today && !early && { tone: 'warn' })}
      className="whitespace-nowrap"
    >
      {/* Their part, not the candidate's interview, was called off (AIV-P1-281). */}
      {withdrawn ? t('panel.withdraw') : t(`status.${early ? 'early' : status}`)}
    </Chip>
  );
}

/** The row's action, and for admins and recruiters on an interview still open, its meeting link (AIV-P1-197). */
function ActionCell({ row }: { row: InterviewRow }) {
  // Scored before its time: nothing is left to do on it (AIV-P1-487).
  const open = row.status !== 'completed' && row.status !== 'cancelled' && !row.early;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <RowAction row={row} iconOnly />
      {open && <PanelActions row={row} />}
    </span>
  );
}

/**
 * An open interview's meeting link and interviewers, for admins and recruiters; with `starts`, "Start interview" too.
 * `many`: one of several interviewers' rows shown together, so each button names its interviewer.
 */
export function PanelActions({ row, starts, many }: { row: InterviewRow; starts?: boolean; many?: boolean }) {
  const t = useTranslations('interviews');
  const { start, onMeetingLink, onPanel, onLink } = use(RowActions);
  const name = row.candidate ?? t('unnamed');
  const verb = row.meetingUrl ? 'change' : 'add';
  const interviewer = row.interviewer ?? t('you');
  return (
    <>
      {many && <span className="w-full text-meta font-bold text-text-2">{interviewer}</span>}
      {starts && start && (
        <IconButton
          label={t('start')}
          icon={<Play aria-hidden="true" className="size-4" />}
          disabled={start.pending}
          onClick={() => start.onStart(row.id)}
          aria-label={t('startFor', { name })}
        />
      )}
      {onMeetingLink && (
        <IconButton
          label={t(`meetingLink.${verb}`)}
          icon={<Video aria-hidden="true" className="size-4" />}
          onClick={() => onMeetingLink(row)}
          aria-label={t(`meetingLink.${verb}For`, { name })}
        />
      )}
      {/* AIV-P1-307: where Credalent sends no email, a booked interview's page link is made and copied by hand. */}
      {onLink && row.status === 'scheduled' && (
        <>
          <IconButton
            label={t(`linkRow.${row.linkOpen ? 'renew' : 'create'}`)}
            icon={
              row.linkOpen ? (
                <RefreshCw aria-hidden="true" className="size-4" />
              ) : (
                <LinkIcon aria-hidden="true" className="size-4" />
              )
            }
            onClick={() => onLink(row)}
            aria-label={t(`linkRow.${row.linkOpen ? 'renewFor' : 'createFor'}`, { name })}
          />
          {row.linkOpen && <StatusBadge status="informational" label={t('linkRow.status')} />}
        </>
      )}
      {/* AIV-P1-281: a scheduled round takes more interviewers; one of several may be marked not taking part. */}
      {onPanel && row.status === 'scheduled' && (
        <IconButton
          label={t('panel.add')}
          icon={<UserPlus aria-hidden="true" className="size-4" />}
          onClick={() => onPanel(row, 'add')}
          aria-label={t('panel.addFor', { name })}
        />
      )}
      {onPanel && row.panel && (
        <IconButton
          label={t('panel.withdraw')}
          icon={<UserMinus aria-hidden="true" className="size-4" />}
          onClick={() => onPanel(row, 'withdraw')}
          aria-label={t('panel.withdrawFor', { interviewer, name })}
        />
      )}
    </>
  );
}

/** Its buttons and links, for the caller's wrapping row; `iconOnly` in the table (every table's actions, AIV-P1-530). */
export function RowAction({ row, iconOnly = false }: { row: InterviewRow; iconOnly?: boolean }) {
  const t = useTranslations('interviews');
  const { onSchedule, start, planNext } = use(RowActions);
  const action = row.early ? null : rowAction(row, onSchedule !== null);
  const name = row.candidate ?? t('unnamed');
  const starts = start && !row.early && startable(row, onSchedule !== null) && (
    <IconButton
      label={t('start')}
      icon={<Play aria-hidden="true" className="size-4" />}
      disabled={start.pending}
      onClick={() => start.onStart(row.id)}
      aria-label={t('startFor', { name })}
    />
  );
  // A link as words, or in the table as a named icon; `state` (a guide, an overdue scorecard) stays drawn beside it.
  // `href` is built from the interview id, which typed routes cannot check.
  const linked = (
    href: string,
    words: string,
    icon: ReactNode,
    { label, spoken, state = false }: { label?: string; spoken?: string; state?: boolean } = {},
  ) =>
    iconOnly ? (
      <>
        {state && <span className="whitespace-nowrap text-text-2">{words}</span>}
        <IconRowActions
          actions={[
            {
              id: 'open',
              label: label ?? words,
              name: spoken ?? label ?? words,
              icon,
              link: <Link href={href as Route}>{words}</Link>,
            },
          ]}
        />
      </>
    ) : (
      <Link
        href={href as Route}
        aria-label={spoken}
        className="inline-flex min-h-11 items-center font-bold whitespace-nowrap text-text underline underline-offset-2"
      >
        {words}
      </Link>
    );
  // The guide (AIV-P2-003) opens on the scorecard page, beside "Start interview".
  const guideLink =
    (action?.kind === 'guideReady' || action?.kind === 'guideFailed') &&
    linked(
      action.href,
      t(action.kind === 'guideReady' ? 'guideReady' : 'guideFailed'),
      <BookOpen aria-hidden="true" className="size-4" />,
      { spoken: t(action.kind === 'guideReady' ? 'guideReadyFor' : 'guideFailedFor', { name }), state: true },
    );
  if (starts || action?.kind === 'schedule')
    return (
      <>
        {action?.kind === 'schedule' && (
          <IconButton
            label={t('schedule.open')}
            icon={<CalendarPlus aria-hidden="true" className="size-4" />}
            onClick={() => onSchedule?.(row)}
            aria-label={t('schedule.openFor', { name })}
          />
        )}
        {starts}
        {guideLink}
        {/* AIV-P1-310: a booked interview that has not started can be moved. */}
        {onSchedule && row.status === 'scheduled' && (
          <IconButton
            label={t('schedule.move')}
            icon={<CalendarClock aria-hidden="true" className="size-4" />}
            onClick={() => onSchedule(row)}
            aria-label={t('schedule.moveFor', { name })}
          />
        )}
      </>
    );
  const { nextRound } = row;
  if (nextRound && planNext) {
    const round = nextRound.name ?? t('roundNumber', { n: nextRound.round });
    if (iconOnly)
      return (
        <IconButton
          label={t('planNext', { round })}
          aria-label={t('planNextFor', { round, name })}
          icon={<CalendarPlus aria-hidden="true" className="size-4" />}
          disabled={planNext.pending}
          onClick={() => planNext.onPlan(row.id)}
        />
      );
    return (
      // A card's one action keeps its words (AIV-P1-319).
      <Button
        disabled={planNext.pending}
        onClick={() => planNext.onPlan(row.id)}
        aria-label={t('planNextFor', { round, name })}
      >
        {t('planNext', { round })}
      </Button>
    );
  }
  if (!action) return null;
  if (action.kind === 'noGuide') return <span className="whitespace-nowrap text-text-2">{t('noGuide')}</span>;
  if (action.kind === 'guideReady' || action.kind === 'guideFailed') return guideLink;
  return action.kind === 'openScorecard'
    ? linked(action.href, t('openScorecard'), <ClipboardList aria-hidden="true" className="size-4" />, {
        ...(iconOnly && { spoken: t('calendar.queue.openFor', { name }) }),
      })
    : linked(
        action.href,
        t('scorecardDueFor', { days: action.days }),
        <ClipboardList aria-hidden="true" className="size-4" />,
        iconOnly ? { label: t('openScorecard'), spoken: t('calendar.queue.openFor', { name }), state: true } : {},
      );
}
