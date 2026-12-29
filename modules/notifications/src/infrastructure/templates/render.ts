import { dir as directionOf, getTranslations, zoneLabel, type Locale } from '@credalent/i18n';
import { render } from '@react-email/render';
import type { ReactElement } from 'react';
import {
  CREDALENT_OWN,
  type Attachment,
  type EmailBranding,
  type Sender,
  type TemplateData,
  type TemplateName,
} from '../../domain/email.ts';
import type { Direction, LayoutCopy } from './components.tsx';
import { applicationReceived } from './ApplicationReceived.tsx';
import { evidenceRequest, evidenceRequestReminder } from './EvidenceRequest.tsx';
import { evidenceRequestAnswered } from './EvidenceRequestAnswered.tsx';
import { interviewInvitation } from './InterviewInvitation.tsx';
import { linkCode } from './LinkCode.tsx';
import { interviewScheduled } from './InterviewScheduled.tsx';
import { interviewTimePicked, interviewTimes } from './InterviewTimes.tsx';
import { memberInvitation } from './MemberInvitation.tsx';
import { clientResponded } from './ClientResponded.tsx';
import { decisionAdvance, decisionNotAdvanced } from './Decision.tsx';
import { deletionCode } from './DeletionCode.tsx';
import { packResults } from './PackResults.tsx';
import { packReminder, packShared } from './PackShared.tsx';
import { jobInvitation } from './JobInvitation.tsx';
import { invoice } from './Invoice.tsx';
import { plusPaymentFailed } from './PlusPaymentFailed.tsx';
import { privacyCheck, privacyDone } from './PrivacyRequest.tsx';
import { questionAnswered } from './QuestionAnswered.tsx';
import { recruiterMessage } from './RecruiterMessage.tsx';
import { roleFamilyRequest } from './RoleFamilyRequest.tsx';
import { supportAccessRequest } from './SupportAccessRequest.tsx';
import { rubricApproval, rubricApproved, rubricReturned } from './Rubric.tsx';
import { scorecardOverdue, scorecardReminder } from './ScorecardReminder.tsx';
import { listingModerated } from './ListingModerated.tsx';
import { renderNeedsYou } from './needsYou.ts';
import { renderOperatorBell } from './operatorBell.ts';
import { workspaceApproved, workspaceRejected } from './WorkspaceDecision.tsx';
import { operatorInvitation, operatorRoleChanged } from './OperatorTeam.tsx';
import { signInHelp } from './SignInHelp.tsx';
import { ownerChange, ownerChangeStopped, placesGiven } from './CompanyChanges.tsx';

// Renders a template to subject, HTML and plain text with React Email, every string from packages/i18n.
// Loaded only where an email is queued (the web app); the worker sends what was rendered and never imports JSX.

export type Rendered = { subject: string; html: string; text: string; attachments?: Attachment[] };

export type RenderContext = {
  locale: Locale;
  timeZone: string;
  /** The web app's public origin, for the hosted logo and the privacy page. */
  origin: string;
  /** Adds the synthetic-data band: every environment but the pilot and production (AGENTS.md 1.1). */
  synthetic: boolean;
  sender: Sender;
  /**
   * The sending workspace's name, accent and hosted logo (null: its initials), read in its own transaction
   * (AIV-P2-078). Absent where nothing was read (the copied text, AIV-P1-307): the sender's workspace name, the ink
   * accent and the initials.
   */
  branding?: EmailBranding;
};

/** "GT" for Gulf Talent Partners: the first letters of the first two words, as the app shell's `initials`. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

type Translator = Awaited<ReturnType<typeof getTranslations>>;
export type TemplateContext = {
  t: Translator;
  /** The workspace's time zone as written for a person ("Gulf time"), for every message that prints a time. */
  zone: string;
  sender: Sender;
  layout: Omit<LayoutCopy, 'title' | 'preheader'> & { copyLinkLabel: string; noteLabel: string };
};

