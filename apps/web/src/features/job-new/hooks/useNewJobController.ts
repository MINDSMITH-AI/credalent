import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import type { CatalogueContent } from '@credalent/jobs';
import { useActionState, useRef, useState, useTransition } from 'react';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { DetailsRead, DraftResult } from '../domain/draft.ts';
import { stillFromFile, type ReadFileResult } from '../domain/jobFile.ts';
import {
  DESCRIPTION_ID,
  FORM_ID,
  formValues,
  guessJobType,
  initialNewJobState,
  liveErrors,
  type NewJobState,
  type NewJobValues,
} from '../domain/jobNew.ts';
import { addJob } from '../services/addJob.ts';
import { clearDraft } from '../services/draftStorage.ts';
import { readJobDescription } from '../services/readJobDescription.ts';

/**
 * Add a job: the posted "Save job and rubric" action and its last result, the chosen job type (it drives the description
 * placeholder), the title as typed (step 2 names it), and Discard, shown once anything was typed (AIV-P1-382) and always
 * asking "Discard this job?" first. With no job type yet (none preselected, picked or drafted), the title she types
 * picks it (AIV-P1-165), from the job types `catalogue` offers. `detailsOpen`: she reopened the job fields that collapse once there
 * is a draft. A save moves to the saved job's scoring guide (AIV-P1-481), with one request id for the page, so a double
 * submit or a retry creates one job.
 */
