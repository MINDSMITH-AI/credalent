import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AUTOSAVE_MS,
  type AnswerFormat,
  type TaskPage,
  type TaskPageModel,
  type TaskResult,
} from '../domain/liveTask.ts';
import { assistantAction, taskLinkAction } from '../services/taskLink.ts';

/** A throw (the network) reads as a failed save: the page keeps the words and tries again. */
const call = (input: Parameters<typeof taskLinkAction>[0]) =>
  taskLinkAction(input).catch((): TaskResult => ({ status: 'failed' }));
// The interview page's task (AIV-P2-102) rides the same actions, its link's token the credential.
const as = (via: 'page' | undefined) => (via ? { via } : {});

/**
 * The candidate's live task page (AIV-P2-055). On load the page's script starts the time box; the answer is saved every
 * 15 seconds (which also brings any extra time the interviewer gave) and once more when the time ends. It sends the
 * answer text, its format and the disclosure only: no focus, tab, paste or keystroke is watched or sent.
 */
export function useTaskPageController(token: string, initial: TaskPage, via?: 'page'): TaskPageModel {
  const [page, setPage] = useState(initial);
  const [answer, setAnswer] = useState(initial.answer);
  const [format, setFormat] = useState<AnswerFormat>(initial.answerFormat);
  const [disclosure, setDisclosure] = useState(initial.disclosure);
  const [remainingMs, setRemainingMs] = useState(initial.remainingMs);
  const [ended, setEnded] = useState<TaskPageModel['ended']>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<TaskPageModel['problem']>(null);
  const [prompt, setPrompt] = useState('');
  const [assistant, setAssistant] = useState<TaskPageModel['assistant']>('idle');
  // Refs, not state: the timers read the latest words, and a deadline set from the server's figure.
  const latest = useRef({ answer, format, disclosure });
  const deadline = useRef<number | null>(null);
  const done = useRef(false);
  useEffect(() => {
    latest.current = { answer, format, disclosure };
  }, [answer, format, disclosure]);

  /** Takes the server's answer: the page with the time left, or how it ended. */
  const settle = useCallback((result: TaskResult) => {
    if (done.current) return;
    if (result.status === 'open') {
      setPage(result.page);
      if (result.page.opened) deadline.current = Date.now() + result.page.remainingMs;
      setRemainingMs(result.page.remainingMs);
      setProblem(null);
    } else if (result.status === 'sent' || result.status === 'gone') {
      done.current = true;
      setEnded(result.status);
    } else setProblem(result.status);
  }, []);

  const send = useCallback(
    async (op: 'save' | 'submit') => {
      setSaving(true);
      settle(await call({ token, op, ...latest.current, ...as(via) }));
      setSaving(false);
    },
    [token, settle, via],
  );

  // Starts the time box once the task is in front of the candidate (never on the server's GET), then saves every 15 s.
  useEffect(() => {
    void call({ token, op: 'start', ...as(via) }).then(settle);
    const timer = setInterval(() => !done.current && void send('save'), AUTOSAVE_MS);
    return () => clearInterval(timer);
  }, [token, settle, send, via]);

  // The counter, and the end of the time box: the words so far are sent and the page says so.
  useEffect(() => {
    const timer = setInterval(() => {
      if (deadline.current === null || done.current) return;
      const left = Math.max(0, deadline.current - Date.now());
      setRemainingMs(left);
      if (left > 0) return;
      deadline.current = null;
      // Sent, or already closed by the server's own clock: either way the last saved answer is the one sent.
      void call({ token, op: 'submit', ...latest.current, ...as(via) }).then(() => {
        done.current = true;
        setEnded('timeUp');
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [token, via]);

  return {
    page,
    answer,
    format,
    disclosure,
    remainingMs,
    ended,
    saving,
    problem,
    onAnswer: setAnswer,
    onFormat: setFormat,
    onDisclosure: setDisclosure,
    onSubmit: () => void send('submit'),
    onAskForTime: () => void call({ token, op: 'ask', ...as(via) }).then(settle),
    prompt,
    assistant,
    onPrompt: setPrompt,
    /**
     * One prompt to the AI helper (AIV-P2-056): its reply joins the trail; a refusal (a 403: the link closed meanwhile,
     * which the next save shows) or a failure keeps the words and reads "unavailable".
     */
    onAsk: () => {
      if (!prompt.trim() || assistant === 'asking') return;
      setAssistant('asking');
      void assistantAction({ token, prompt, ...as(via) })
        .catch(() => ({ status: 'unavailable' as const }))
        .then((outcome) => {
          if ('page' in outcome) settle({ status: 'open', page: outcome.page });
          if (outcome.status === 'answered') setPrompt('');
          setAssistant(
            outcome.status === 'allowance_used'
              ? 'allowance_used'
              : outcome.status === 'answered'
                ? 'idle'
                : 'unavailable',
          );
        });
    },
  };
}
