import { useState } from 'react';
import { usePending } from '@/features/pending';
import type {
  GroupView,
  ProblemFormView,
  ProblemInput,
  ProblemView,
  SupportFailure,
  SupportProblemDetail,
  SupportResult,
} from '../domain/support.ts';
import { answerProblem, fixProblem, groupRequest, openProblem } from '../services/support.ts';

const settled = (work: () => Promise<SupportResult>): Promise<SupportResult> =>
  work().catch(() => ({ error: 'failed' as const }));

/** "New problem": one id per opened form, so a second press or a retry opens one problem. */
export function useProblemFormController(): ProblemFormView {
  const [form, setForm] = useState<ProblemInput | null>(null);
  const [error, setError] = useState<SupportFailure | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, run] = usePending();
  return {
    open: form !== null,
    form,
    error,
    pending,
    saved,
    onOpenChange(open) {
      setError(null);
      setSaved(false);
      setForm(open ? { id: crypto.randomUUID(), title: '', text: '', subject: 'broken' } : null);
    },
    onChange: (patch) => setForm((now) => now && { ...now, ...patch }),
    onSubmit: () =>
      void run(async () => {
        if (!form) return;
        setError(null);
        const result = await settled(() => openProblem(form));
        if (result.error) return setError(result.error);
        setForm(null);
        setSaved(true);
      }),
  };
}

/** "Part of a problem" on a request. */
export function useGroupController(requestId: string): GroupView {
  const [choice, setChoice] = useState('');
  const [error, setError] = useState<SupportFailure | null>(null);
  const [pending, run] = usePending();
  const group = (problemId: string | null) =>
    void run(async () => {
      setError(null);
      setError((await settled(() => groupRequest({ requestId, problemId }))).error ?? null);
    });
  return {
    choice,
    error,
    pending,
    onChoice: setChoice,
    onAdd: () => choice && group(choice),
    onRemove: () => group(null),
  };
}

/** A problem's page: the one answer and "Mark as fixed", each behind its preview. */
export function useProblemController(problem: SupportProblemDetail): ProblemView {
  const [answer, setAnswer] = useState('');
  const [answerOpen, setAnswerOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const [result, setResult] = useState<ProblemView['result']>(null);
  const [error, setError] = useState<SupportFailure | null>(null);
  return {
    answer,
    answerOpen,
    fixOpen,
    result,
    error,
    onAnswerChange(text) {
      setAnswer(text);
      setError(null);
    },
    onAnswerOpenChange: setAnswerOpen,
    onFixOpenChange: setFixOpen,
    async onAnswer() {
      setResult(null);
      // Exactly the requests the preview named.
      const requestIds = problem.requests.filter((r) => r.status !== 'closed').map((r) => r.id);
      const sent = await answerProblem({ problemId: problem.id, text: answer, requestIds });
      if (sent.error || sent.answered === undefined || !sent.refused) {
        setError(sent.error ?? 'failed');
        throw new Error('not sent');
      }
      setResult({ answered: sent.answered, refused: sent.refused });
      // What was typed stays while a send failed, so it can go again.
      if (!sent.refused.some((r) => r.reason === 'failed')) setAnswer('');
      setAnswerOpen(false);
    },
    async onFix() {
      const fixed = await fixProblem(problem.id);
      if (fixed.error) throw new Error('not fixed');
      setFixOpen(false);
    },
  };
}
