'use client';

import { PlusIcon } from '@/features/interviews/components/CalendarIcons.tsx';
import { CalendarSection, ShowControl } from '@/features/interviews/components/CalendarSection.tsx';
import { InterviewFilters, NoMatch } from '@/features/interviews/components/InterviewFilters.tsx';
import { InterviewsList } from '@/features/interviews/components/InterviewsList.tsx';
import { TimeOfferActions, TimeOfferDialog, WithdrawTimesDialog } from '@/features/interviews/components/TimeOffer.tsx';
import { atNow } from '@/features/interviews/domain/calendar.ts';
import {
  applyFilters,
  filterOptions,
  firstTab,
  knownFilters,
  splitTabs,
} from '@/features/interviews/domain/filters.ts';
import {
  inListOrder,
  stampRow,
  type InterviewRow,
  type InterviewsData,
} from '@/features/interviews/domain/interviews.ts';
import { useInterviewFiltersController } from '@/features/interviews/hooks/useInterviewFiltersController.ts';
import { useInterviewCalendarController } from '@/features/interviews/hooks/useInterviewCalendarController.ts';
import { useInterviewsController } from '@/features/interviews/hooks/useInterviewsController.ts';
import { useMeetingLinkController } from '@/features/interviews/hooks/useMeetingLinkController.ts';
import { useOriginToken } from '@/features/interviews/hooks/useOriginToken.ts';
import { useNow } from '@/features/interviews/hooks/useNow.ts';
import { usePanelController } from '@/features/interviews/hooks/usePanelController.ts';
import { usePlanNextController } from '@/features/interviews/hooks/usePlanNextController.ts';
import { useReminderController } from '@/features/interviews/hooks/useReminderController.ts';
import { useScheduleController } from '@/features/interviews/hooks/useScheduleController.ts';
import { useStartController } from '@/features/interviews/hooks/useStartController.ts';
import { useTimeOfferController } from '@/features/interviews/hooks/useTimeOfferController.ts';
import { SELECTED_ID } from '@/features/interviews/services/calendarPage.ts';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import { Agent, Button, FormFooter, LockedButton, Note, PageHeader } from '@credalent/ui';
import type { ReactNode } from 'react';
import { useAskAssistant } from '@/features/assistant';
import { InviteOwnerDialog, useInviteOwnerController } from '@/features/members';

// The note is there when the page opens, so it takes the focus to be read out. Outside the component, so it runs once.
const focusOnArrival = (note: HTMLElement | null) => note?.focus();

