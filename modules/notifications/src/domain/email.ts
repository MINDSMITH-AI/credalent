import type { Accent } from '@credalent/workspaces';
import { z } from 'zod';
import { SUBJECT_NAMES } from './inbox.ts';

// Pure rules of the notifications module (AIV-P0-017): which templates exist, what data each needs, and the send log's
// states. No I/O here.

/**
 * The signed "Ask us to delete your data" link every candidate email carries (AIV-P2-090, AGENTS.md 1.9):
 * `<origin>/l/delete/<token>`, an opaque signed token only. http only for a local or end-to-end origin.
 */
const deleteUrl = z.url({ protocol: /^https?$/ });

/** The evidence request a recruiter confirmed (EEvidence artboard). Every field is shown to the candidate only. */
export const evidenceRequestData = z.strictObject({
  jobTitle: z.string().min(1),
  /** The message exactly as the recruiter confirmed it in the preview (AIV-P1-039): the candidate sees only this. */
  message: z.string().trim().min(1).max(5000),
  /** The candidate's upload page: an opaque token only (AGENTS.md 1.2). http only for a local or end-to-end origin. */
  link: z.url({ protocol: /^https?$/ }),
  deleteUrl,
});
export type EvidenceRequestData = z.infer<typeof evidenceRequestData>;

/**
 * An automatic reminder of an evidence request (EEvRemind artboard, AIV-P1-040): the request's own data, when it was
 * sent, and whether it is the last reminder. Rendered with the request, while its link is at hand (only its hash is
 * stored), and queued later by `queueReminder`.
 */
export const evidenceRequestReminderData = evidenceRequestData.extend({ sentAt: z.date(), last: z.boolean() });
export type EvidenceRequestReminderData = z.infer<typeof evidenceRequestReminderData>;

/**
 * The recruiter an email is sent for: named in it, and its replies go to their work email. An email no person sends has
 * a null `email` (`credalentSender`): it has no reply-to and says replies are not read.
 */
export const senderSchema = z.strictObject({
  name: z.string().min(1),
  /** "Questions? Reply to this email and it goes to {shortName}." */
  shortName: z.string().min(1),
  email: z.email().nullable(),
  workspace: z.string().min(1),
});
export type Sender = z.infer<typeof senderSchema>;

/**
 * How the sending workspace brands its email (AIV-P2-078, ADR-016): its name, its accent token's name and its logo's
 * hosted address, a signed token only (null: its initials). Read in that workspace's own transaction, never another's.
 */
export type EmailBranding = {
  name: string;
  accent: Accent;
  /** The agency's own colour, `#RRGGBB` (ADR-016 point 8); null keeps the named accent. */
  brandColor?: string | null;
  logoUrl: string | null;
};

/**
 * Credalent's own emails, which keep its logo and no workspace brands (ADR-016 point 3), so no branding is read for
 * them: the application receipt names no workspace (AIV-P3-009), and an operator's decision on a workspace is
 * Credalent's (AIV-P2-039).
 */
export const CREDALENT_OWN: ReadonlySet<TemplateName> = new Set<TemplateName>([
  'application-received',
  'workspace-approved',
  'workspace-rejected',
  'link-code',
  'role-family-request',
  'listing-moderated',
  'needs-you',
  'question-answered',
  'plus-payment-failed',
  'privacy-check',
  'privacy-done',
  'support-access-request',
  'operator-invitation',
  'operator-role-changed',
  'operator-waiting',
  'operator-summary',
  'invoice',
  'sign-in-help',
  'owner-change',
  'owner-change-stopped',
  'places-given',
]);

/**
 * The candidate's own "Send application", confirmed (EApplied artboard, AIV-P3-009). The job and its public descriptor
 * only: no score, and no workspace, client or recruiter, whom the listing may not name.
 */
export const applicationReceivedData = z.strictObject({
  jobTitle: z.string().min(1),
  descriptor: z.string().min(1),
  /** The rubric's competency count in words ("six"). */
  competencies: z.string().min(1),
  receivedAt: z.date(),
  /** My applications. http only for a local or end-to-end origin. */
  link: z.url({ protocol: /^https?$/ }),
  deleteUrl,
});
export type ApplicationReceivedData = z.infer<typeof applicationReceivedData>;

