import { requiredAnswered, type PortalView } from '@credalent/evidence';
import { useRef, useState } from 'react';
import { uploadDefaults, uploadFile } from '@/features/files';
import { acceptFor } from '@/features/files/domain/files.ts';
import {
  answersOf,
  initialItems,
  initialQuestions,
  PORTAL_MAX_BYTES,
  questionAnswersOf,
  type ItemState,
  type QuestionState,
  type Phase,
  type PortalModel,
} from '../domain/portal.ts';
import {
  detailsOf,
  NO_DETAILS,
  type DetailsErrors,
  type FactsDraft,
} from '@/features/candidate-apply/domain/practicalDetails.ts';
import * as actions from '../services/portal.ts';

export type PortalServices = Pick<
  typeof actions,
  'savePortalAnswers' | 'requestPortalUpload' | 'completePortalUpload' | 'portalUploadStatus'
>;
export type PortalOptions = {
  services?: PortalServices;
  account?: boolean;
  proofMessage?: PortalModel['proofMessage'] | undefined;
  prove?: (token: string) => Promise<'gone' | 'unavailable' | 'limited'>;
  sendAndLink?: PortalServices['savePortalAnswers'] | undefined;
};

/**
 * The portal's fields (AIV-P1-041): a link, a file or the interview choice per item, saved against the link or sent.
 * Each item's upload goes straight to Blob storage through the files feature's `uploadFile`, authorised by the token.
 * With no token it is a recruiter's preview (AIV-P1-038): nothing is uploaded, saved or sent.
 * From My applications (AIV-P3-013) `token` is the request's id and `services` are the signed-in candidate's actions.
 * `sendAndLink` is set for a signed-in candidate on an emailed link: it replaces the send only once they tick the consent,
 * so without it the answer goes exactly as a guest's does.
 */
export function usePortalController(
  token: string | null,
  page: PortalView,
  { services = actions, account = false, sendAndLink, prove, proofMessage = null }: PortalOptions = {},
): PortalModel {
  const [items, setItems] = useState(() => initialItems(page));
  const [questions, setQuestions] = useState(() => initialQuestions(page));
  // shortcut: the practical facts are kept in this page's state only (never browser storage, AGENTS.md 1.2) and go
  // with the send, so "Save and finish later" does not keep them; store a draft on the request if candidates lose them.
  const [facts, setFacts] = useState<FactsDraft>(NO_DETAILS);
  const [factsErrors, setFactsErrors] = useState<DetailsErrors>({});
  const [phase, setPhase] = useState<Phase>('editing');
  const [message, setMessage] = useState(proofMessage);
  const [linkConsent, setLinkConsent] = useState(false);
  // The latest upload per item: an older one's results are dropped when a newer file is chosen.
  const runs = useRef(new Map<string, number>());
  const busy = useRef(false);
  const update = (id: string, patch: Partial<ItemState>) =>
    setItems((all) => {
      const current = all[id];
      return current ? { ...all, [id]: { ...current, ...patch } } : all;
    });
  const updateQuestion = (id: string, patch: Partial<QuestionState>) =>
    setQuestions((all) => {
      const current = all[id];
      return current ? { ...all, [id]: { ...current, ...patch } } : all;
    });

  /** One file to Blob storage through the files feature, for an item or a question (`key` keeps their runs apart). */
  function upload(key: string, file: File, apply: (patch: Partial<ItemState & QuestionState>) => void) {
    if (!token) return;
    const mine = (runs.current.get(key) ?? 0) + 1;
    runs.current.set(key, mine);
    // Over 20 MB nothing is requested or uploaded; the server checks the size again.
    if (file.size > PORTAL_MAX_BYTES) return apply({ tooLarge: true, upload: { phase: 'idle' } });
    apply({ tooLarge: false, fileId: null });
    const alive = () => runs.current.get(key) === mine;
    void uploadFile(
      'portal',
      file,
      (next) => alive() && apply(next.phase === 'done' ? { upload: next, fileId: next.fileId } : { upload: next }),
      alive,
      {
        ...uploadDefaults,
        requestUpload: (input) => services.requestPortalUpload(token, input),
        completeUpload: (fileId) => services.completePortalUpload(token, fileId),
        uploadStatus: (fileId) => services.portalUploadStatus(token, fileId),
      },
    );
  }

  async function submit(send: boolean, signingIn = false) {
    // A ref, not state: two presses in one tick both see the state from before.
    if (!token || busy.current) return;
    const given = questionAnswersOf(questions);
    // Said at once: the server refuses it too (`incomplete`), but could not say which part.
    if (send && !requiredAnswered(page.questions, given)) return setPhase('questionsMissing');
    // The block's answers go only with the send, as hers (AIV-P2-163).
    const details = send && page.facts.length > 0 ? detailsOf(facts) : null;
    setFactsErrors(details?.errors ?? {});
    if (details?.errors) return setPhase('factsInvalid');
    busy.current = true;
    setPhase(send ? 'sending' : 'saving');
    const input = {
      token,
      answers: answersOf(items),
      questions: given,
      ...(details?.facts && { facts: details.facts }),
      send,
    };
    const result = await (
      send && linkConsent && sendAndLink ? sendAndLink({ ...input, linkConsent }) : services.savePortalAnswers(input)
    ).catch(() => 'failed' as const);
    if (signingIn && result === 'saved' && prove) {
      const outcome = await prove(token).catch(() => 'failed' as const);
      busy.current = false;
      if (outcome === 'unavailable') {
        setMessage(outcome);
        setPhase('editing');
      } else setPhase(outcome);
      return;
    }
    busy.current = false;
    setPhase(result);
  }

  return {
    preview: token === null,
    account,
    linkConsent: sendAndLink ? linkConsent : null,
    onLinkConsent: setLinkConsent,
    items,
    questions,
    onQuestion: updateQuestion,
    onQuestionFile: (id, file) => upload(`question:${id}`, file, (patch) => updateQuestion(id, patch)),
    facts,
    factsErrors,
    onFacts: setFacts,
    phase,
    accept: acceptFor('portal'),
    onLink: (id, link) => update(id, { link }),
    onInterview: (id, interview) => update(id, { interview }),
    onNote: (id, note) => update(id, { note }),
    login: page.login,
    proofMessage: message,
    onProve: () => void submit(false, true),
    onFile: (id, file) => upload(id, file, (patch) => update(id, patch)),
    onSave: () => void submit(false),
    onSend: () => void submit(true),
  };
}
