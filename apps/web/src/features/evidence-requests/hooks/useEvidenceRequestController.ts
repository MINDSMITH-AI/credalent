import type { FollowUpPolicy } from '@credalent/evidence';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { useRef, useState } from 'react';
import { linkOnlyPerson, previewPerson, readyAndSkipped, type Candidate } from '../domain/previewPerson.ts';
import type { DraftPreview, MessageText, PreviewPerson, RequestPreviewView } from '../domain/request.ts';
import * as clipboard from '../services/clipboard.ts';
import * as actions from '../services/evidenceRequest.ts';
import { useRequestFormController, type FormServices } from './useRequestFormController.ts';
import { useRequestLink } from './useRequestLink.ts';
import { useRequestOpening } from './useRequestOpening.ts';
import { useRequestPeople } from './useRequestPeople.ts';
import { useRequestSend } from './useRequestSend.ts';

type View = RequestPreviewView & {
  /** `job`: the job of this opening, where a page lists several jobs (the Inbox, AIV-P1-466); else the hook's. */
  onOpen: (candidates: Candidate[], job?: { jobId: string; jobTitle: string }) => Promise<void>;
};

/**
 * "Request evidence" for one candidate, or for several selected on the ranking (AIV-P1-036), on one job (AIV-P1-038):
 * opening drafts the message and shows it as a preview (`useRequestPeople`); Cancel closes it. Only the preview's Send
 * sends (`useRequestSend`). "Copy link" and "Share on WhatsApp" (AIV-P2-163) show one person's link (`useRequestLink`),
 * and only "I sent it" sends the request by that link; with sending off or no email on file they are the only way. A
 * link request still waiting, or an emailed one whose link expired, offers "Make a new link" (AIV-P1-204).
 */
