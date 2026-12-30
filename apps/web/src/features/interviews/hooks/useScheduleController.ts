import { useTimeZone } from '@credalent/i18n/react';
import { meetingUrlSchema } from '@credalent/interviews';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { CalendarView, PickedTime } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import {
  openingTime,
  scheduleProblem,
  zonedToUtc,
  type Clash,
  type InterviewerOption,
  type ScheduleError,
  type ScheduleView,
  type TeamsProblem,
} from '../domain/schedule.ts';
import { rescheduleInterview, scheduleInterview } from '../services/scheduleInterview.ts';
import { invitationDraft, useInvitationStep, type InvitationServices } from './useInvitationStep.ts';
import { useSlotPicker } from './useSlotPicker.ts';

type Services = InvitationServices & {
  scheduleInterview: typeof scheduleInterview;
  rescheduleInterview?: typeof rescheduleInterview;
};

/**
 * The Schedule dialog on the Interviews page (AIV-P2-007): date and time in the viewer's time zone, the interviewer,
 * and Save, the only thing that writes. A refusal or clash keeps the dialog open with what was entered. Where email can
 * be sent (`canInvite`) or a link copied, a saved time turns the dialog into the candidate's invitation preview
 * (`useInvitationStep`). Opened on an interview that has a time, it moves that time (AIV-P1-310): the interviewers and
 * the link stay, and have their own actions.
 */