/** Credalent itself, for an email no recruiter sends; the footer names `descriptor` where a workspace's name would be. */
export const credalentSender = (descriptor: string): Sender => ({
  name: 'Credalent',
  shortName: 'Credalent',
  email: null,
  workspace: descriptor,
});

/** An invitation to join a workspace (EInvite and ERoles artboards, AIV-P1-003). Sent to a member, never a candidate. */
export const memberInvitationData = z.strictObject({
  role: z.enum(['admin', 'recruiter', 'hiring_owner', 'interviewer']),
  /** Hiring owners and interviewers: the jobs they are invited to, already named; null for the whole workspace. */
  scope: z.string().min(1).nullable(),
  expiresAt: z.date(),
  /** The accept page: an opaque workspace id and a random token in the query string only (AGENTS.md 1.2). http only
   * for a local or end-to-end origin; deployed origins are https (AUTH_URL). */
  link: z.url({ protocol: /^https?$/ }),
  /**
   * "A few words, if you like" from the inviter (AIV-P2-209), shown as their own plain text; left out when none, so an
   * invitation without words is the data the image before this one reads. Never in the subject.
   */
  words: z.string().min(1).max(500).optional(),
});
export type MemberInvitationData = z.infer<typeof memberInvitationData>;

/** A member's link into the app (a job's rubric page): opaque ids only. http only for a local or end-to-end origin. */
const appLink = z.url({ protocol: /^https?$/ });
const rubricVersion = { jobTitle: z.string().min(1), version: z.int().min(1), link: appLink };

/** A rubric version sent for the hiring owner's approval (ERubric artboard, AIV-P1-014). Sent to a member. */
export const rubricApprovalData = z.strictObject({
  ...rubricVersion,
  competencies: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        weightPercent: z.int().min(1).max(100),
        levelNeeded: z.int().min(1).max(5),
      }),
    )
    .min(1),
  /** What changed since the approved version it would replace; null when none is approved yet or nothing is noted. */
  changes: z.strictObject({ since: z.int().min(1), note: z.string().min(1) }).nullable(),
});
export type RubricApprovalData = z.infer<typeof rubricApprovalData>;

/** The hiring owner approved the version the recruiter sent (EApproved artboard, AIV-P1-014). */
export const rubricApprovedData = z.strictObject({ ...rubricVersion, approvedAt: z.date() });
export type RubricApprovedData = z.infer<typeof rubricApprovedData>;

/** The hiring owner returned the version with a note (EReturned artboard, AIV-P1-014). */
export const rubricReturnedData = z.strictObject({
  ...rubricVersion,
  note: z.string().min(1).max(1000),
  /** Whether an earlier approved version stays in force. */
  inForce: z.boolean(),
});
export type RubricReturnedData = z.infer<typeof rubricReturnedData>;

/**
 * How long an interview is, for the invitation's "About 45 minutes" and the interviewer's calendar file (AIV-P2-090,
 * AIV-P2-091).
 * shortcut: fixed 45-minute length, until rounds carry a length.
 */
export const INTERVIEW_MINUTES = 45;

/**
 * The candidate's invitation to an interview at the slot the recruiter picked (Message artboard, Round 2 invitation
 * draft; AIV-P2-090). The candidate does not choose a time: replies go to the recruiter.
 */
export const interviewInvitationData = z.strictObject({
  jobTitle: z.string().min(1),
  /** "Dear Sara,"; null when the person has no name yet ("Hello,"). */
  firstName: z.string().min(1).nullable(),
  round: z.int().min(1),
  /** The plan's name for the round; null reads "Round N". */
  roundName: z.string().min(1).nullable(),
  interviewer: z.string().min(1),
  scheduledAt: z.date(),
  competencies: z.array(z.string().min(1)).max(50),
  /** The candidate's interview page, `<origin>/i/<token>` (AIV-P1-199): the token only. The meeting link is never in the email. */
  interviewUrl: z.url({ protocol: /^https?$/ }),
  /** Which call tool the interview has, for one line on joining from the browser; null with no meeting link yet. */
  meetingTool: z.enum(['teams', 'meet', 'zoom']).nullable(),
  deleteUrl,
});
export type InterviewInvitationData = z.infer<typeof interviewInvitationData>;

