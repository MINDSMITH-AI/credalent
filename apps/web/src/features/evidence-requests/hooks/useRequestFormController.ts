import type { FactAsk, QuestionType, RequestQuestion } from '@credalent/evidence';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRef, useState } from 'react';
import { useForm, useWatch, type Resolver } from 'react-hook-form';
import {
  moved,
  newDraft,
  OPTIONS_MAX,
  questionSchema,
  toDraft,
  withQuestion,
  type QuestionDraft,
  type QuestionEditorView,
  type WordingView,
} from '../domain/questions.ts';
import { toggled, type FactsBlockView, type FactsError } from '../domain/facts.ts';
import type { RequestItemView } from '../domain/request.ts';
import * as actions from '../services/evidenceRequest.ts';

export type FormServices = Pick<
  typeof actions,
  | 'saveEvidenceRequestQuestions'
  | 'saveEvidenceRequestItemWording'
  | 'saveEvidenceRequestItemAsk'
  | 'saveEvidenceRequestFacts'
>;

/**
 * One person's draft as a form (AIV-P2-163): the recruiter's own questions and work sample, written one at a time in a
 * React Hook Form checked by the evidence module's schema, and each claim's or ask's wording. Every change is saved on
 * the draft at once (the whole list of questions, in order); nothing is sent. `load` starts it on an opened draft.
 */
