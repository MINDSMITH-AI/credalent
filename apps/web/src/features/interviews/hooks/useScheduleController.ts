import { useTimeZone } from '@credalent/i18n/react';
import { meetingUrlSchema } from '@credalent/interviews';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { copyText } from '@/features/members';
import type { CalendarView, PickedTime } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import type { InvitationDraft, InvitationError } from '../domain/invitation.ts';
import {
  scheduleProblem,
  zonedParts,
  zonedToUtc,
  type Clash,
  type InterviewerOption,
  type ScheduleError,
  type ScheduleView,
} from '../domain/schedule.ts';
import { sendInterviewInvitation } from '../services/interviewInvitation.ts';
import { createInterviewLink } from '../services/interviewLink.ts';
import { rescheduleInterview, scheduleInterview } from '../services/scheduleInterview.ts';

type Services = {
  scheduleInterview: typeof scheduleInterview;
  rescheduleInterview?: typeof rescheduleInterview;
  sendInterviewInvitation?: typeof sendInterviewInvitation;
  createInterviewLink?: typeof createInterviewLink;
  copyText?: typeof copyText;
};

/** The candidate's invitation, as the preview shows it. */
const draft = (of: InterviewRow, scheduledAt: string, interviewer: string): InvitationDraft => ({
  interviewId: of.id,
  candidate: of.candidate,
  job: of.job,
  round: of.round,
  roundName: of.roundName,
  interviewer,
  scheduledAt,
  competencies: of.competencies,
  meetingTool: of.meetingTool,
  moved: of.moved || (of.scheduledAt !== null && of.scheduledAt !== scheduledAt),
});

/**
 * The Schedule dialog on the Interviews page (AIV-P2-007): date and time in the viewer's time zone, the interviewer,
 * and Save, the only thing that writes. A refusal or clash keeps the dialog open with what was entered. Where email can
 * be sent (`canInvite`), a saved time turns the dialog into the candidate's invitation preview (AIV-P2-090): "Send
 * invitation" sends it, "Not now" closes with nothing sent. Where it cannot, the same preview offers "Create link"
 * (AIV-P1-307): the link and the invitation text are shown once, to copy and send by hand, and are kept in no storage and
 * dropped when the panel closes. Opened on an interview that has a time, it moves that time
 * (AIV-P1-310): the interviewers and the link stay, and have their own actions.
 */