/**
 * The interviewer's email when a recruiter confirms an interview time (EScore member pattern; AIV-P2-091): the job,
 * round, time and the scorecard link only, never the candidate (the scorecard page shows them after sign-in). Its
 * calendar file is built from the same data.
 */
export const interviewScheduledData = z.strictObject({
  /** `interviewId` names the calendar event (`UID:<interviewId>@credalent`), the same across reschedules. */
  interviewId: z.uuid(),
  jobTitle: z.string().min(1),
  round: z.int().min(1),
  roundName: z.string().min(1).nullable(),
  scheduledAt: z.date(),
  /** When the time was confirmed: the calendar file's DTSTAMP. */
  bookedAt: z.date(),
  /** The scorecard page, `<origin>/app/interviews/<interviewId>`: an opaque id only. */
  link: appLink,
  /** The calendar file's SEQUENCE: 0 first, one more on each reschedule, so calendars update the event. */
  sequence: z.int().min(0),
});
export type InterviewScheduledData = z.infer<typeof interviewScheduledData>;

/**
 * The times a recruiter offered the candidate to choose from (AIV-P1-312). `link` is the choose-a-time page: an opaque
 * token only. No interviewer is named: the page names nobody either.
 */
export const interviewTimesData = z.strictObject({
  jobTitle: z.string().min(1),
  firstName: z.string().min(1).nullable(),
  round: z.int().min(1),
  roundName: z.string().min(1).nullable(),
  times: z.array(z.date()).min(1).max(3),
  expiresAt: z.date(),
  link: z.url({ protocol: /^https?$/ }),
  deleteUrl,
});
export type InterviewTimesData = z.infer<typeof interviewTimesData>;

/** The candidate chose one of the offered times (AIV-P1-312), to the recruiter who offered them: never the candidate. */
export const interviewTimePickedData = z.strictObject({
  jobTitle: z.string().min(1),
  round: z.int().min(1),
  scheduledAt: z.date(),
  link: appLink,
});
export type InterviewTimePickedData = z.infer<typeof interviewTimePickedData>;

/** The reminder an interviewer asked for about their own scorecard (EScore, AIV-P1-312): never the candidate. */
export const scorecardReminderData = z.strictObject({
  jobTitle: z.string().min(1),
  round: z.int().min(1),
  scheduledAt: z.date(),
  /** How many competencies the interview tests. */
  competencies: z.int().min(0),
  link: appLink,
});
export type ScorecardReminderData = z.infer<typeof scorecardReminderData>;

/**
 * The automatic reminder of an overdue scorecard (AIV-P2-008), sealed with the interviewer's booking email
 * (`interview-scheduled`) and sent by the worker a day or more after the interview: never the candidate.
 */
export const scorecardOverdueData = scorecardReminderData.omit({ competencies: true });
export type ScorecardOverdueData = z.infer<typeof scorecardOverdueData>;

/** The most an attachment may hold, in bytes (AIV-P2-091). */
export const ATTACHMENT_MAX_BYTES = 64 * 1024;

/** An invoice's PDF, in base64: ours is about 5 KB, so 256 KB is a fault and not a long invoice. */
const pdfContent = z
  .base64()
  .min(1)
  .max(256 * 1024);

/**
 * A file a template renders beside its bodies, sealed on the row with them. Only calendar files as text, 64 KB at most
 * (AIV-P2-091), and an invoice's PDF as base64 (AIV-P5-051): anything else is refused before anything is written.
 */
const attachmentName = z.string().regex(/^[\w.-]{1,64}$/);
export const attachmentSchema = z.discriminatedUnion('contentType', [
  z.strictObject({
    name: attachmentName,
    contentType: z.literal('text/calendar'),
    content: z.string().refine((text) => new TextEncoder().encode(text).length <= ATTACHMENT_MAX_BYTES),
  }),
  z.strictObject({ name: attachmentName, contentType: z.literal('application/pdf'), content: pdfContent }),
]);
export type Attachment = z.infer<typeof attachmentSchema>;

/**
 * A decision pack shared with a client (EPack artboard, AIV-P2-013), from the recruiter who shared it. Counts and the
 * job title only: no candidate's name, evidence or score leaves in the email; they stay behind the link.
 */