export function useRequestFormController(services: FormServices = actions) {
  const [requestId, setRequestId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<RequestQuestion[]>([]);
  const [competencies, setCompetencies] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<RequestItemView[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState<QuestionEditorView['status']>(null);
  const [wordingKey, setWordingKey] = useState<string | null>(null);
  const [wording, setWording] = useState('');
  const [wordingStatus, setWordingStatus] = useState<WordingView['status']>(null);
  const [facts, setFacts] = useState<FactAsk[]>([]);
  // The opened draft's facts as ticked, and the one save running for them: a ref, so a second quick tick adds to the
  // first (AIV-P1-783). A new object per opening, so a save still running never writes another draft's facts.
  const ticked = useRef<{ requestId: string; chosen: FactAsk[]; saving: boolean } | null>(null);
  const [factsStatus, setFactsStatus] = useState<FactsBlockView['status']>(null);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  const form = useForm<QuestionDraft, unknown, RequestQuestion>({
    // The schema reads blanks as none (z.preprocess), so its input type is `unknown`; the form's values are its input.
    resolver: zodResolver(questionSchema) as unknown as Resolver<QuestionDraft, unknown, RequestQuestion>,
    mode: 'onSubmit',
    defaultValues: newDraft(''),
  });
  const watched = useWatch({ control: form.control });

  async function save(next: RequestQuestion[]): Promise<boolean> {
    if (!requestId || busy.current) return false;
    busy.current = true;
    setStatus('saving');
    const outcome = await services
      .saveEvidenceRequestQuestions({ requestId, questions: next })
      .catch(() => ({ ok: false as const, error: 'failed' as const }));
    busy.current = false;
    if (!outcome.ok) {
      setStatus(outcome.error);
      return false;
    }
    setQuestions(outcome.questions);
    setStatus('saved');
    return true;
  }

  const start = (draft: QuestionDraft) => {
    form.reset(draft);
    setEditing(draft.id);
    setStatus(null);
  };

  const editor: QuestionEditorView = {
    questions,
    competencies,
    editing,
    adding: editing !== null && !questions.some((q) => q.id === editing),
    status,
    onAdd: () => start(newDraft(crypto.randomUUID())),
    onEdit(id) {
      const found = questions.find((q) => q.id === id);
      if (found) start(toDraft(found));
    },
    onMove: (id, by) => void save(moved(questions, id, by)),
    onRemove: (id) => void save(questions.filter((q) => q.id !== id)),
    form: {
      register: form.register,
      errors: form.formState.errors,
      type: watched.type as QuestionType,
      options: (watched.options ?? []).map((o) => o ?? ''),
      minutes: watched.minutes ?? '',
      aiPolicy: watched.aiPolicy ?? '',
      onAddOption: () => {
        const options = form.getValues('options');
        if (options.length < OPTIONS_MAX) form.setValue('options', [...options, '']);
      },
      onRemoveOption: (index) =>
        form.setValue(
          'options',
          form.getValues('options').filter((_, i) => i !== index),
        ),
      onMinutes: (minutes) => form.setValue('minutes', minutes),
      onAiPolicy: (policy) => form.setValue('aiPolicy', policy),
      onSubmit: () =>
        void form.handleSubmit(async (question) => {
          if (await save(withQuestion(questions, question))) setEditing(null);
        })(),
      onCancel: () => {
        setEditing(null);
        setStatus(null);
      },
    },
  };

  const wordingView: WordingView = {
    editing: wordingKey,
    draft: wording,
    status: wordingStatus,
    onEdit(key, text) {
      setWordingKey(key);
      setWording(text);
      setWordingStatus(null);
    },
    onChange: setWording,
    async onSave() {
      if (!requestId || !wordingKey || busy.current) return;
      busy.current = true;
      setWordingStatus('saving');
      const outcome = await services
        .saveEvidenceRequestItemWording({ requestId, competencyId: wordingKey, wording })
        .catch(() => ({ ok: false as const, error: 'failed' as const }));
      busy.current = false;
      if (!outcome.ok) return setWordingStatus(outcome.error);
      setItems((all) => all.map((i) => (i.key === wordingKey ? { ...i, text: outcome.wording, worded: true } : i)));
      setWordingKey(null);
      setWordingStatus('saved');
    },
    onCancel: () => {
      setWordingKey(null);
      setWordingStatus(null);
    },
    async onAskFor(key, asksFor) {
      if (!requestId || busy.current) return;
      busy.current = true;
      setWordingStatus('saving');
      const outcome = await services
        .saveEvidenceRequestItemAsk({ requestId, competencyId: key, asksFor })
        .catch(() => ({ ok: false as const, error: 'failed' as const }));
      busy.current = false;
      if (!outcome.ok) return setWordingStatus(outcome.error);
      setItems((all) =>
        all.map(({ asksFor: was, ...i }) =>
          i.key === key ? { ...i, ...(asksFor && { asksFor }) } : { ...i, ...(was && { asksFor: was }) },
        ),
      );
      setWordingStatus('saved');
    },
  };

  const factsView: FactsBlockView = {
    chosen: facts,
    status: factsStatus,
    async onToggle(part, on) {
      const draft = ticked.current;
      if (!draft) return;
      let kept = draft.chosen;
      draft.chosen = toggled(kept, part, on);
      setFacts(draft.chosen);
      // The save already running sends this tick next.
      if (draft.saving) return;
      draft.saving = true;
      setFactsStatus('saving');
      let sent: FactAsk[];
      let error: FactsError | null = null;
      do {
        sent = draft.chosen;
        const outcome = await services
          .saveEvidenceRequestFacts({ requestId: draft.requestId, facts: sent })
          .catch(() => ({ ok: false as const, error: 'failed' as const }));
        if (outcome.ok) kept = sent;
        else error = outcome.error;
      } while (error === null && draft.chosen !== sent);
      draft.saving = false;
      // What is stored is what is ticked, after a refusal too.
      draft.chosen = kept;
      if (ticked.current !== draft) return;
      setFacts(kept);
      setFactsStatus(error ?? 'saved');
    },
  };

  return {
    editor,
    wording: wordingView,
    facts: factsView,
    items,
    /** Starts the form on one opened draft. */
    load(draft: {
      requestId: string;
      items?: RequestItemView[];
      questions?: RequestQuestion[];
      competencies?: { id: string; name: string }[];
      facts?: FactAsk[];
    }) {
      setRequestId(draft.requestId);
      setItems(draft.items ?? []);
      setQuestions(draft.questions ?? []);
      setCompetencies(draft.competencies ?? []);
      setFacts(draft.facts ?? []);
      ticked.current = { requestId: draft.requestId, chosen: draft.facts ?? [], saving: false };
      setFactsStatus(null);
      setEditing(null);
      setStatus(null);
      setWordingKey(null);
      setWordingStatus(null);
    },
  };
}
