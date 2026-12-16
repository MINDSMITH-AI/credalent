import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import type { CatalogueContent } from '@credalent/jobs';
import { useActionState, useRef, useState } from 'react';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import {
  formValues,
  guessJobType,
  initialNewJobState,
  liveErrors,
  type NewJobState,
  type NewJobValues,
} from '../domain/jobNew.ts';
import { addJob } from '../services/addJob.ts';
import { clearDraft } from '../services/draftStorage.ts';

/**
 * Add a job: the posted "Save job and rubric" action and its last result, the chosen job type (it drives the description
 * placeholder), the title as typed (step 2 names it), and Discard, shown once anything was typed (AIV-P1-382) and always
 * asking "Discard this job?" first. Until the recruiter picks a job type herself, the title she types picks it
 * (AIV-P1-165), from the job types `catalogue` offers. `detailsOpen`: she reopened the job fields that collapse once there
 * is a draft. A save moves to the saved job's scoring guide (AIV-P1-481), with one request id for the page, so a double
 * submit or a retry creates one job.
 */
export function useNewJobController(defaultJobType: string, catalogue: CatalogueContent, draftScope: string) {
  const router = useRouter();
  // Made on the first save, not on render, so the server and browser renders agree.
  // shortcut: kept in the page only, so a retry after a reload is a new id; keep it in the kept draft if that matters.
  const requestId = useRef<string | null>(null);
  const [initial] = useState(() => initialNewJobState(defaultJobType));
  const [state, action, pending] = useActionState(
    async (previous: NewJobState, form: FormData): Promise<NewJobState> => {
      // A second click queued behind the first: that job is saved, and the page is on its way to it.
      if (previous.saved) return previous;
      requestId.current ??= crypto.randomUUID();
      form.set('requestId', requestId.current);
      let next: NewJobState;
      try {
        next = await addJob(previous, form);
      } catch (error) {
        // A throw would reach the error boundary; the form is shown again with what was typed instead.
        return { errors: {}, error: saveFailure(error), saved: false, values: formValues(form) };
      }
      if (next.saved && next.jobId) {
        clearDraft(draftScope);
        // Replace, so Back never returns to an emptied Add a job; the scoring guide says "Job saved" once.
        router.replace(`${jobPageHref(next.jobId, 'rubric')}?saved=1` as Route);
      }
      return next;
    },
    initial,
  );
  // The draft this tab kept through a refresh (AIV-P1-481), shown until the first submit returns.
  const [restored, setRestored] = useState<NewJobValues | null>(null);
  const shown = restored && state === initial ? { ...state, values: restored } : state;
  const [values, setValues] = useState(shown.values);
  const [jobType, setJobType] = useState(state.values.jobType);
  const [title, setTitle] = useState(state.values.title);
  // The track drives which levels the second select offers (AIV-P1-556); the level is read from the form.
  const [seniorityTrack, setSeniorityTrack] = useState(state.values.seniorityTrack);
  const [typeChosen, setTypeChosen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  return {
    state: shown,
    action,
    pending,
    jobType,
    onJobTypeChange: (key: string) => {
      setJobType(key);
      setTypeChosen(true);
    },
    title,
    onTitleChange: (typed: string) => {
      setTitle(typed);
      const guess = typeChosen ? null : guessJobType(typed, catalogue);
      if (guess) setJobType(guess);
    },
    /** The required fields to fix, from the last save or `fromDraft`, each cleared once fixed (AIV-P1-482). */
    fieldErrors: (fromDraft?: NewJobState['errors']) =>
      liveErrors(fromDraft ?? state.errors, {
        title,
        jobType,
        seniorityTrack,
        seniorityLevel: seniorityTrack ? values.seniorityLevel : '',
      }),
    seniorityTrack,
    onSeniorityTrackChange: setSeniorityTrack,
    /** The job fields as typed, with the job type the title may have picked, for the kept draft. */
    values: { ...values, title, jobType, seniorityTrack },
    detailsOpen,
    onDetailsOpenChange: setDetailsOpen,
    dirty,
    onInput: (form: HTMLFormElement) => {
      setDirty(true);
      setValues(formValues(new FormData(form)));
    },
    /** The kept draft's job fields, after a refresh. */
    restore: (kept: NewJobValues) => {
      setRestored(kept);
      setValues(kept);
      setJobType(kept.jobType);
      setTitle(kept.title);
      setSeniorityTrack(kept.seniorityTrack ?? '');
      setTypeChosen(true);
      setDirty(true);
    },
    onCancel: () => setDiscardOpen(true),
    discardOpen,
    onDiscardOpenChange: setDiscardOpen,
    onDiscard: () => {
      clearDraft(draftScope);
      router.push('/app/jobs');
    },
  };
}