export const packSharedData = z.strictObject({
  jobTitle: z.string().min(1),
  count: z.int().min(1),
  /** The competencies of the pack's rubric version; 0 when the job's approved version has moved on. */
  competencies: z.int().min(0),
  expiresAt: z.date(),
  /** The client shortlist page: an opaque token in the path only. http only for a local or end-to-end origin. */
  link: z.url({ protocol: /^https?$/ }),
  /**
   * The day the recruiter asked for an answer by (AIV-P1-268), in the workspace's calendar. With it, the one automatic
   * reminder is rendered and sealed with this email, while its link is at hand (as an evidence request's are).
   */
  answerBy: z.iso.date().optional(),
  /** "Hello Huda,": the recipient's name as the recruiter gave it (AIV-P1-551); absent, "Hello,". */
  recipientName: z.string().trim().min(1).max(120).optional(),
  /** Every person in the pack has a recorded decision: the email then asks the reader to decide nothing. */
  decided: z.boolean().optional(),
});
export type PackSharedData = z.infer<typeof packSharedData>;

/** The one automatic reminder of a shared shortlist with no answer by its date (AIV-P1-268): the job and link only. */
export const packReminderData = packSharedData.extend({ answerBy: z.iso.date() });
export type PackReminderData = z.infer<typeof packReminderData>;

/**
 * The results of a decided pack, in the email itself (AIV-P1-306), to the people the recruiter confirmed. The one email
 * that carries candidate data to someone else: AGENTS.md 1.2 names the exception. Finished text in named fields only, built by the web
 * app's `resultsReport`; `resultsText` is its plain-text form, the same text "Copy report" gives.
 */
export const packResultsData = z.strictObject({
  /** The subject too: the event and the job, never a name or a score. */
  title: z.string().min(1),
  /** "Decisions recorded by Ayesha Perera on 7 Dec 2026". */
  recorded: z.string().min(1),
  /** In the pack's order. */
  people: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        decision: z.string().min(1),
        /** The score line, and "N now · M when added" where the pack shows both. */
        scores: z.array(z.string().min(1)).min(1),
        sections: z.array(
          z.strictObject({
            title: z.string().min(1),
            /** `source`: what the line rests on; null for a line that states no finding ("No scorecard submitted yet"). */
            items: z.array(z.strictObject({ text: z.string().min(1), source: z.string().min(1).nullable() })).min(1),
          }),
        ),
      }),
    )
    .min(1),
  /** The scores' basis, then "Ranking orders attention. A person made every decision here.", last. */
  closing: z.array(z.string().min(1)).min(1),
});
export type PackResultsData = z.infer<typeof packResultsData>;

/** The report as plain text: the email's plain-text body and the copied report, so the two are always the same. */
export const resultsText = (report: PackResultsData): string =>
  [
    report.title,
    report.recorded,
    ...report.people.flatMap((p) => [
      '',
      '',
      p.name,
      p.decision,
      ...p.scores,
      ...p.sections.flatMap((s) => [
        '',
        s.title,
        ...s.items.flatMap((i) => [`- ${i.text}`, ...(i.source ? [`  ${i.source}`] : [])]),
      ]),
    ]),
    '',
    '',
    ...report.closing,
  ].join('\n');

/**
 * A client sent their choices on a shared decision pack (AIV-P2-015), to the recruiter who shared it, from the client.
 * The job and the client's name only: no choice, feedback or candidate evidence leaves in the email.
 */
export const clientRespondedData = z.strictObject({
  jobTitle: z.string().min(1),
  client: z.string().min(1),
  /** The pack's page in the app: opaque ids only. http only for a local or end-to-end origin. */
  link: appLink,
});
export type ClientRespondedData = z.infer<typeof clientRespondedData>;

/**
 * A candidate sent their answers to an evidence request (AIV-P2-163), to the member who sent it, from Credalent: the job
 * and the profile link only. No name, answer, file or score: they stay on the profile behind sign-in (AGENTS.md 1.2).
 */
export const evidenceRequestAnsweredData = z.strictObject({
  jobTitle: z.string().min(1),
  /** The candidate's profile on the job: opaque ids only. http only for a local or end-to-end origin. */
  link: appLink,
});
export type EvidenceRequestAnsweredData = z.infer<typeof evidenceRequestAnsweredData>;