export function useScheduleController(
  interviewers: InterviewerOption[],
  services: Services = { scheduleInterview },
  canInvite = false,
  onSaved?: CalendarView['onSaved'],
  canCopy = false,
  createsTeams = false,
): ScheduleView {
  const timeZone = useTimeZone();
  const [row, setRow] = useState<InterviewRow | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [interviewerUserId, setInterviewer] = useState('');
  const [panel, setPanel] = useState<string[]>([]);
  const [meetingUrl, setMeetingUrl] = useState('');
  const [create, setCreate] = useState(true);
  const [teamsProblem, setTeamsProblem] = useState<TeamsProblem | null>(null);
  const [error, setError] = useState<ScheduleError | null>(null);
  const [notOnJob, setNotOnJob] = useState<string | null>(null);
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [pending, run] = usePending();
  const [done, setDone] = useState<ScheduleView['done']>(null);
  const invite = useInvitationStep(services, canInvite);
  const [savedFor, setSavedFor] = useState(1);
  // The first interviewer is never also on the panel.
  const others = panel.filter((id) => id !== interviewerUserId);
  const guests = new Set(interviewers.filter((option) => option.pending).map((option) => option.value));
  const interviewerCount = !row ? savedFor : row.scheduledAt ? (row.panel?.of ?? 1) : 1 + others.length;
  const picker = useSlotPicker();
  const nameOf = (id: string) => interviewers.find((o) => o.value === id)?.label;
  const [inviting, setInviting] = useState(false);
  const shut = () => {
    setRow(null);
    setInviting(false);
    picker.clear();
  };
  const close = (outcome: ScheduleView['done']) => {
    setSavedFor(interviewerCount);
    shut();
    invite.reset();
    setDone(outcome);
  };
  const saved = inviting ? null : row?.scheduledAt ? 'moved' : 'scheduled';
  const fill = (opened: InterviewRow, at?: PickedTime) => {
    setRow(opened);
    // A hiring owner who said they will join (AIV-P1-282) starts on the panel.
    const join = opened.ownerJoin;
    const first = openingTime(opened, at, timeZone);
    setDate(first?.date ?? '');
    setTime(first?.time ?? '');
    setInterviewer(opened.interviewerUserId);
    setPanel(join?.userId && join.userId !== opened.interviewerUserId ? [join.userId] : []);
    setMeetingUrl('');
    setCreate(true);
    setTeamsProblem(null);
    refuse(null);
    setDone(null);
    invite.reset();
  };
  // Only a video round being given its time, by a member whose Teams is connected; a pasted link takes its place.
  const createMeeting =
    createsTeams && row?.roundFormat === 'video_call' && !row.scheduledAt && !meetingUrl.trim() ? create : null;
  // One message at a time (AIV-P1-313): a refusal takes the place of the clash warning, and a warning of a refusal.
  const refuse = (reason: ScheduleError | null, warned: Clash[] = []) => {
    setError(reason);
    setClashes(warned);
  };
  const edited =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      refuse(null);
    };

  return {
    interviewers,
    row,
    onOpen(opened, at) {
      picker.clear();
      fill(opened, at);
    },
    onPick(choices, at) {
      picker.pick(choices, at);
      setDone(null);
      setRow(null);
    },
    onInvite(booked) {
      if (!booked.scheduledAt) return;
      picker.clear();
      fill(booked);
      setInviting(true);
      const name = nameOf(booked.interviewerUserId) ?? booked.interviewer ?? '';
      invite.show(invitationDraft(booked, booked.scheduledAt, name));
    },
    inviting,
    people: picker.people,
    jobId: picker.jobId,
    onJobChange(id) {
      picker.onJobChange(id);
      setRow(null);
    },
    onPersonChange(id) {
      const chosen = picker.people?.find((each) => each.id === id);
      if (chosen) fill(chosen, picker.picked);
      else setRow(null);
    },
    // Closing the preview is "Not now": the interview stays scheduled and nothing is sent or created.
    onClose: () => (invite.invitation ? close(invite.created ? 'linked' : saved) : shut()),
    date,
    onDateChange: edited(setDate),
    time,
    onTimeChange: edited(setTime),
    timeZone,
    interviewerUserId,
    onInterviewerChange: edited(setInterviewer),
    panel,
    onPanelToggle: edited((userId: string) =>
      setPanel((now) => (now.includes(userId) ? now.filter((id) => id !== userId) : [...now, userId])),
    ),
    meetingUrl,
    onMeetingUrlChange: edited(setMeetingUrl),
    createMeeting,
    onCreateMeetingChange: edited(setCreate),
    teamsProblem,
    error,
    notOnJob,
    clashes,
    interviewerCount,
    pending,
    async onSave(keep = false) {
      if (!row) return;
      const at = zonedToUtc(date, time, timeZone);
      const link = meetingUrl.trim();
      // The link is checked by the server's own rule, so a refused one never leaves the browser.
      const problem =
        scheduleProblem(at, interviewerUserId, new Date()) ??
        (link && !meetingUrlSchema.safeParse(link).success ? 'linkRefused' : null);
      if (problem || !at) return refuse(problem ?? 'pastTime');
      await run(async () => {
        try {
          const slot = { interviewId: row.id, scheduledAt: at.toISOString(), keepClashes: keep ? clashes : [] };
          const result = row.scheduledAt
            ? await (services.rescheduleInterview ?? rescheduleInterview)({ ...slot, from: row.scheduledAt })
            : await services.scheduleInterview({
                ...slot,
                interviewerUserId,
                // A guest who has not accepted yet is added by their invitation, and joins the round when they accept.
                panel: others.filter((id) => !guests.has(id)),
                pendingGuests: others.filter((id) => guests.has(id)),
                ...(link && { meetingUrl: link }),
                ...(createMeeting && { createMeeting }),
              });
          if (result.ok) {
            setTeamsProblem(result.teams ?? null);
            onSaved?.({ interviewId: row.id, scheduledAt: at.toISOString(), moved: row.scheduledAt !== null });
            // The action's revalidatePath brings the new time; no second refresh here.
            // Where email is off and no link can be copied either (no email key or public origin), nothing more is offered.
            if (!canInvite && !canCopy) close(saved);
            else invite.show(invitationDraft(row, at.toISOString(), nameOf(interviewerUserId) ?? ''));
          } else if (result.error === 'clash') refuse(null, result.clashes);
          else {
            refuse(result.error);
            setNotOnJob(result.interviewerUserId ?? null);
          }
        } catch {
          refuse('failed');
        }
      });
    },
    done,
    canInvite,
    canCopy,
    invitation: invite.invitation,
    invitationError: invite.error,
    stored: invite.stored,
    created: invite.created,
    copied: invite.copied,
    onCopy: invite.onCopy,
    async onSendInvitation() {
      const outcome = await invite.send();
      if (outcome === 'sent') close('sent');
      return outcome !== false;
    },
    onNotNow: () => close(saved),
  };
}