export function useEvidenceRequestController(
  {
    jobId,
    jobTitle,
    canSend,
    policy,
    onSent,
  }: {
    jobId: string;
    jobTitle: string;
    canSend: boolean;
    /** The workspace's follow-up policy (`loadFollowUpPolicy`), stated in the preview as the send stores it. */
    policy: FollowUpPolicy;
    /** After a confirmed send: the ranking clears its selection, as its other bulk actions do. */
    onSent?: () => void;
  },
  services: Pick<
    typeof actions,
    | 'openEvidenceRequest'
    | 'saveEvidenceRequestMessage'
    | 'redraftEvidenceRequest'
    | 'sendEvidenceRequests'
    | 'reissueEvidenceRequestLink'
    | 'prepareEvidenceRequestLink'
  > &
    typeof clipboard = { ...actions, ...clipboard },
  formServices: FormServices = actions,
): View {
  const t = useTranslations('evidenceRequests.message');
  const defaultReason = useTranslations('evidenceRequests')('defaultReason');
  const format = useFormatter();
  const [status, setStatus] = useState<RequestPreviewView['status']>('idle');
  const [skipped, setSkipped] = useState<RequestPreviewView['skipped']>([]);
  const [opened, setOpened] = useState(0);
  const [requestState, setRequestState] = useState<RequestPreviewView['requestState']>(null);
  const [opening, setOpening] = useState<{ jobId: string; jobTitle: string } | null>(null);
  const job = opening ?? { jobId, jobTitle };
  // One candidate with no email on file (AIV-P1-286): the preview offers the copied link, as the send then makes.
  const [noEmail, setNoEmail] = useState(false);
  // The copied-link request "Make a new link" replaces.
  const [linkRequestId, setLinkRequestId] = useState<string | null>(null);
  const opener = useRequestOpening(services);
  const text: MessageText = (key, values) => t(key, values);
  const drafts = useRequestPeople(services);
  const sending = useRequestSend(services);
  const shared = useRequestLink(services, useTranslations('evidenceRequests.share'));
  const { people } = drafts;
  // One person's draft as a form (AIV-P2-163): its items' wording and the recruiter's own questions.
  const requestForm = useRequestFormController(formServices);
  const [single, setSingle] = useState(false);
  // One person refused a draft about the work: they may still get the recruiter's own questions (AIV-P2-163).
  const [refused, setRefused] = useState<Candidate | null>(null);
  const [redraft, setRedraft] = useState<RequestPreviewView['redraft']>({});
  // Each shown draft with new parts of its message, for "Try again" (AIV-P1-783).
  const compose = useRef(new Map<string, (drafted: DraftPreview['drafted']) => PreviewPerson>());

  const view: View = {
    jobId: job.jobId,
    status,
    people,
    skipped,
    saved: drafts.saved,
    opened,
    canSend: canSend && !noEmail,
    linkReason: !single ? null : !canSend ? 'off' : noEmail ? 'noEmail' : null,
    requestState,
    shareError: shared.shareError,
    redraft,
    followUp: sending.followUp,
    reason: sending.reason,
    onReasonChange: sending.onReasonChange,
    policy,
    sendError: sending.sendError,
    refusedName: sending.refusedName,
    link: shared.link,
    copied: shared.copied,
    ...(single && status === 'ready' && { form: requestForm }),
    ...(refused &&
      (status === 'nothing' || status === 'notAssessed') && {
        askOwn: {
          name: refused.name,
          onOpen: () =>
            void view.onOpen(
              [{ candidateId: refused.candidateId, name: refused.name, questionsOnly: true }],
              opening ?? undefined,
            ),
        },
      }),
    async onOpen(candidates, forJob) {
      const { jobId: openJobId, jobTitle: openTitle } = forJob ?? { jobId, jobTitle };
      const toPerson = (draft: DraftPreview, name: string | null) => {
        const shown = (d: DraftPreview) =>
          previewPerson(text, (items, type) => format.list(items, { type }), d, name, openTitle);
        compose.current.set(draft.requestId, (drafted) => shown({ ...draft, saved: null, drafted }));
        return shown(draft);
      };
      const outcomes = await opener.open(candidates, openJobId, () => {
        setOpening(forJob ?? null);
        setStatus('drafting');
        drafts.clearSaved();
        sending.reset(defaultReason);
        shared.clear();
        shared.clearShareError();
        setRequestState(null);
        setNoEmail(false);
        setOpened((n) => n + 1);
        setSingle(false);
        setRefused(null);
        setRedraft({});
        setSkipped([]);
      });
      if (!outcomes) return;
      const [outcome] = outcomes;
      if (!outcome) return setStatus('idle');
      if (candidates.length > 1) {
        const { ready, skipped: left } = readyAndSkipped(outcomes, candidates, toPerson);
        if (ready.length === 0) return setStatus(outcomes.some((o) => o.status === 'failed') ? 'failed' : 'nothing');
        setSkipped(left);
        drafts.show(ready);
        return setStatus('ready');
      }
      const name = candidates[0]?.name ?? null;
      if (outcome.status === 'linkSent') {
        setLinkRequestId(outcome.requestId);
        setRequestState(outcome.state);
        // Who the new link is for: its preview and panel name them.
        drafts.show([linkOnlyPerson(outcome.requestId, name)]);
      }
      if (outcome.status === 'nothing' || outcome.status === 'notAssessed') setRefused(candidates[0] ?? null);
      if (outcome.status !== 'ready') return setStatus(outcome.status);
      setNoEmail(outcome.draft.noEmail === true);
      requestForm.load(outcome.draft);
      setSingle(true);
      drafts.show([toPerson(outcome.draft, name)]);
      setStatus('ready');
    },
    onMessageChange: drafts.onMessageChange,
    onMessageBlur: drafts.onMessageBlur,
    async onTryAgain(requestId) {
      const before = people.find((p) => p.requestId === requestId)?.message;
      if (before === undefined || redraft[requestId] === 'drafting') return false;
      setRedraft((all) => ({ ...all, [requestId]: 'drafting' }));
      const { drafted } = await services.redraftEvidenceRequest({ requestId }).catch(() => ({ drafted: null }));
      const next = drafted && compose.current.get(requestId)?.(drafted);
      if (next) drafts.redrafted(requestId, before, next);
      // Closed, or another preview opened, meanwhile: its own state stands.
      setRedraft(({ [requestId]: was, ...others }) =>
        was && !next ? { ...others, [requestId]: 'failed' as const } : others,
      );
      return !!next;
    },
    onFollowUpChange: sending.onFollowUpChange,
    onListedProfileChange: drafts.onListedProfileChange,
    async onSend() {
      await sending.send(people);
      onSent?.();
      setStatus('sent');
    },
    onReissuePreview: () => setStatus('reissue'),
    async onReissue() {
      if (!linkRequestId) throw new Error('failed');
      await shared.reissue(linkRequestId);
      setStatus('linked');
    },
    async onShareLink(how) {
      const [person] = people;
      if (!person) throw new Error('failed');
      await shared.prepare(person.requestId, how, () => setStatus('shareLink'));
    },
    async onSentIt() {
      const [person] = people;
      const token = shared.token();
      if (!person || !token) throw new Error('failed');
      await sending.send([person], token);
      shared.clear();
      onSent?.();
      setStatus('sent');
    },
    onBack() {
      shared.clear();
      sending.clearError();
      setStatus('ready');
    },
    async onCopy() {
      if (shared.link) await shared.copy(shared.link.text);
    },
    onCancel() {
      opener.cancel();
      shared.clear();
      setStatus('idle');
    },
  };
  return view;
}