export function useNewJobController(defaultJobType: string, catalogue: CatalogueContent, draftScope: string) {
  const router = useRouter();
  // Made on the first save, not on render, so the server and browser renders agree.
  // shortcut: kept in the page only, so a retry after a reload is a new id; keep it in the kept draft if that matters.
  const requestId = useRef<string | null>(null);
  // The file and the text it filled the box with; the file is saved only while the box still holds that text.
  const sourceFile = useRef<{ file: File; text: string } | null>(null);
  const [initial] = useState(() => initialNewJobState(defaultJobType));
  const [state, action, pending] = useActionState(
    async (previous: NewJobState, form: FormData): Promise<NewJobState> => {
      // A second click queued behind the first: that job is saved, and the page is on its way to it.
      if (previous.saved) return previous;
      requestId.current ??= crypto.randomUUID();
      form.set('requestId', requestId.current);
      // The file the description was read from goes with the save, and is stored only when the job is (AIV-P1-670).
      if (sourceFile.current) form.set('sourceFile', sourceFile.current.file);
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
  const [seniorityLevel, setSeniorityLevel] = useState(state.values.seniorityLevel);
  // A type already there (the workspace's, the recruiter's, a draft's) is never replaced by the title; only its own guess is.
  const [typeKept, setTypeKept] = useState(state.values.jobType !== '');
  const [descriptionMissing, setDescriptionMissing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  // AIV-P1-670: a dropped file's message, what reading the description gave, and whether the job card shows before a draft.
  const [fileStatus, setFileStatus] = useState<Exclude<ReadFileResult['status'], 'read'> | null>(null);
  const [reading, startReading] = useTransition();
  const [details, setDetails] = useState<DetailsRead | null>(null);
  const [detailsNeeded, setDetailsNeeded] = useState(false);
  return {
    /** A file's text fills the description box and stays editable; one that cannot be read changes nothing (AIV-P1-670). */
    onFile: (file: File) => {
      setFileStatus(null);
      const data = new FormData();
      data.set('file', file);
      startReading(async () => {
        let result: Awaited<ReturnType<typeof readJobDescription>>;
        try {
          result = await readJobDescription(data);
        } catch {
          result = { status: 'unreadable' };
        }
        if (result.status !== 'read') return setFileStatus(result.status);
        const box = document.getElementById(DESCRIPTION_ID) as HTMLTextAreaElement | null;
        if (!box) return;
        box.value = result.text;
        sourceFile.current = { file, text: result.text };
        // The form's own input handler keeps the draft and the values, as for typing.
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.focus();
      });
    },
    /** Why the last file could not be read; the page words it. */
    fileStatus,
    reading,
    /** Reading the description's details is asked once, with the first draft. */
    extract: details === null,
    detailsNeeded,
    detailsUnavailable: details?.status === 'unavailable',
    salaryNotRead: details?.status === 'read' && details.salaryUnreadable === true,
    /**
     * What a draft read from the description fills in on the job card: only what the recruiter has not typed (AIV-P1-670),
     * and the job type it drafted for until she picks one.
     */
    onDraftResult: (result: DraftResult) => {
      const read =
        result.status === 'drafted' ? result.details : result.status === 'needsJobType' ? result.details : null;
      // Whatever a draft answered, the card shows: a failed one still lets the recruiter fill the job in (AIV-P1-670).
      setDetailsNeeded(result.status !== 'idle' && result.status !== 'empty');
      if (!read) return;
      setDetails(read);
      const el = document.getElementById(FORM_ID) as HTMLFormElement | null;
      if (el && read.status === 'read')
        for (const [name, value] of Object.entries(read.values)) {
          // Held in state, not in the page: the level's select shows only once the track is set.
          if (name === 'seniorityTrack' || name === 'seniorityLevel') continue;
          const field = el.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
          if (!field || field.value) continue;
          field.value = value;
          // As if chosen or typed: a Select shows it, and the fields' own messages and the kept draft follow (AIV-P1-775).
          field.dispatchEvent(new Event('change', { bubbles: true }));
          field.dispatchEvent(new Event('input', { bubbles: true }));
          // A day read from the text can be wrong or gone by: the card opens so she sees it before saving.
          if (name === 'applicationsCloseOn') setDetailsOpen(true);
        }
      if (el) setValues(formValues(new FormData(el)));
      if (read.status === 'read' && read.values.title && !title.trim()) setTitle(read.values.title);
      if (read.status === 'read' && read.values.seniorityTrack && !seniorityTrack) {
        setSeniorityTrack(read.values.seniorityTrack);
        setSeniorityLevel(read.values.seniorityLevel ?? '');
      }
      if (result.status === 'drafted') {
        if (!typeKept) setJobType(result.jobType);
        setTypeKept(true);
      }
    },
    state: shown,
    action,
    pending,
    jobType,
    onJobTypeChange: (key: string) => {
      setJobType(key);
      setTypeKept(true);
    },
    title,
    onTitleChange: (typed: string) => {
      setTitle(typed);
      const guess = typeKept ? null : guessJobType(typed, catalogue);
      if (guess) setJobType(guess);
    },
    /** The required fields to fix, from the last save or `fromDraft`, each cleared once fixed (AIV-P1-482). */
    fieldErrors: (fromDraft?: NewJobState['errors']) =>
      liveErrors(fromDraft ?? state.errors, {
        title,
        jobType,
        seniorityTrack,
        seniorityLevel: seniorityTrack ? seniorityLevel : '',
      }),
    seniorityTrack,
    // A new track starts with no level: a level of the other track is never kept.
    onSeniorityTrackChange: (track: string) => {
      setSeniorityTrack(track);
      setSeniorityLevel('');
    },
    seniorityLevel,
    onSeniorityLevelChange: setSeniorityLevel,
    /** The job fields as typed, with the job type the title may have picked, for the kept draft. */
    values: { ...values, title, jobType, seniorityTrack, seniorityLevel },
    detailsOpen,
    onDetailsOpenChange: setDetailsOpen,
    dirty,
    /** "Draft competencies" with an empty box: says so beside it and returns false, so nothing is asked. */
    checkDescription: (form: HTMLFormElement) => {
      const missing = !formValues(new FormData(form)).description.trim();
      setDescriptionMissing(missing);
      if (missing) (form.elements.namedItem('description') as HTMLTextAreaElement | null)?.focus();
      return !missing;
    },
    descriptionMissing,
    onInput: (form: HTMLFormElement) => {
      setDirty(true);
      const next = formValues(new FormData(form));
      if (next.description.trim()) setDescriptionMissing(false);
      // An emptied or edited description no longer comes from the file that filled it: that file is not saved with the job.
      if (sourceFile.current && !stillFromFile(next.description, sourceFile.current.text)) sourceFile.current = null;
      setValues(next);
    },
    /** The kept draft's job fields, after a refresh. */
    restore: (kept: NewJobValues) => {
      setRestored(kept);
      setValues(kept);
      setJobType(kept.jobType);
      setTitle(kept.title);
      setSeniorityTrack(kept.seniorityTrack ?? '');
      setSeniorityLevel(kept.seniorityLevel ?? '');
      setTypeKept(true);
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