// Plain HTML (plainLetter.ts): the worker renders them.
type PlainTemplate = 'needs-you' | 'operator-waiting' | 'operator-summary';
const TEMPLATES: {
  [T in Exclude<TemplateName, PlainTemplate>]: (
    data: TemplateData[T],
    context: TemplateContext,
  ) => { subject: string; element: ReactElement; text: string[]; attachments?: Attachment[] };
} = {
  'application-received': applicationReceived,
  'evidence-request': evidenceRequest,
  'evidence-request-reminder': evidenceRequestReminder,
  'interview-invitation': interviewInvitation,
  'interview-scheduled': interviewScheduled,
  'interview-times': interviewTimes,
  'interview-time-picked': interviewTimePicked,
  'scorecard-reminder': scorecardReminder,
  'scorecard-overdue': scorecardOverdue,
  'member-invitation': memberInvitation,
  'rubric-approval': rubricApproval,
  'rubric-approved': rubricApproved,
  'rubric-returned': rubricReturned,
  'pack-shared': packShared,
  'pack-reminder': packReminder,
  'pack-results': packResults,
  'client-responded': clientResponded,
  'evidence-request-answered': evidenceRequestAnswered,
  'workspace-approved': workspaceApproved,
  'workspace-rejected': workspaceRejected,
  'link-code': linkCode,
  'deletion-code': deletionCode,
  'decision-advance': decisionAdvance,
  'decision-not-advanced': decisionNotAdvanced,
  'recruiter-message': recruiterMessage,
  'job-invitation': jobInvitation,
  'role-family-request': roleFamilyRequest,
  'listing-moderated': listingModerated,
  'question-answered': questionAnswered,
  'plus-payment-failed': plusPaymentFailed,
  'privacy-check': privacyCheck,
  'privacy-done': privacyDone,
  'support-access-request': supportAccessRequest,
  'operator-invitation': operatorInvitation,
  'operator-role-changed': operatorRoleChanged,
  invoice,
  'sign-in-help': signInHelp,
  'owner-change': ownerChange,
  'owner-change-stopped': ownerChangeStopped,
  'places-given': placesGiven,
};

/** Why the recipient gets the email: a member was invited, a member's job needs them, a candidate applied, the
 * creator's new workspace was decided, or a website visitor wrote to Credalent's team. */
const REASONS = {
  'application-received': 'emails.layout.reasonApplied',
  'evidence-request': 'emails.layout.reasonCandidate',
  'evidence-request-reminder': 'emails.layout.reasonCandidate',
  'interview-invitation': 'emails.layout.reasonCandidate',
  'interview-scheduled': 'emails.layout.reasonMember',
  'interview-times': 'emails.layout.reasonCandidate',
  'interview-time-picked': 'emails.layout.reasonMember',
  'scorecard-reminder': 'emails.layout.reasonMember',
  'scorecard-overdue': 'emails.layout.reasonMember',
  'member-invitation': 'emails.layout.reasonInvited',
  'rubric-approval': 'emails.layout.reasonMember',
  'rubric-approved': 'emails.layout.reasonMember',
  'rubric-returned': 'emails.layout.reasonMember',
  'pack-shared': 'emails.layout.reasonClient',
  'pack-reminder': 'emails.layout.reasonClient',
  'pack-results': 'emails.layout.reasonResults',
  'client-responded': 'emails.layout.reasonMember',
  'evidence-request-answered': 'emails.layout.reasonMember',
  'workspace-approved': 'emails.layout.reasonCreator',
  'workspace-rejected': 'emails.layout.reasonCreator',
  'link-code': 'emails.layout.reasonLinkCode',
  'deletion-code': 'emails.layout.reasonDeletion',
  'decision-advance': 'emails.layout.reasonCandidate',
  'decision-not-advanced': 'emails.layout.reasonCandidate',
  'recruiter-message': 'emails.layout.reasonCandidate',
  'job-invitation': 'emails.layout.reasonCandidate',
  'role-family-request': 'emails.layout.reasonTeam',
  'listing-moderated': 'emails.layout.reasonListing',
  'question-answered': 'emails.layout.reasonQuestion',
  'plus-payment-failed': 'emails.layout.reasonPlus',
  'privacy-check': 'emails.layout.reasonPrivacy',
  'privacy-done': 'emails.layout.reasonPrivacy',
  'support-access-request': 'emails.layout.reasonMember',
  'operator-invitation': 'emails.layout.reasonOperatorInvited',
  'operator-role-changed': 'emails.layout.reasonOperator',
  invoice: 'emails.layout.reasonInvoice',
  'sign-in-help': 'emails.layout.reasonSignInHelp',
  'owner-change': 'emails.layout.reasonMember',
  'owner-change-stopped': 'emails.layout.reasonOperator',
  'places-given': 'emails.layout.reasonMember',
} as const satisfies Record<Exclude<TemplateName, PlainTemplate>, string>;

