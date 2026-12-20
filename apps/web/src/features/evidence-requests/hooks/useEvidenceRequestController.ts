import type { FollowUpPolicy } from '@credalent/evidence';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { useRef, useState } from 'react';
import {
  composeMessage,
  shareText,
  templateAsk,
  type Addressee,
  type DraftPreview,
  type MessageText,
  type OpenOutcome,
  type PreviewPerson,
  type RequestPreviewView,
} from '../domain/request.ts';
import * as clipboard from '../services/clipboard.ts';
import * as actions from '../services/evidenceRequest.ts';
import { useRequestFormController, type FormServices } from './useRequestFormController.ts';

/**
 * Who a request is for: the candidate's person id and display name, and the one competency it asks about when opened
 * from that competency (AIV-P1-455).
 */
export type Candidate = {
  candidateId: string;
  name: Addressee['name'];
  competencyId?: string;
  linkSourceId?: string;
  /** Only the recruiter's own questions and the practical facts (AIV-P2-163). */
  questionsOnly?: true;
};

type View = RequestPreviewView & {
  /** `job`: the job of this opening, where a page lists several jobs (the Inbox, AIV-P1-466); else the hook's. */
  onOpen: (candidates: Candidate[], job?: { jobId: string; jobTitle: string }) => Promise<void>;
};