/** An operator approved the workspace its creator signed up (AIV-P2-039): the link opens the app. Sent to a recruiter. */
export const workspaceApprovedData = z.strictObject({ link: appLink });
export type WorkspaceApprovedData = z.infer<typeof workspaceApprovedData>;

/**
 * An operator did not approve it, with their reason: 10 to 500 characters, as the console requires (MIN_REASON_LENGTH
 * in modules/workspaces/src/domain/workspace.ts; the cap in apps/web features/ops/domain/workspaces.ts).
 */
export const workspaceRejectedData = z.strictObject({ reason: z.string().trim().min(10).max(500) });
export type WorkspaceRejectedData = z.infer<typeof workspaceRejectedData>;

/**
 * An operator's moderation decision on the owner's job listing (AIV-P5-026, #530): "Ask for a fix" (it stays published)
 * or "Remove" (unpublished), with the job's title, the operator's message and the reason, as the console requires them
 * (moderationDecisionSchema in modules/jobs), or the operator's answer to the owner's appeal of it. Credalent's own: the operator is not a member of the workspace.
 */
export const listingModeratedData = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.enum(['fix_asked', 'removed']),
    jobTitle: z.string().min(1),
    message: z.string().trim().min(1).max(1000),
    reason: z.string().trim().min(1).max(500),
    /** "Appeal this decision" (AIV-P5-062), behind the owner's sign-in. Absent from an email queued before it existed. */
    link: appLink.optional(),
  }),
  // The answer to the owner's appeal, with whether the job is on the candidate site now.
  z.strictObject({
    decision: z.enum(['appeal_accepted', 'appeal_kept']),
    jobTitle: z.string().min(1),
    reason: z.string().trim().min(1).max(500),
    published: z.boolean(),
  }),
]);
export type ListingModeratedData = z.infer<typeof listingModeratedData>;

/**
 * The code a candidate account types to add an answered evidence request when its email is not the one on file
 * (AIV-P1-409), sent to that address. Six digits; no link, workspace or job.
 */
export const linkCodeData = z.strictObject({ code: z.string().regex(/^\d{6}$/), deleteUrl });
export type LinkCodeData = z.infer<typeof linkCodeData>;

/**
 * The one-time code that confirms a "Delete my data" request (AIV-P1-408), to the candidate's address on file, from the
 * workspace that holds the data. The code only: no link, so a forwarded email cannot be opened into a request.
 */
export const deletionCodeData = z.strictObject({ code: z.string().regex(/^\d{6}$/) });
export type DeletionCodeData = z.infer<typeof deletionCodeData>;

/**
 * What a recruiter writes in "Message candidates" (AIV-P2-073, AIV-P2-074), its personal fields already filled for this
 * person by the web app. The subject the recruiter confirmed holds no name or score: the web app refuses one that does
 * before anything is queued.
 */
const writtenByRecruiter = {
  jobTitle: z.string().min(1),
  /** "Dear Sara,"; null when the person has no name yet ("Hello,"). */
  firstName: z.string().min(1).nullable(),
  subject: z.string().trim().min(1).max(200),
  deleteUrl,
};

/**
 * A recorded decision's email (EForward and EClosed artboards, AIV-P2-073): the decision and the next step only. Never a
 * score, rank, competency, evidence detail or the recorded reason: no field here can carry one but the recruiter's own
 * opening, which they confirmed in the preview.
 */
export const decisionNotAdvancedData = z.strictObject({
  ...writtenByRecruiter,
  opening: z.string().trim().min(1).max(2000),
});
export type DecisionNotAdvancedData = z.infer<typeof decisionNotAdvancedData>;
/** `round`: the job's next round from its round plan ("Round 2, evidence defence"), or "Round 2". */
export const decisionAdvanceData = decisionNotAdvancedData.extend({ round: z.string().min(1) });
export type DecisionAdvanceData = z.infer<typeof decisionAdvanceData>;

/** A recruiter's own message to the candidates they selected (EMessage artboard, AIV-P2-074). */
export const recruiterMessageData = z.strictObject({ ...writtenByRecruiter, body: z.string().trim().min(1).max(5000) });
export type RecruiterMessageData = z.infer<typeof recruiterMessageData>;

