import type { PortalView } from '@credalent/evidence';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { uploadDefaults, uploadFile } from '@/features/files';
import { useLeaveGuard } from '@/features/forms';
import { acceptFor } from '@/features/files/domain/files.ts';
import {
  answersOf,
  initialItems,
  initialQuestions,
  missingOf,
  NOTHING_MISSING,
  openRest,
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

const subscribeNever = () => () => {};

/** What a candidate gave in the fields, to tell what is not saved yet; an upload's progress is not part of it. */
const given = (items: Record<string, ItemState>, questions: Record<string, QuestionState>) =>
  JSON.stringify([items, questions], (key, value: unknown) =>
    key === 'upload' || key === 'tooLarge' ? undefined : value,
  );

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
  const [saved, setSaved] = useState(() => given(initialItems(page), initialQuestions(page)));
  const [linkConsent, setLinkConsent] = useState(false);
  // Once a send found something missing, each missing field is marked until it is given (AIV-P2-165).
  const [checked, setChecked] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const [declined, setDeclined] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // AIV-P1-777: a field can hold a value the state never heard of (the browser refilling it on Back, where the field
  // keeps its own autoComplete). False on the server and while hydrating, then true: that second render writes every
  // field from state again.
  const ready = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  useEffect(() => {
    if (focusTick === 0) return;
    // The first invalid field, or the first control of a marked group (a choice, a file), in the page's order.
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]');
    (first?.matches('input, textarea, select, button')
      ? first
      : first?.querySelector<HTMLElement>('input:not([hidden]), textarea, select, button')
    )?.focus();
  }, [focusTick]);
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

  // AIV-P1-777: leaving asks first while something is not saved. Once sent there is nothing left to lose.
  const dirty =
    token !== null &&
    !['sent', 'linkCode', 'linkRefused', 'answered'].includes(phase) &&
    (given(items, questions) !== saved ||
      // Never saved: the practical facts go only with the send.
      JSON.stringify(facts) !== JSON.stringify(NO_DETAILS) ||
      [...Object.values(items), ...Object.values(questions)].some(
        (field) => field.upload.phase === 'uploading' || field.upload.phase === 'checking',
      ));
  const guard = useLeaveGuard(dirty);

  async function submit(send: boolean, signingIn = false) {
    // A ref, not state: two presses in one tick both see the state from before.
    if (!token || busy.current) return;
    const answered = questionAnswersOf(questions);
    // As pressed: what is typed while this saves stays unsaved.
    const sending = given(items, questions);
    // Said at once, at each field: the server refuses it too (`incomplete`), but could not say which part.
    const gaps = send ? missingOf(page, items, questions) : NOTHING_MISSING;
    if (gaps.items.length > 0 || gaps.questions.length > 0) {
      setChecked(true);
      setFocusTick((n) => n + 1);
      return setPhase(gaps.items.length > 0 ? 'incomplete' : 'questionsMissing');
    }
    // The block's answers go only with the send, as hers (AIV-P2-163).
    const details = send && page.facts.length > 0 ? detailsOf(facts) : null;
    setFactsErrors(details?.errors ?? {});
    if (details?.errors) {
      setFocusTick((n) => n + 1);
      return setPhase('factsInvalid');
    }
    busy.current = true;
    setPhase(send ? 'sending' : 'saving');
    const input = {
      token,
      answers: answersOf(items),
      questions: answered,
      ...(details?.facts && { facts: details.facts }),
      send,
    };
    const result = await (
      send && linkConsent && sendAndLink ? sendAndLink({ ...input, linkConsent }) : services.savePortalAnswers(input)
    ).catch(() => 'failed' as const);
    if (result === 'saved') setSaved(sending);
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

  const rest = openRest(page, items, questions);
  /** Each stays its own choice on the page: any of them may be changed before the send. */
  function declineRest() {
    for (const id of rest.items) update(id, { interview: true });
    for (const id of rest.questions) updateQuestion(id, { declined: true });
    setDeclined(rest.items.length + rest.questions.length);
    if (phase === 'incomplete' || phase === 'questionsMissing') setPhase('editing');
    // The button goes with its last item, so focus moves on to the send.
    formRef.current?.querySelector<HTMLElement>('button[type="submit"]')?.focus();
  }

  return {
    preview: token === null,
    ready,
    account,
    linkConsent: sendAndLink ? linkConsent : null,
    onLinkConsent: setLinkConsent,
    items,
    questions,
    guard,
    onQuestion: updateQuestion,
    onQuestionFile: (id, file) => upload(`question:${id}`, file, (patch) => updateQuestion(id, patch)),
    facts,
    factsErrors,
    onFacts: setFacts,
    phase,
    missing: checked ? missingOf(page, items, questions) : NOTHING_MISSING,
    formRef,
    accept: acceptFor('portal'),
    rest: { open: rest.items.length + rest.questions.length, declined, onDecline: declineRest },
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