export function useScheduleController(
  interviewers: InterviewerOption[],
  services: Services = { scheduleInterview },
  canInvite = false,
  onSaved?: CalendarView['onSaved'],
  canCopy = false,
): ScheduleView {
  const timeZone = useTimeZone();
  const [row, setRow] = useState<InterviewRow | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [interviewerUserId, setInterviewer] = useState('');
  const [panel, setPanel] = useState<string[]>([]);
  const [meetingUrl, setMeetingUrl] = useState('');
  const [error, setError] = useState<ScheduleError | null>(null);
  const [notOnJob, setNotOnJob] = useState<string | null>(null);
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [pending, run] = usePending();
  const [done, setDone] = useState<ScheduleView['done']>(null);
  const [invitation, setInvitation] = useState<InvitationDraft | null>(null);
  const [invitationError, setInvitationError] = useState<InvitationError | null>(null);
  const [created, setCreated] = useState<ScheduleView['created']>(null);
  const [copied, setCopied] = useState<ScheduleView['copied']>(null);
  const [savedFor, setSavedFor] = useState(1);
  // The first interviewer is never also on the panel.
  const others = panel.filter((id) => id !== interviewerUserId);
  const guests = new Set(interviewers.filter((option) => option.pending).map((option) => option.value));
  const interviewerCount = !row ? savedFor : row.scheduledAt ? (row.panel?.of ?? 1) : 1 + others.length;
  const [people, setPeople] = useState<InterviewRow[] | null>(null);
  const [jobId, setJobId] = useState('');
  const [picked, setPicked] = useState<PickedTime>();
  const [inviting, setInviting] = useState(false);
  const shut = () => {
    setRow(null);
    setInviting(false);
    setPeople(null);
  };
  const close = (outcome: ScheduleView['done']) => {
    setSavedFor(interviewerCount);
    shut();
    setInvitation(null);
    setCreated(null);
    setCopied(null);
    setDone(outcome);
  };
  const saved = inviting ? null : row?.scheduledAt ? 'moved' : 'scheduled';
  const fill = (opened: InterviewRow, at?: PickedTime) => {
    setRow(opened);
    // The hiring owner who said they will join (AIV-P1-282): on the panel, at the first time that suits them; the
    // recruiter confirms by scheduling. A time picked on the calendar wins.
    const join = opened.ownerJoin;
    const start = opened.scheduledAt ?? join?.times[0]?.start;
    const first = at ?? (start ? zonedParts(start, timeZone) : null);
    setDate(first?.date ?? '');
    setTime(first?.time ?? '');
    setInterviewer(opened.interviewerUserId);
    setPanel(join?.userId && join.userId !== opened.interviewerUserId ? [join.userId] : []);
    setMeetingUrl('');
    setError(null);
    setClashes([]);
    setDone(null);
    setInvitation(null);
    setInvitationError(null);
    setCreated(null);
    setCopied(null);
  };
  const edited =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setError(null);
      setClashes([]);
    };

  return {
    interviewers,
    row,
    onOpen(opened, at) {
      setPeople(null);
      fill(opened, at);
    },
    onPick(choices, at) {
      setPeople(choices);
      // One job among them is the job: preselected, nothing to choose (AIV-P1-717); several, the recruiter chooses first.
      setJobId(new Set(choices.map((choice) => choice.jobId)).size === 1 ? (choices[0]?.jobId ?? '') : '');
      setPicked(at);
      setDone(null);
      setRow(null);
    },
    onInvite(booked) {
      if (!booked.scheduledAt) return;
      setPeople(null);
      fill(booked);
      setInviting(true);
      const name = interviewers.find((o) => o.value === booked.interviewerUserId)?.label ?? booked.interviewer ?? '';
      setInvitation(draft(booked, booked.scheduledAt, name));
    },
    inviting,
    people,
    jobId,
    onJobChange(id) {
      setJobId(id);
      setRow(null);
    },
    onPersonChange(id) {
      const chosen = people?.find((each) => each.id === id);
      if (chosen) fill(chosen, picked);
      else setRow(null);
    },
    // Closing the preview is "Not now": the interview stays scheduled and nothing is sent or created.
    onClose: () => (invitation ? close(created ? 'linked' : saved) : shut()),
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
    error,
    notOnJob,
    clashes,
    interviewerCount,
    pending,
    async onSave(keepClash = false) {
      if (!row) return;
      const at = zonedToUtc(date, time, timeZone);
      const problem = scheduleProblem(at, interviewerUserId, new Date());
      if (problem || !at) {
        setError(problem ?? 'pastTime');
        return;
      }
      const link = meetingUrl.trim();
      // The server's own rule, so a refused link never leaves the browser.
      if (link && !meetingUrlSchema.safeParse(link).success) {
        setError('linkRefused');
        return;
      }
      await run(async () => {
        try {
          const slot = { interviewId: row.id, scheduledAt: at.toISOString(), keepClash };
          const result = row.scheduledAt
            ? await (services.rescheduleInterview ?? rescheduleInterview)({ ...slot, from: row.scheduledAt })
            : await services.scheduleInterview({
                ...slot,
                interviewerUserId,
                // A guest who has not accepted yet is added by their invitation, and joins the round when they accept.
                panel: others.filter((id) => !guests.has(id)),
                pendingGuests: others.filter((id) => guests.has(id)),
                ...(link && { meetingUrl: link }),
              });
          if (result.ok) {
            onSaved?.({ interviewId: row.id, scheduledAt: at.toISOString(), moved: row.scheduledAt !== null });
            // The action's revalidatePath brings the new time; no second refresh here.
            // Where email is off and no link can be copied either (no email key or public origin), nothing more is offered.
            if (!canInvite && !canCopy) close(saved);
            else
              setInvitation(
                draft(row, at.toISOString(), interviewers.find((o) => o.value === interviewerUserId)?.label ?? ''),
              );
          } else if (result.error === 'clash') setClashes(result.clashes);
          else {
            setError(result.error);
            setNotOnJob(result.interviewerUserId ?? null);
          }
        } catch {
          setError('failed');
        }
      });
    },
    done,
    canInvite,
    canCopy,
    invitation,
    invitationError,
    created,
    copied,
    async onCopy(what) {
      if (!created) return;
      const value = what === 'link' ? created.url : created.text;
      setCopied(
        await (services.copyText ?? copyText)(value).then(
          () => what,
          () => 'failed' as const,
        ),
      );
    },
    async onSendInvitation() {
      if (!invitation) return false;
      setInvitationError(null);
      if (!canInvite) {
        // "Create link" (AIV-P1-307): shown once, in this state only, and cleared when the panel closes.
        const made = await (services.createInterviewLink ?? createInterviewLink)({
          interviewId: invitation.interviewId,
          scheduledAt: invitation.scheduledAt,
        });
        if (!made.ok) {
          setInvitationError(made.error);
          return false;
        }
        setCreated({ url: made.url, text: made.text, name: invitation.candidate });
        return true;
      }
      const send = services.sendInterviewInvitation ?? sendInterviewInvitation;
      const result = await send({ interviewId: invitation.interviewId, scheduledAt: invitation.scheduledAt });
      if (result.ok) {
        close('sent');
        return true;
      }
      // A refusal is shown in the card, which is ready again at once.
      setInvitationError(result.error);
      return false;
    },
    onNotNow: () => close(saved),
  };
}