/**
 * An invitation to another job for someone who applied themselves (AIV-P2-023): the recruiter's message, confirmed in
 * the preview, and the link to the page where they accept or decline.
 */
export const jobInvitationData = z.strictObject({
  jobTitle: z.string().min(1),
  message: z.string().trim().min(1).max(2000),
  expiresAt: z.date(),
  link: z.url({ protocol: /^https?$/ }),
  deleteUrl,
});
export type JobInvitationData = z.infer<typeof jobInvitationData>;

/**
 * A website visitor's "Tell us the role you need" (AIV-P5-014), to Credalent's team inbox only, never a workspace: the
 * visitor's own words, which the team reads and replies to. Only `queueTeamEmail` queues it (ADR-022).
 */
export const roleFamilyRequestData = z.strictObject({
  name: z.string().trim().min(1).max(200),
  email: z.email().max(254),
  role: z.string().trim().min(1).max(200),
  note: z.string().trim().max(2000).nullable(),
});
export type RoleFamilyRequestData = z.infer<typeof roleFamilyRequestData>;

/** Team-inbox emails one sender's address may queue in an hour (AIV-P5-014): the sixth is refused. */
export const TEAM_EMAILS_PER_HOUR = 5;

/**
 * "Something needs you" (AIV-P2-183), to a member about what they have not seen: which kinds of thing and one link of
 * opaque ids. Nothing typed by anyone, so no name, score, CV or message text can reach it (AGENTS.md 1.2).
 */
export const needsYouData = z.strictObject({
  what: z.array(z.enum(SUBJECT_NAMES)).min(1),
  link: z.url({ protocol: /^https?$/ }),
  /** An operator's own words (AIV-P2-190), and their button where the email is that one message. */
  messages: z.array(z.strictObject({ title: z.string().min(1).max(80), body: z.string().min(1).max(160) })).optional(),
  button: z.string().min(1).max(30).optional(),
});
export type NeedsYouData = z.infer<typeof needsYouData>;

/** A candidate's question was answered (AIV-P2-194): the link to their notifications and nothing else. */
export const questionAnsweredData = z.strictObject({ link: z.url({ protocol: /^https?$/ }) });
export type QuestionAnsweredData = z.infer<typeof questionAnsweredData>;

/** "Confirm it is you" for a correction request (AIV-P5-061): the single-use link and nothing else. */
export const privacyCheckData = z.strictObject({ link: z.url({ protocol: /^https?$/ }) });
export type PrivacyCheckData = z.infer<typeof privacyCheckData>;

/** A correction every workspace has marked done (AIV-P5-061): the link to the candidate's page and nothing else. */
export const privacyDoneData = z.strictObject({ link: z.url({ protocol: /^https?$/ }) });
export type PrivacyDoneData = z.infer<typeof privacyDoneData>;

/** A candidate's Plus renewal failed (AIV-P4-005): the link to where they pay it and nothing else. */
export const plusPaymentFailedData = z.strictObject({ link: z.url({ protocol: /^https?$/ }) });
export type PlusPaymentFailedData = z.infer<typeof plusPaymentFailedData>;

/**
 * An invoice, a payment reminder or a credit note to a workspace's billing contact (AIV-P5-051, AIV-P5-069), with the PDF.
 * The number, the total, the days and Credalent's own bank details only: nothing about a candidate or a job. No link:
 * payment is by bank transfer, and a page to pay on is a phishing pattern we do not start.
 */
export const invoiceData = z.strictObject({
  kind: z.enum(['invoice', 'reminder', 'credit_note']),
  number: z.string().regex(/^[\w-]{1,40}$/),
  /** On a credit note: the invoice it takes from. */
  against: z.string().min(1).nullable(),
  customer: z.string().min(1),
  total: z.strictObject({ amountMinor: z.int().min(0), currency: z.string().length(3) }),
  /** On a reminder: what credit notes took off already; `total` is what is left. */
  creditedMinor: z.int().min(0),
  dueOn: z.iso.date(),
  accountName: z.string().min(1),
  iban: z.string().min(1),
  pdf: pdfContent,
});
export type InvoiceData = z.infer<typeof invoiceData>;

