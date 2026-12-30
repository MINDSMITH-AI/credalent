import { useState } from 'react';
import { usePending } from '@/features/pending';
import { usePolling } from '@/features/polling';
import {
  OWN_CODE_MINUTES,
  OWN_TASK_MINUTES,
  POLL_MS,
  parseOptions,
  type Candidate,
  type LibraryTaskView,
  type LiveTaskModel,
  type LiveTaskPanelData,
  type LiveTaskView,
  type OwnCodeFile,
  type PanelError,
  type PreviewPatch,
  type TaskVariant,
} from '../domain/liveTask.ts';
import {
  closeTask,
  draftVariant,
  extendTask,
  ownCodeFiles,
  refreshTasks,
  revealTask,
  saveToLibrary,
  sendTask,
  taskLibrary,
} from '../services/liveTasks.ts';

const OPEN: readonly LiveTaskView['status'][] = ['revealed', 'opened'];

/** The source a variant may start from, as the server takes it: a library task by its id only, own code by its evidence item. */
const originOf = (source: Exclude<Candidate['source'], { kind: 'own' }>) =>
  source.kind === 'guide'
    ? source
    : source.kind === 'library'
      ? { kind: source.kind, taskId: source.taskId }
      : { kind: source.kind, itemId: source.itemId, finding: source.finding, question: source.question };

/** The source as the server takes it; the interviewer's own task with its words. */
const sourceOf = ({ source, scenario }: Candidate) =>
  source.kind === 'own' ? { ...source, scenario } : originOf(source);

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
  const [ownCode, setOwnCode] = useState<OwnCodeFile[] | null>(null);
  const [error, setError] = useState<PanelError | null>(null);
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [optionsText, setOptionsText] = useState('');
  const [sentNote, setSentNote] = useState(false);
  const [busy, run] = usePending();
  const [variant, setVariant] = useState<TaskVariant | null>(null);
  const [drafting, setDrafting] = useState(false);
  const open = tasks.some((task) => OPEN.includes(task.status));

  // A failed poll is tried again on the next tick.
  usePolling(
    open,
    async () => {
      const outcome = await refreshTasks(interviewId);
      if ('tasks' in outcome) setTasks(outcome.tasks);
    },
    POLL_MS,
  );

  /** Runs an action; its refusal's words are shown, and a throw reads as "That did not work". */
  async function act<T extends object>(action: () => Promise<T | { error: PanelError }>): Promise<T | null> {
    const outcome = await run(() => action().catch((): { error: PanelError } => ({ error: 'failed' })));
    if (!outcome) return null;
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
    source:
      drafted && candidate.source.kind !== 'own'
        ? { kind: 'variant' as const, of: originOf(candidate.source), scenario: drafted.scenario }
        : sourceOf(candidate),
    title: candidate.title,
    aiPolicy: candidate.aiPolicy,
    minutes: candidate.minutes,
    options: parseOptions(optionsText),
  });

  return {
    canReveal: data.canReveal,
    mode: data.mode,
    sendTo: data.sendTo,
    sentNote,
    optionsText,
    onOptions: setOptionsText,
    competencies: data.competencies,
    tasks,
    preview,
    library,
    ownCode,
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
    onOwnCode: async () => {
      const outcome = await act(() => ownCodeFiles(interviewId));
      if (outcome) setOwnCode(outcome.files);
    },
    onExplain: ({ itemId, finding, competencyId, question, ...code }, title) =>
      show({
        title,
        scenario: question,
        aiPolicy: 'not_allowed',
        minutes: OWN_CODE_MINUTES,
        code,
        source: { kind: 'explain_own_code', itemId, finding, question, competencyId },
      }),
    onWrite: () => {
      const first = data.competencies.find((c) => !c.other);
      if (first)
        show({
          title: '',
          scenario: '',
          aiPolicy: 'not_allowed',
          minutes: OWN_TASK_MINUTES,
          source: { kind: 'own', competencyId: first.competencyId },
        });
    },
    onChange: ({ competencyId, ...patch }: PreviewPatch) =>
      setPreview(
        (current) =>
          current && {
            ...current,
            ...patch,
            ...(competencyId && current.source.kind === 'own' && { source: { ...current.source, competencyId } }),
          },
      ),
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
        setOwnCode(null);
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
      setOwnCode(null);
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
      if (!preview || preview.source.kind === 'own') return;
      const { source } = preview;
      setDrafting(true);
      const outcome = await act(() => draftVariant({ interviewId, source: originOf(source) }));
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