export async function renderEmail<T extends TemplateName>(
  template: T,
  data: TemplateData[T],
  ctx: RenderContext,
): Promise<Rendered> {
  if (template === 'needs-you')
    return renderNeedsYou(data as TemplateData['needs-you'], { ...ctx, workspace: ctx.sender.workspace });
  if (template === 'operator-waiting' || template === 'operator-summary')
    return renderOperatorBell(template, data as TemplateData['operator-waiting'], ctx);
  const own = template as Exclude<TemplateName, PlainTemplate>;
  const t = await getTranslations(ctx.locale, ctx.timeZone);
  const privacyUrl = `${ctx.origin}/privacy`;
  const replies = ctx.sender.email
    ? t('emails.layout.repliesGoTo', { name: ctx.sender.name })
    : t('emails.layout.repliesNotRead');
  const reason = t(REASONS[own]);
  // Only a candidate's email carries their signed "Ask us to delete your data" link; a member's has none.
  const deleteData = 'deleteUrl' in data &&
    data.deleteUrl && { label: t('emails.layout.deleteData'), href: data.deleteUrl };
  // AIV-P1-241 (ADR-021 point 6): every evidence request says AI is used; the Privacy link below is its link.
  const notice =
    template === 'evidence-request' || template === 'evidence-request-reminder'
      ? t('emails.layout.aiDisclosure')
      : null;
  const credalentMark = `${ctx.origin}/brand/credalent-mark.png`;
  const branded = !CREDALENT_OWN.has(template);
  const branding = ctx.branding ?? { name: ctx.sender.workspace, accent: 'ink', logoUrl: null };
  // The header's name is the one read with the branding, in the sending workspace's own transaction.
  const workspace = branding.name;
  const poweredBy = t('emails.layout.poweredBy');
  const layout: TemplateContext['layout'] = {
    lang: ctx.locale,
    dir: directionOf(ctx.locale) as Direction,
    logoUrl: branded ? branding.logoUrl : credalentMark,
    logoAlt: branded ? t('emails.layout.workspaceLogoAlt', { workspace }) : t('emails.layout.logoAlt'),
    brand: branded ? workspace : t('emails.layout.brand'),
    accent: branded ? branding.accent : 'ink',
    brandColor: branded ? (branding.brandColor ?? null) : null,
    workspace: branded ? { initials: initials(workspace), poweredBy, poweredByLogoUrl: credalentMark } : null,
    sentBy: t('emails.layout.sentBy', { sender: ctx.sender.name, workspace: ctx.sender.workspace }),
    devBand: ctx.synthetic ? t('emails.layout.devBand') : null,
    footer: {
      workspace: ctx.sender.workspace,
      reason,
      replies,
      notice,
      links: [{ label: t('emails.layout.privacy'), href: privacyUrl }, ...(deleteData ? [deleteData] : [])],
    },
    copyLinkLabel: t('emails.layout.copyLink'),
    noteLabel: t('emails.layout.note'),
  };
  const { subject, element, text, attachments } = TEMPLATES[own](data as never, {
    t,
    zone: zoneLabel(ctx.timeZone),
    layout,
    sender: ctx.sender,
  });
  const footer = [
    '',
    '--',
    ctx.sender.workspace,
    reason,
    replies,
    ...(notice ? [notice] : []),
    `${t('emails.layout.privacy')}: ${privacyUrl}`,
    ...(deleteData ? [`${deleteData.label}: ${deleteData.href}`] : []),
    ...(branded ? ['', poweredBy] : []),
  ];
  return {
    subject,
    html: await render(element),
    text: [...text, ...footer].join('\n'),
    ...(attachments && { attachments }),
  };
}