/** `empty` stands in for the table while there is no interview at all (a job's Interviews tab, AIV-P1-165 §12). */
export function InterviewsClient({
  empty,
  withCalendar,
  calendarLocked = false,
  jobGone = false,
  showJob,
  ...read
}: InterviewsData & {
  empty?: ReactNode;
  withCalendar?: boolean;
  showJob?: boolean;
  /** The plan has no calendar view (AIV-P5-070): the list only, with the calendar shown locked. */
  calendarLocked?: boolean;
  /** A scorecard closed to here because its job is no longer the member's (AIV-P1-710): says so, naming no job. */
  jobGone?: boolean;
}) {
  const timeZone = useTimeZone();
  const clock = useNow(read.now);
  // Each row's scorecard link carries where this page is, so the scorecard returns here (AIV-P1-710).
  const from = useOriginToken();
  const stamp = <R extends InterviewRow>(rows: R[]) => (from ? rows.map((row) => stampRow(row, from)) : rows);
  const all = {
    ...read,
    ongoing: inListOrder(atNow(stamp(read.ongoing), clock.now, timeZone)),
    completed: stamp(read.completed),
    cancelled: stamp(read.cancelled),
  };
  // The global page's tab and filters (AIV-P1-713); the calendar and the list both show only what they let through.
  // A job's own tab shares the list and its tabs (Today folded into Upcoming) but has no job filter.
  const scope = withCalendar ? 'all' : 'job';
  const typed = useInterviewFiltersController(scope);
  const options = filterOptions([...all.ongoing, ...all.completed, ...all.cancelled]);
  // A job id that is not one of the member's own is dropped, so a made-up id shows nothing about any job.
  const filter = { ...typed, filters: knownFilters(typed.filters, options.jobs) };
  const data = {
    ...all,
    ongoing: applyFilters(all.ongoing, filter.filters, filter.search),
    completed: applyFilters(all.completed, filter.filters, filter.search),
    cancelled: applyFilters(all.cancelled, filter.filters, filter.search),
  };
  // The calendar shows the list's own rows, so it shows no more than the list (AIV-P1-305).
  const calendar = useInterviewCalendarController(
    [...data.ongoing, ...data.completed, ...data.cancelled],
    clock,
    read.workWeek,
    read.viewerId,
  );
  const schedule = useScheduleController(
    data.interviewers ?? [],
    undefined,
    data.canInvite,
    calendar.onSaved,
    data.canCopy,
    data.createsTeams,
  );
  const start = useStartController();
  const planNext = usePlanNextController();
  const meetingLink = useMeetingLinkController();
  const panel = usePanelController(data.interviewers ?? []);
  // The candidate picks a time, and the scorecard reminder (AIV-P1-312): on the calendar page only.
  const offer = useTimeOfferController(data.interviewers ?? [], data.timeOffers);
  const reminder = useReminderController(data, clock.now);
  const t = useTranslations();
  // Null for members who may not ask: no assistant strip then (AIV-P1-514).
  const ask = useAskAssistant();
  // A guest interviewer is invited as a job-scoped interviewer who signs in (owner's option (b), AIV-P1-281).
  const guest = useInviteOwnerController(schedule.row?.jobId ?? '', t('members.owner.guestReason'), 'interviewer');
  const panelGuest = useInviteOwnerController(panel.row?.jobId ?? '', t('members.owner.guestReason'), 'interviewer');
  const canSchedule = data.interviewers && schedule;
  const toSchedule = calendar.untimed.filter((row) => row.status === 'to_schedule');
  const counts = {
    week: calendar.weekIsThis
      ? t('interviews.calendar.thisWeek')
      : t('interviews.calendar.weekOf', { first: new Date(`${calendar.weekFirst}T12:00:00Z`) }),
    interviews: calendar.thisWeek,
    // AIV-P1-489: the sidebar's rule (`scorecardDue`), and the rows "Waiting on you" lists.
    due: calendar.waiting.length,
    people: new Set(toSchedule.map((row) => row.candidateId)).size,
  };
  return (
    <TimeOfferActions value={{ offer: data.interviewers && offer, reminder }}>
      {withCalendar && (
        <PageHeader
          title={t('shell.nav.interviews')}
          description={t(`interviews.calendar.${canSchedule ? 'summaryPeople' : 'summary'}`, counts)}
        />
      )}
      <div className="flex flex-col gap-6">
        {jobGone && (
          <Note tone="warn" lead={t('scorecard.originGone')} tabIndex={-1} ref={focusOnArrival}>
            {t('scorecard.lastChangesLost')}
          </Note>
        )}
        <WithdrawTimesDialog view={offer.withdraw} />
        {/* The assistant strip (R-Interviews.dc.html), for who may ask. */}
        {withCalendar && ask && (
          <Agent
            prompt={t('interviews.agent.ask')}
            suggestions={[{ id: 'ready', label: t('interviews.agent.scheduleReady') }]}
            onSelect={() => ask(t('interviews.agent.scheduleReady'))}
            actions={[
              t('mcp.titles.list_interviews_to_schedule'),
              t('mcp.titles.schedule_interview'),
              t('mcp.titles.send_interview_invitation'),
            ]}
            confirmNote={t('mcp.confirm.nothingChanges')}
          />
        )}
        <InterviewsList
          view={{
            ...useInterviewsController(data, {
              scope,
              tab: filter.tab,
              defaultTab: firstTab(splitTabs(all, scope), scope),
              onTab: filter.onTab,
            }),
            schedule: canSchedule,
            // Who may schedule may set the link (AIV-P1-197); the interviews module decides again.
            meetingLink: data.interviewers && meetingLink,
            // Adding an interviewer or marking one not taking part (AIV-P1-281): who may schedule.
            panel: data.interviewers && panel,
            start,
            planNext,
          }}
          empty={empty}
          filters={<InterviewFilters view={filter} options={options} showJob={withCalendar === true} />}
          {...(filter.active && { emptyFiltered: <NoMatch onClear={filter.onClear} /> })}
          {...(showJob === false && { showJob })}
          {...(withCalendar &&
            calendarLocked && {
              toolbarEnd: (
                <LockedButton reason={t('featureLock.reason')}>{t('interviews.calendar.title')}</LockedButton>
              ),
            })}
          {...(withCalendar &&
            !calendarLocked && {
              toolbarEnd: <ShowControl view={calendar} />,
              tabs: calendar.show === 'list',
              onScheduleClosed: calendar.onDialogClosed,
              calendar: <CalendarSection view={calendar} schedule={canSchedule} selectedId={SELECTED_ID} />,
            })}
          panelGuest={
            panel.row && (
              <InviteOwnerDialog
                guest
                view={panelGuest}
                jobTitle={panel.row.job}
                outbound={data.canInvite}
                trigger={
                  <Button type="button" variant="secondary" className="self-start">
                    {t('members.owner.guestTitle')}
                  </Button>
                }
              />
            )
          }
          guest={
            schedule.row && (
              <InviteOwnerDialog
                guest
                view={guest}
                jobTitle={schedule.row.job}
                outbound={data.canInvite}
                trigger={
                  <Button type="button" variant="secondary" className="self-start">
                    {t('members.owner.guestTitle')}
                  </Button>
                }
              />
            )
          }
        />
      </div>
      {/* "Schedule" in the page's bottom bar (AIV-P1-765): the all-jobs page only. */}
      {withCalendar && canSchedule && (
        <FormFooter
          main={
            <Button
              variant="primary"
              onClick={() => schedule.onPick(all.ongoing.filter((row) => row.status === 'to_schedule'))}
            >
              <PlusIcon />
              {t('interviews.calendar.schedule')}
            </Button>
          }
        />
      )}
      <TimeOfferDialog view={offer} />
    </TimeOfferActions>
  );
}