/**
 * "Request evidence" for one candidate, or for several selected on the ranking (AIV-P1-036), on one job (AIV-P1-038):
 * opening drafts the message and shows it as a preview;
 * an edit is saved on the draft when the field loses focus; Cancel closes it. Only the preview's Send sends, with the
 * message as shown and the follow-up choice (AIV-P1-039). "Copy link" and "Share on WhatsApp" (AIV-P2-163) show one
 * person's link with the generic text to send it with, and only "I sent it" sends the request by that link; with sending
 * off or no email on file they are the only way. A link request still waiting, or an emailed one whose link expired,
 * offers "Make a new link" (AIV-P1-204).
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
    | 'sendEvidenceRequests'
    | 'reissueEvidenceRequestLink'
    | 'prepareEvidenceRequestLink'
  > &
    typeof clipboard = { ...actions, ...clipboard },
  formServices: FormServices = actions,
): View {
  const t = useTranslations('evidenceRequests.message');
  const defaultReason = useTranslations('evidenceRequests')('defaultReason');
  const share = useTranslations('evidenceRequests.share');
  const format = useFormatter();
  const [status, setStatus] = useState<RequestPreviewView['status']>('idle');
  const [people, setPeople] = useState<RequestPreviewView['people']>([]);
  const [skipped, setSkipped] = useState<RequestPreviewView['skipped']>([]);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [opened, setOpened] = useState(0);
  const [followUp, setFollowUp] = useState(true);
  const [auditReason, setAuditReason] = useState('');
  const [sendError, setSendError] = useState<RequestPreviewView['sendError']>(null);
  const [refusedName, setRefusedName] = useState<string | null>(null);
  const [link, setLink] = useState<RequestPreviewView['link']>(null);
  const [copied, setCopied] = useState<RequestPreviewView['copied']>(null);
  const [requestState, setRequestState] = useState<RequestPreviewView['requestState']>(null);
  const [shareError, setShareError] = useState<RequestPreviewView['shareError']>(null);
  // The shown link's token, which "I sent it" sends back: in memory only, never browser storage (AGENTS.md 1.2).
  const token = useRef<string | null>(null);
  const [opening, setOpening] = useState<{ jobId: string; jobTitle: string } | null>(null);
  const job = opening ?? { jobId, jobTitle };
  // One candidate with no email on file (AIV-P1-286): the preview offers the copied link, as the send then makes.
  const [noEmail, setNoEmail] = useState(false);
  // The copied-link request "Make a new link" replaces.
  const [linkRequestId, setLinkRequestId] = useState<string | null>(null);
  // The text last saved (or first shown) per draft, so leaving an unchanged field saves nothing.
  const kept = useRef(new Map<string, string>());
  // The opening a draft belongs to: one that arrives after Cancel, or after a later opening, is dropped.
  const current = useRef(0);
  // A ref, not state: two presses in one tick both see the state from before, and would race for the same draft.
  const drafting = useRef(false);
  const text: MessageText = (key, values) => t(key, values);
  // One person's draft as a form (AIV-P2-163): its items' wording and the recruiter's own questions.
  const requestForm = useRequestFormController(formServices);
  const [single, setSingle] = useState(false);
  // One person refused a draft about the work: they may still get the recruiter's own questions (AIV-P2-163).
  const [refused, setRefused] = useState<Candidate | null>(null);
  const toPerson = (draft: DraftPreview, name: string | null, title = job.jobTitle): PreviewPerson => {
    const message = composeMessage(
      text,
      (items, type) => format.list(items, { type }),
      { name, jobTitle: title },
      draft,
    );
    kept.current.set(draft.requestId, message);
    return {
      requestId: draft.requestId,
      name,
      message,
      source: draft.saved !== null ? 'saved' : draft.drafted ? 'model' : 'template',
      competencies: draft.claims.length,
      claims: draft.claims,
      asks: draft.asks,
      links: draft.links,
      listedProfile: draft.listedProfile || null,
      confirmLogin: draft.confirmLogin,
      // As the server checks it: a saved edit may still hold the template's ask (only its greeting changed).
      templateAsk: draft.drafted ? null : templateAsk(text, title, draft.claims),
    };
  };
  // SAFETY: the text is the generic line and the link alone, never the person's name, address or message (AGENTS.md 1.2).
  const showLink = (path: string, how: 'copy' | 'whatsapp', next: 'linked' | 'shareLink') => {
    const url = services.absoluteUrl(path);
    const shown = { url, text: shareText(share, url), how };
    setCopied(null);
    setLink(shown);
    setStatus(next);
    return shown;
  };
  const copy = async (value: string) =>
    setCopied(
      await services.copyText(value).then(
        () => 'link' as const,
        () => 'failed' as const,
      ),
    );

  const view: View = {
    jobId: job.jobId,
    status,
    people,
    skipped,
    saved,
    opened,
    canSend: canSend && !noEmail,
    linkReason: !single ? null : !canSend ? 'off' : noEmail ? 'noEmail' : null,
    requestState,
    shareError,
    followUp,
    reason: auditReason,
    onReasonChange: setAuditReason,
    policy,
    sendError,
    refusedName,
    link,
    copied,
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
      if (drafting.current) return;
      drafting.current = true;
      const { jobId: openJobId, jobTitle: openTitle } = forJob ?? { jobId, jobTitle };
      setOpening(forJob ?? null);
      setStatus('drafting');
      setSaved(null);
      setFollowUp(true);
      setSendError(null);
      // Filled in like the other previews' reasons, so Send is never off for a field below the fold (AIV-P1-689).
      setAuditReason(defaultReason);
      setLink(null);
      token.current = null;
      setShareError(null);
      setRequestState(null);
      setNoEmail(false);
      setRefusedName(null);
      setOpened((n) => n + 1);
      setSingle(false);
      setRefused(null);
      const at = ++current.current;
      setSkipped([]);
      // One draft per candidate. shortcut: one server action per person, which the router runs one after another, each
      // maybe waiting on the model; the ranking caps a bulk request at MAX_REQUEST. Move to one batch action, or a
      // worker, if recruiters need more at a time.
      const outcomes = await Promise.all(
        candidates.map(({ candidateId, competencyId, linkSourceId, questionsOnly }) =>
          services
            .openEvidenceRequest({
              candidateId,
              jobId: openJobId,
              ...(competencyId && { competencyId }),
              ...(linkSourceId && { linkSourceId }),
              ...(questionsOnly && { questionsOnly }),
            })
            .catch((): OpenOutcome => ({ status: 'failed' })),
        ),
      ).finally(() => {
        // Only the current opening releases the guard: one cancelled earlier must not free a newer one still drafting.
        if (at === current.current) drafting.current = false;
      });
      if (at !== current.current) return;
      const [outcome] = outcomes;
      if (!outcome) return setStatus('idle');
      if (candidates.length > 1) {
        // Several: the preview holds each ready draft; anyone else is left out, and the preview names them and why.
        const ready = outcomes.flatMap((o, i) =>
          o.status === 'ready' ? [toPerson(o.draft, candidates[i]?.name ?? null, openTitle)] : [],
        );
        if (ready.length === 0) return setStatus(outcomes.some((o) => o.status === 'failed') ? 'failed' : 'nothing');
        setSkipped(
          outcomes.flatMap((o, i) =>
            o.status === 'ready' ? [] : [{ name: candidates[i]?.name ?? null, outcome: o.status }],
          ),
        );
        setPeople(ready);
        return setStatus('ready');
      }
      const name = candidates[0]?.name ?? null;
      if (outcome.status === 'linkSent') {
        setLinkRequestId(outcome.requestId);
        setRequestState(outcome.state);
        // Who the new link is for: its preview and panel name them.
        setPeople([
          {
            requestId: outcome.requestId,
            name,
            message: '',
            source: 'saved',
            competencies: 0,
            claims: [],
            asks: [],
            links: [],
            listedProfile: null,
            // A waiting link request: only its new link is shown, so none of its items is listed.
            confirmLogin: false,
            templateAsk: null,
          },
        ]);
      }
      if (outcome.status === 'nothing' || outcome.status === 'notAssessed') setRefused(candidates[0] ?? null);
      if (outcome.status !== 'ready') return setStatus(outcome.status);
      setNoEmail(outcome.draft.noEmail === true);
      requestForm.load(outcome.draft);
      setSingle(true);
      setPeople([toPerson(outcome.draft, name, openTitle)]);
      setStatus('ready');
    },
    onMessageChange: (requestId, message) =>
      setPeople((all) => all.map((p) => (p.requestId === requestId ? { ...p, message } : p))),
    async onMessageBlur(requestId) {
      const message = people.find((p) => p.requestId === requestId)?.message;
      if (message === undefined || message.trim() === '' || message === kept.current.get(requestId)) return;
      const { ok } = await services.saveEvidenceRequestMessage({ requestId, message }).catch(() => ({ ok: false }));
      if (ok) kept.current.set(requestId, message);
      setSaved(ok);
    },
    onFollowUpChange: setFollowUp,
    onListedProfileChange: (requestId, included) =>
      setPeople((all) => all.map((p) => (p.requestId === requestId ? { ...p, listedProfile: included } : p))),
    async onSend() {
      setSendError(null);
      setRefusedName(null);
      const requests = people.map(({ requestId, message, listedProfile }) => ({
        requestId,
        message,
        ...(listedProfile === false && { withoutListedProfile: true }),
      }));
      const outcome = await services
        .sendEvidenceRequests({ requests, followUp, reason: auditReason })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status === 'sent') {
        onSent?.();
        return setStatus('sent');
      }
      // The name is joined here from the people shown: the server returns the opaque request id only (AGENTS.md 1.2).
      if (outcome.status === 'noEmail')
        setRefusedName(people.find((p) => p.requestId === outcome.requestId)?.name ?? null);
      setSendError(outcome.status);
      // The preview shows why, and Send can be pressed again.
      throw new Error(outcome.status);
    },
    onReissuePreview: () => setStatus('reissue'),
    async onReissue() {
      if (!linkRequestId) throw new Error('failed');
      const outcome = await services
        .reissueEvidenceRequestLink({ requestId: linkRequestId })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status !== 'linked') throw new Error(outcome.status);
      showLink(outcome.path, 'copy', 'linked');
    },
    async onShareLink(how) {
      const [person] = people;
      if (!person) throw new Error('failed');
      setShareError(null);
      const outcome = await services
        .prepareEvidenceRequestLink({ requestId: person.requestId })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status !== 'prepared') {
        setShareError(outcome.status);
        throw new Error(outcome.status);
      }
      token.current = outcome.token;
      const shown = showLink(outcome.path, how, 'shareLink');
      if (how === 'copy') await copy(shown.text);
    },
    async onSentIt() {
      const [person] = people;
      if (!person || !token.current) throw new Error('failed');
      setSendError(null);
      const outcome = await services
        .sendEvidenceRequests({
          requests: [
            {
              requestId: person.requestId,
              message: person.message,
              portalToken: token.current,
              ...(person.listedProfile === false && { withoutListedProfile: true }),
            },
          ],
          followUp,
          reason: auditReason,
        })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status !== 'sent') {
        setSendError(outcome.status);
        throw new Error(outcome.status);
      }
      token.current = null;
      setLink(null);
      onSent?.();
      setStatus('sent');
    },
    onBack() {
      // The link shown opens nothing while the request is a draft; a new "Copy link" replaces it.
      token.current = null;
      setLink(null);
      setSendError(null);
      setStatus('ready');
    },
    async onCopy() {
      if (link) await copy(link.text);
    },
    onCancel() {
      current.current++;
      // A draft still on its way is dropped when it lands, so the next press may open again at once.
      drafting.current = false;
      token.current = null;
      setLink(null);
      setStatus('idle');
    },
  };
  return view;
}