/** Credalent asks a workspace admin for support access (AIV-P5-060): the operator's reason and the page to answer on. */
export const supportAccessRequestData = z.strictObject({
  reason: z.string().trim().min(1).max(500),
  link: z.url({ protocol: /^https?$/ }),
});
export type SupportAccessRequestData = z.infer<typeof supportAccessRequestData>;

// The operator team's roles, as @credalent/ops names them (ADR-029 point 6); a fixed word, never a person.
const operatorRole = z.enum(['owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only']);

/**
 * An invitation to Credalent's own operator team (AIV-P2-202), to an employee's work email: never a candidate or a
 * customer. `lastDay` is the last UTC day of access, as a time inside that day; `link` carries the single-use token.
 */
export const operatorInvitationData = z.strictObject({
  role: operatorRole,
  lastDay: z.date().nullable(),
  expiresAt: z.date(),
  link: z.url({ protocol: /^https?$/ }),
});
export type OperatorInvitationData = z.infer<typeof operatorInvitationData>;

/** "Your role changed" to someone on the operator team (AIV-P2-203), with the console's address. */
export const operatorRoleChangedData = z.strictObject({
  from: operatorRole,
  to: operatorRole,
  link: z.url({ protocol: /^https?$/ }),
});
export type OperatorRoleChangedData = z.infer<typeof operatorRoleChangedData>;

/**
 * An operator's change of a company's owner (AIV-P2-205), to the owner it would replace: who would become the owner, by
 * name, and the moment until which they can stop it.
 */
export const ownerChangeData = z.strictObject({ person: z.string().min(1), applyAt: z.date(), link: appLink });
export type OwnerChangeData = z.infer<typeof ownerChangeData>;

/** To an operator: the owner stopped the change of owner (AIV-P2-205). The link opens the workspace in the console. */
export const ownerChangeStoppedData = z.strictObject({ link: appLink });
export type OwnerChangeStoppedData = z.infer<typeof ownerChangeStoppedData>;

/** To a company's owner: an operator gave the workspace more places (AIV-P2-205). Counts only, never a price. */
export const placesGivenData = z.strictObject({ from: z.int().min(1), to: z.int().min(2), link: appLink });
export type PlacesGivenData = z.infer<typeof placesGivenData>;

const operatorCount = z.enum([
  'approval',
  'second_ok',
  'support_due',
  'support',
  'listing',
  'skills',
  'subscription_started',
  'subscription_changed',
  'subscription_ended',
  'plus_given',
  'trial_ending',
  'trial_ended',
  'published',
  'evaluated',
  'joined',
  'role_changed',
  'removed',
  'access_approved',
  'access_refused',
  'access_ended',
]);
const operatorSource = z.enum([
  'approval',
  'second_ok',
  'support',
  'listing',
  'skills',
  'subscription',
  'plus',
  'trial',
  'master_data',
  'evaluation',
  'team',
  'support_access',
]);
/**
 * What waits for an operator, or their 09:00 summary (AIV-P2-231): how many of each kind and what could not be read, and
 * the one link. Strict, so no company, person, number or text can be added to it.
 */
export const operatorBellData = z.strictObject({
  counts: z.array(z.strictObject({ what: operatorCount, count: z.int().min(1) })),
  failed: z.array(operatorSource),
  link: z.url({ protocol: /^https?$/ }),
});
export type OperatorBellData = z.infer<typeof operatorBellData>;
/**
 * "How to sign in" to a workspace member an operator helps (AIV-P2-204): the address of the sign-in page and nothing
 * else. SAFETY: a query or a fragment is refused, so the email can carry no token and no link that signs anyone in.
 */
