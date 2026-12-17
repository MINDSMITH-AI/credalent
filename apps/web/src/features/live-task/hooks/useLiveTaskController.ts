import { useEffect, useState } from 'react';
import {
  POLL_MS,
  parseOptions,
  type Candidate,
  type LibraryTaskView,
  type LiveTaskModel,
  type LiveTaskPanelData,
  type LiveTaskView,
  type PanelError,
  type Preview,
  type TaskVariant,
} from '../domain/liveTask.ts';
import {
  closeTask,
  draftVariant,
  extendTask,
  refreshTasks,
  revealTask,
  saveToLibrary,
  sendTask,
  taskLibrary,
} from '../services/liveTasks.ts';

const OPEN: readonly LiveTaskView['status'][] = ['revealed', 'opened'];

/** The source as the server takes it: a library task by its id only. */
const sourceOf = ({ source }: Candidate) =>
  source.kind === 'guide' ? source : { kind: 'library' as const, taskId: source.taskId };

/**
 * The interviewer's live task panel (AIV-P2-055): preview a guide or library task, reveal it and copy its link, then
 * follow it (every 5 seconds while open), give more time or close it. Nothing is created until "Reveal and copy link",
 * and nothing here changes a score: the interviewer rates the answer on the scorecard.
 */
// shortcut: polling, not a push: one small server action every 5 s while a task is open; move to a stream if the pilot
// shows many open panels.
export function useLiveTaskController(data: LiveTaskPanelData): LiveTaskModel {
  const { interviewId } = data;
  const [tasks, setTasks] = useState(data.tasks);
  const [preview, setPreview] = useState<Candidate | null>(null);
  const [library, setLibrary] = useState<LibraryTaskView[] | null>(null);
  const [error, setError] = useState<PanelError | null>(null);
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [optionsText, setOptionsText] = useState('');
  const [sentNote, setSentNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [variant, setVariant] = useState<TaskVariant | null>(null);
  const [drafting, setDrafting] = useState(false);
  const open = tasks.some((task) => OPEN.includes(task.status));

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      // A failed poll is tried again on the next tick.
      void refreshTasks(interviewId).then(
        (outcome) => 'tasks' in outcome && setTasks(outcome.tasks),
        () => undefined,
      );
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [open, interviewId]);

  /** Runs an action; its refusal's words are shown, and a throw reads as "That did not work". */
  async function act<T extends object>(action: () => Promise<T | { error: PanelError }>): Promise<T | null> {
    setBusy(true);
    const outcome = await action().catch((): { error: PanelError } => ({ error: 'failed' }));
    setBusy(false);
    if ('error' in outcome) {
      setError(outcome.error);
      return null;
    }
    setError(null);
    return outcome;
  }

  const show = (candidate: Candidate) => {
    setPreview(candidate);
    setOptionsText('');
    setSentNote(false);
    setSaved(false);
    setError(null);
    setVariant(null);
  };

  /** The preview as the server takes it; with a variant shown, "Use this variant" sends it with the task it came from. */
  const posted = (candidate: Candidate, drafted: TaskVariant | null = null) => ({
    interviewId,
    source: drafted
      ? { kind: 'variant' as const, of: sourceOf(candidate), scenario: drafted.scenario }
      : sourceOf(candidate),
    title: candidate.title,
    aiPolicy: candidate.aiPolicy,
    minutes: candidate.minutes,
    options: parseOptions(optionsText),
  });

  return {
    canReveal: data.canReveal,
    mode: data.mode,
    consent: data.consent,
    sentNote,
    optionsText,
    onOptions: setOptionsText,
    competencies: data.competencies,
    tasks,
    preview,
    library,
    error,
    link,
    saved,
    busy,
    variant,
    drafting,
    /** "Reveal task" on the guide's task of a competency: the preview, nothing stored. */
    onReveal: (competencyId: string) => {
      const task = data.competencies.find((c) => c.competencyId === competencyId)?.guideTask;
      if (task) show({ ...task, source: { kind: 'guide', competencyId } });
    },
    onPick: async () => {
      const outcome = await act(() => taskLibrary(interviewId));
      if (outcome) setLibrary(outcome.library);
    },
    onUse: (task: LibraryTaskView) => {
      const { id, competencyId, ...shown } = task;
      show({ ...shown, source: { kind: 'library', taskId: id, competencyId } });
    },
    onChange: (patch: Partial<Preview>) => setPreview((current) => current && { ...current, ...patch }),
    onCancel: () => {
      setPreview(null);
      setVariant(null);
    },
    /** "Reveal and copy link": the one path that stores the task. Rejects on a refusal, so the card says why. */
    onConfirm: async () => {
      if (!preview) return false;
      if (data.mode === 'send') {
        const sent = await act(() => sendTask(posted(preview, variant)));
        if (!sent) throw new Error('not sent');
        setTasks(sent.tasks);
        setSentNote(true);
        setPreview(null);
        setVariant(null);
        setLibrary(null);
        return true;
      }
      const outcome = await act(() => revealTask(posted(preview, variant)));
      if (!outcome) throw new Error('not revealed');
      const url = new URL(outcome.path, window.location.origin).toString();
      const copied = await navigator.clipboard.writeText(url).then(
        () => true,
        () => false,
      );
      setLink({ url, copied });
      setTasks(outcome.tasks);
      setPreview(null);
      setVariant(null);
      setLibrary(null);
      return true;
    },
    onSaveToLibrary: async () => {
      if (!preview || preview.source.kind !== 'guide') return;
      if (await act(() => saveToLibrary(posted(preview)))) setSaved(true);
    },
    onExtend: async (attemptId: string) => {
      const outcome = await act(() => extendTask({ interviewId, attemptId }));
      if (outcome) setTasks(outcome.tasks);
    },
    /** "Make a variant for this candidate" and "Make another": nothing is stored until "Use this variant". */
    onVariant: async () => {
      if (!preview) return;
      setDrafting(true);
      const outcome = await act(() => draftVariant({ interviewId, source: sourceOf(preview) }));
      setDrafting(false);
      if (outcome) setVariant(outcome.variant);
    },
    onOriginal: () => {
      setVariant(null);
      setError(null);
    },
    onClose: async (attemptId: string) => {
      const outcome = await act(() => closeTask({ interviewId, attemptId }));
      if (outcome) {
        setTasks(outcome.tasks);
        setLink(null);
      }
    },
  };
}
