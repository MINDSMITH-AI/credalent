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
//   and up to seven crowded the action column. Only the first is drawn in the row, the rest are in its menu.
// - a job's Interviews tab leaves the job's title off each row, which would repeat the page's own (AIV-P1-380); its
//   action column is the row's one icon button and a "More actions" menu for the rest (AIV-P1-694), and a row's guide and
//   link words sit in the Status column, so a row is one line; a phone gets the DataTable's cards;
// - "Huda Client will join · suits …" under the candidate (AIV-P1-282), from the shortlist link: not on the artboard.
import type { InterviewStatus } from '@credalent/interviews';
import type { Messages } from '@credalent/i18n';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  CheckIcon,
  Chip,
  ClockIcon,
  DataTable,
  FilterTabs,
  IconButton,
  Menu,
  Pager,
  RowActions as IconRowActions,
  StatusBadge,
  SuccessBanner,
  Toolbar,
  ValueBasis,
  type ChipTone,
  type DataTableColumn,
  type MenuItem,
} from '@credalent/ui';
import {
  BookOpen,
  CalendarClock,
  CalendarPlus,
  ClipboardList,
  Ellipsis,
  Link as LinkIcon,
  Mic,
  Play,
  RefreshCw,
  UserMinus,
  UserPlus,
  Video,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { createContext, use, useState, type ReactElement, type ReactNode } from 'react';
import {
  rowAction,
  startable,
  VIEWS,
  type InterviewRow,
  type InterviewView,
  type PanelView,
  type PlanNextView,
  type StartView,
} from '../domain/interviews.ts';
import { jobInterviewsPath } from '../domain/filters.ts';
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
      /** The open tab: a job's tab is one of `VIEWS`; the global page's is one of its `tabs` (AIV-P1-713). */
      view: string;
      onViewChange: (view: string) => void;
      rows: InterviewRow[];
      counts: Record<string, number>;
      /** The tabs drawn, in order; missing: Ongoing, Completed and, once there is one, Cancelled. */
      tabs?: readonly string[];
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

const clock = <ClockIcon />;
const microphone = <Mic aria-hidden="true" className="size-3.5 shrink-0" />;
const tick = <CheckIcon className="size-3.5 shrink-0" />;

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
  { id: 'job', cell: (row) => <JobCell row={row} /> },
  { id: 'round', cell: (row) => <RoundCell row={row} />, nowrap: true },
  { id: 'interviewer', cell: (row) => <InterviewerCell row={row} />, nowrap: true },
  { id: 'when', cell: (row) => <WhenCell row={row} />, nowrap: true },
  { id: 'status', cell: (row) => <StatusCell row={row} />, nowrap: true },
  { id: 'competencies', cell: (row) => <span className="text-meta text-text-2">{row.competencies.join(', ')}</span> },
  { id: 'action', cell: (row) => <ActionCell row={row} />, actions: true },
];