export const signInHelpData = z.strictObject({
  link: z.url({ protocol: /^https?$/ }).refine((link) => /^https?:\/\/[^/?#@]+\/sign-in$/.test(link)),
});
export type SignInHelpData = z.infer<typeof signInHelpData>;

/** Each template's data schema. A later ticket adds its template here and in infrastructure/templates. */
export const TEMPLATES = {
  'application-received': applicationReceivedData,
  'evidence-request': evidenceRequestData,
  'evidence-request-reminder': evidenceRequestReminderData,
  'interview-invitation': interviewInvitationData,
  'interview-scheduled': interviewScheduledData,
  'interview-times': interviewTimesData,
  'interview-time-picked': interviewTimePickedData,
  'scorecard-reminder': scorecardReminderData,
  'scorecard-overdue': scorecardOverdueData,
  'member-invitation': memberInvitationData,
  'rubric-approval': rubricApprovalData,
  'rubric-approved': rubricApprovedData,
  'rubric-returned': rubricReturnedData,
  'pack-shared': packSharedData,
  'pack-reminder': packReminderData,
  'pack-results': packResultsData,
  'client-responded': clientRespondedData,
  'evidence-request-answered': evidenceRequestAnsweredData,
  'workspace-approved': workspaceApprovedData,
  'workspace-rejected': workspaceRejectedData,
  'link-code': linkCodeData,
  'deletion-code': deletionCodeData,
  'decision-advance': decisionAdvanceData,
  'decision-not-advanced': decisionNotAdvancedData,
  'recruiter-message': recruiterMessageData,
  'job-invitation': jobInvitationData,
  'role-family-request': roleFamilyRequestData,
  'listing-moderated': listingModeratedData,
  'needs-you': needsYouData,
  'question-answered': questionAnsweredData,
  'plus-payment-failed': plusPaymentFailedData,
  'privacy-check': privacyCheckData,
  'privacy-done': privacyDoneData,
  'support-access-request': supportAccessRequestData,
  'operator-invitation': operatorInvitationData,
  'operator-role-changed': operatorRoleChangedData,
  'operator-waiting': operatorBellData,
  'operator-summary': operatorBellData,
  invoice: invoiceData,
  'sign-in-help': signInHelpData,
  'owner-change': ownerChangeData,
  'owner-change-stopped': ownerChangeStoppedData,
  'places-given': placesGivenData,
} as const;
export type TemplateName = keyof typeof TEMPLATES;

/**
 * What is still sent for a suspended workspace (AIV-P2-037): a candidate's own account emails, and Credalent's own
 * messages to the customer and its operators. Every other email waits for reactivation.
 */
export const SENT_WHILE_PAUSED: ReadonlySet<string> = new Set<TemplateName>([
  'deletion-code',
  'link-code',
  'plus-payment-failed',
  'invoice',
  'workspace-approved',
  'workspace-rejected',
  'support-access-request',
  'listing-moderated',
  'operator-invitation',
  'operator-role-changed',
  'operator-waiting',
  'operator-summary',
]);
export type TemplateData = { [T in TemplateName]: z.infer<(typeof TEMPLATES)[T]> };

/**
 * `cancelled`: taken back before it was sent, by the action that queued it (a shortlist's "Undo send", AIV-P1-268).
 * `held`: sealed and never sent itself, kept only for the reminders sealed with it (an evidence request a person sent
 * by link, AIV-P2-163).
 */
export const MESSAGE_STATUSES = ['queued', 'sending', 'sent', 'failed', 'bounced', 'cancelled', 'held'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/**
 * ACS delivery report status -> the send log's status; undefined leaves the row as it is (Delivered, Expanded). A
 * suppressed address bounced before; quarantine and spam filtering are failures the recruiter should see.
 */
export function statusForDelivery(deliveryStatus: string): 'failed' | 'bounced' | undefined {
  if (deliveryStatus === 'Bounced' || deliveryStatus === 'Suppressed') return 'bounced';
  if (deliveryStatus === 'Failed' || deliveryStatus === 'Quarantined' || deliveryStatus === 'FilteredSpam')
    return 'failed';
  return undefined;
}

export type EmailErrorCode = 'no_cause' | 'invalid_data' | 'unknown_template' | 'invalid_address' | 'not_found';

const MESSAGES: Record<EmailErrorCode, string> = {
  no_cause: 'Every email needs the action that caused it',
  invalid_data: 'The template data is missing or invalid',
  unknown_template: 'There is no such email template',
  invalid_address: 'The recipient or reply-to address is not valid',
  not_found: 'There is no such email',
};

/** Refused before anything is written. `fields` names the template fields at fault, never their values. */
export class EmailError extends Error {
  override name = 'EmailError';
  readonly code: EmailErrorCode;
  readonly fields: string[];
  constructor(code: EmailErrorCode, fields: string[] = []) {
    super(fields.length ? `${MESSAGES[code]}: ${fields.join(', ')}` : MESSAGES[code]);
    this.code = code;
    this.fields = fields;
  }
}