const PAGE = 10;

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
  toolbarEnd,
  tabs = true,
  showJob = true,
  onScheduleClosed,
  filters,
  emptyFiltered,
}: {
  view: InterviewsListView;
  empty?: ReactNode;
  /** The Interviews page's calendar (AIV-P1-311), which draws the tabs and table itself (`ListBody`) in List. */
  calendar?: ReactNode;
  /** The Toolbar's end: the calendar's view switch (AIV-P1-694). */
  toolbarEnd?: ReactNode;
  /** False while the calendar (not its List) is on show: the status tabs belong to the list only. */
  tabs?: boolean;
  showJob?: boolean;
  /** The global page's filters (AIV-P1-713), above the tabs. */
  filters?: ReactNode;
  /** In place of the table's empty text while filters hide every interview: says so and offers "Clear filters". */
  emptyFiltered?: ReactNode;
  onScheduleClosed?: ((event: Event) => void) | undefined;
  /** "Invite a guest interviewer" in the Schedule dialog (AIV-P1-281). */
  guest?: ReactNode;
  /** The same in the Add interviewer dialog (AIV-P1-486). */
  panelGuest?: ReactNode;
}) {
  const t = useTranslations('interviews');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  // The page of rows, in the browser; a change of tab starts again at the first (AIV-P1-694).
  const [paged, setPaged] = useState<{ view: string | null; page: number }>({ view: null, page: 0 });
  const ready = view.status === 'ready';
  const total = ready ? (view.counts.ongoing ?? 0) + (view.counts.completed ?? 0) + (view.counts.cancelled ?? 0) : 0;
  const schedule = ready ? view.schedule : null;
  const meetingLink = ready ? view.meetingLink : null;
  const panel = ready ? view.panel : null;
  if (ready && total === 0 && empty && !emptyFiltered) return empty;
  const shown = ready && tabs;
  const rows = ready ? view.rows : [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = ready && paged.view === view.view ? Math.min(paged.page, pages - 1) : 0;
  const toolbar = (shown || toolbarEnd) && (
    <Toolbar
      label={t('toolbar')}
      start={
        shown && (
          <FilterTabs
            bare
            label={t('viewsLabel')}
            // "Cancelled" only once there is one: an interviewer marked not taking part (AIV-P1-281).
            tabs={(view.tabs ?? VIEWS.filter((value) => value !== 'cancelled' || (view.counts.cancelled ?? 0) > 0)).map(
              (value) => ({
                value,
                label: t(`views.${value as InterviewView}`),
                count: view.counts[value] ?? 0,
              }),
            )}
            value={view.view}
            onValueChange={view.onViewChange}
          />
        )
      }
      end={toolbarEnd}
    />
  );
  const list = (
    <div className="flex flex-col gap-6">
      <DataTable
        caption={t('caption')}
        columns={cells
          .filter((column) => showJob || column.id !== 'job')
          .map((column) => ({ ...column, header: t(`columns.${column.id}`) }))}
        stackBelow={{
          title: 'candidate',
          action: 'action',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={rows.slice(page * PAGE, (page + 1) * PAGE)}
        getRowId={(row) => row.id}
        emptyMessage={
          emptyFiltered ??
          (total === 0 ? t('empty') : t(ready && view.view === 'completed' ? 'emptyCompleted' : 'emptyOngoing'))
        }
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
        footer={
          ready &&
          rows.length > PAGE && (
            <Pager
              page={page}
              pages={pages}
              onPage={(to) => setPaged({ view: view.view, page: to })}
              summary={tp('summary', {
                from: page * PAGE + 1,
                to: Math.min(rows.length, (page + 1) * PAGE),
                total: rows.length,
              })}
              label={t('pages')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page: page + 1, pages })}
            />
          )
        }
      />
      {ready && (view.counts.completed ?? 0) > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
          {t(showJob ? 'summary' : 'summaryJob', {
            count: view.counts.completed ?? 0,
            people: view.people,
            jobs: view.jobs,
          })}
          <ValueBasis basis="observed" label={t('observed')} />
        </p>
      )}
    </div>
  );
  return (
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
        {meetingLink && <SuccessBanner>{meetingLink.done && t(`meetingLink.done.${meetingLink.done}`)}</SuccessBanner>}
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
        {filters}
        {toolbar}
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
  );
}

function CandidateCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const timeZone = useTimeZone();
  const join = row.ownerJoin;
  return (
    <>
      <span className="font-bold">{row.candidate ?? t('unnamed')}</span>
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

/** The job's title, a link to its workspace (AIV-P1-713); the column is left out on a job's own tab. */
function JobCell({ row }: { row: InterviewRow }) {
  return (
    <Link href={jobInterviewsPath(row.jobId) as Route} className="text-action-text underline">
      {row.job}
    </Link>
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

/** The words that go with the status: a guide's state, or how overdue a scorecard is (AIV-P1-694, once beside the action). */
function statusWords(row: InterviewRow, t: ReturnType<typeof useTranslations<'interviews'>>) {
  if (row.early) return null;
  if (row.status === 'scorecard_due') return t('scorecardDueFor', { days: row.dueDays ?? 0 });
  if (row.status !== 'scheduled') return null;
  return t(row.guide === 'failed' ? 'guideFailed' : row.guide ? 'guideReady' : 'noGuide');
}

function StatusCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const { onLink } = use(RowActions);
  const { status, today, withdrawn, early } = row;
  const words = statusWords(row, t);
  return (
    <span className="flex items-center gap-2">
      <Chip
        {...statuses[status]}
        {...(status === 'scheduled' && today && !early && { tone: 'warn' })}
        className="whitespace-nowrap"
      >
        {/* Their part, not the candidate's interview, was called off (AIV-P1-281). */}
        {withdrawn ? t('panel.withdraw') : t(`status.${early ? 'early' : status}`)}
      </Chip>
      {words && <span className="text-meta whitespace-nowrap text-text-2">{words}</span>}
      {onLink && status === 'scheduled' && row.linkOpen && (
        <StatusBadge status="informational" label={t('linkRow.status')} />
      )}
    </span>
  );
}

type RowActionLink = ReactElement<{ className?: string; 'aria-label'?: string; children?: ReactNode }>;
const icon = (Icon: typeof Play) => <Icon aria-hidden="true" className="size-4" />;
// `href` is built from the interview id, which typed routes cannot check.
const link = (href: string, words: string) => <Link href={href as Route}>{words}</Link>;
type Item = MenuItem & { onSelect?: () => void };

/**
 * A row's actions in the order of their weight: the first is the row's own icon button, the rest sit in its "More
 * actions" menu (AIV-P1-694). Schedule, start, the scorecard or the next round first; then the guide, moving the time,
 * the meeting link, the page link and the interviewers.
 */
function useRowItems(row: InterviewRow): Item[] {
  const t = useTranslations('interviews');
  const { onSchedule, start, planNext, onMeetingLink, onPanel, onLink } = use(RowActions);
  const name = row.candidate ?? t('unnamed');
  const action = row.early ? null : rowAction(row, onSchedule !== null);
  const items: Item[] = [];
  if (action?.kind === 'schedule') {
    items.push({
      id: 'schedule',
      label: t('schedule.open'),
      name: t('schedule.openFor', { name }),
      icon: icon(CalendarPlus),
      onSelect: () => onSchedule?.(row),
    });
  }
  if (start && !row.early && startable(row, onSchedule !== null)) {
    items.push({
      id: 'start',
      label: t('start'),
      name: t('startFor', { name }),
      icon: icon(Play),
      disabled: start.pending,
      onSelect: () => start.onStart(row.id, row.from),
    });
  }
  if (items.length === 0 && row.nextRound && planNext) {
    const round = row.nextRound.name ?? t('roundNumber', { n: row.nextRound.round });
    items.push({
      id: 'plan',
      label: t('planNext', { round }),
      name: t('planNextFor', { round, name }),
      icon: icon(CalendarPlus),
      disabled: planNext.pending,
      onSelect: () => planNext.onPlan(row.id),
    });
  } else if (items.length === 0 && (action?.kind === 'openScorecard' || action?.kind === 'scorecardDue')) {
    items.push({
      id: 'open',
      label: t('openScorecard'),
      name: t('calendar.queue.openFor', { name }),
      icon: icon(ClipboardList),
      link: link(action.href, t('openScorecard')),
    });
  }
  // The guide (AIV-P2-003) opens on the scorecard page.
  if (action?.kind === 'guideReady' || action?.kind === 'guideFailed') {
    const ready = action.kind === 'guideReady';
    items.push({
      id: 'guide',
      label: t(ready ? 'guideReady' : 'guideFailed'),
      name: t(ready ? 'guideReadyFor' : 'guideFailedFor', { name }),
      icon: icon(BookOpen),
      link: link(action.href, t(ready ? 'guideReady' : 'guideFailed')),
    });
  }
  // AIV-P1-310: a booked interview that has not started can be moved.
  if (onSchedule && row.status === 'scheduled' && !row.early) {
    items.push({
      id: 'move',
      label: t('schedule.move'),
      name: t('schedule.moveFor', { name }),
      icon: icon(CalendarClock),
      onSelect: () => onSchedule(row),
    });
  }
  // Scored before its time: nothing is left to do on it (AIV-P1-487).
  if (row.status === 'completed' || row.status === 'cancelled' || row.early) return items;
  if (onMeetingLink) {
    const verb = row.meetingUrl ? 'change' : 'add';
    items.push({
      id: 'meeting',
      label: t(`meetingLink.${verb}`),
      name: t(`meetingLink.${verb}For`, { name }),
      icon: icon(Video),
      onSelect: () => onMeetingLink(row),
    });
  }
  // AIV-P1-307: where Credalent sends no email, a booked interview's page link is made and copied by hand.
  if (onLink && row.status === 'scheduled') {
    items.push({
      id: 'link',
      label: t(`linkRow.${row.linkOpen ? 'renew' : 'create'}`),
      name: t(`linkRow.${row.linkOpen ? 'renewFor' : 'createFor'}`, { name }),
      icon: icon(row.linkOpen ? RefreshCw : LinkIcon),
      onSelect: () => onLink(row),
    });
  }
  // AIV-P1-281: a scheduled round takes more interviewers; one of several may be marked not taking part.
  const interviewer = row.interviewer ?? t('you');
  if (onPanel && row.status === 'scheduled')
    items.push({
      id: 'add',
      label: t('panel.add'),
      name: t('panel.addFor', { name }),
      icon: icon(UserPlus),
      onSelect: () => onPanel(row, 'add'),
    });
  if (onPanel && row.panel)
    items.push({
      id: 'withdraw',
      label: t('panel.withdraw'),
      name: t('panel.withdrawFor', { interviewer, name }),
      icon: icon(UserMinus),
      onSelect: () => onPanel(row, 'withdraw'),
    });
  // AIV-P1-E19: a guest who has not accepted is taken off the round, as a row action beside "Not taking part".
  if (onPanel)
    for (const { invitationId, name: guest } of row.guestsWaiting ?? [])
      items.push({
        id: `remove-${invitationId}`,
        label: t('panel.removeGuest', { name: guest }),
        name: t('panel.removeGuest', { name: guest }),
        icon: icon(UserMinus),
        onSelect: () => onPanel(row, 'removeGuest', { invitationId, name: guest }),
      });
  return items;
}

/** The table's action cell: the row's main action as an icon button, the others in "More actions" (AIV-P1-694). */
function ActionCell({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const [main, ...more] = useRowItems(row);
  if (!main) return null;
  return (
    <div className="flex items-center justify-end gap-1">
      {main.link ? (
        <IconRowActions
          actions={[
            {
              id: main.id,
              label: main.label,
              name: main.name ?? main.label,
              icon: main.icon,
              link: main.link as RowActionLink,
            },
          ]}
        />
      ) : (
        <IconButton
          label={main.label}
          aria-label={main.name}
          icon={main.icon}
          disabled={main.disabled}
          onClick={main.onSelect}
        />
      )}
      {more.length > 0 && (
        <Menu
          trigger={
            <IconButton
              label={t('moreActions')}
              aria-label={t('moreActionsFor', { name: row.candidate ?? t('unnamed') })}
              icon={<Ellipsis aria-hidden="true" className="size-4" />}
            />
          }
          items={more}
        />
      )}
    </div>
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
          onClick={() => start.onStart(row.id, row.from)}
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
      {onPanel &&
        row.guestsWaiting?.map(({ invitationId, name: guest }) => (
          <IconButton
            key={invitationId}
            label={t('panel.removeGuest', { name: guest })}
            icon={<UserMinus aria-hidden="true" className="size-4" />}
            onClick={() => onPanel(row, 'removeGuest', { invitationId, name: guest })}
            aria-label={t('panel.removeGuest', { name: guest })}
          />
        ))}
    </>
  );
}

// `href` is built from the interview id, which typed routes cannot check.
const linked = (href: string, words: string, spoken?: string) => (
  <Link
    href={href as Route}
    aria-label={spoken}
    className="inline-flex min-h-11 items-center font-bold whitespace-nowrap text-text underline underline-offset-2"
  >
    {words}
  </Link>
);

/** A row's one action as words, for a card outside the table (To schedule). */
export function RowAction({ row }: { row: InterviewRow }) {
  const t = useTranslations('interviews');
  const { onSchedule, start, planNext } = use(RowActions);
  const action = row.early ? null : rowAction(row, onSchedule !== null);
  const name = row.candidate ?? t('unnamed');
  const starts = start && !row.early && startable(row, onSchedule !== null) && (
    <IconButton
      label={t('start')}
      icon={<Play aria-hidden="true" className="size-4" />}
      disabled={start.pending}
      onClick={() => start.onStart(row.id, row.from)}
      aria-label={t('startFor', { name })}
    />
  );
  // The guide (AIV-P2-003) opens on the scorecard page, beside "Start interview".
  const guideLink =
    (action?.kind === 'guideReady' || action?.kind === 'guideFailed') &&
    linked(
      action.href,
      t(action.kind === 'guideReady' ? 'guideReady' : 'guideFailed'),
      t(action.kind === 'guideReady' ? 'guideReadyFor' : 'guideFailedFor', { name }),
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
    ? linked(action.href, t('openScorecard'))
    : linked(action.href, t('scorecardDueFor', { days: action.days }));
}
