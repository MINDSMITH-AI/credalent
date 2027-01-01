import {
  nothingAssessed,
  unexplained,
  type DraftCompetency,
  type Mark,
  type Rating,
  type Recommendation,
  type ScorecardDraft,
} from '@credalent/interviews';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { guardLeaving } from '@/features/forms';
import { JOB_GONE } from '@/features/interviews/domain/origin.ts';
import { othersOf, startingDraft, unratedCount, type ScorecardData, type SubmitOutcome } from '../domain/scorecard.ts';
import { saveScorecardDraft } from '../services/saveDraft.ts';
import { submitScorecard } from '../services/submitScorecard.ts';

/** How long after the last change the draft saves itself. */
const AUTOSAVE_MS = 1500;

/**
 * The scorecard form (AIV-P2-004): the draft the page read, kept in one object, saved by itself a moment after each
 * change and by "Save and close". "Submit scorecard" (AIV-P2-006) checks that at least one competency is rated or
 * marked as not tested (AIV-P1-165 §12: rate only what was tested), with a note for each rating (AIV-P1-274), saves
 * the draft, then submits it with the preview the person saw: only the submit changes the assessment, and a failed one
 * leaves the saved draft as it was.
 */
// One object in useState, not React Hook Form: the form's rules are the interviews module's pure functions over the
// draft, the same ones the server runs, and React Hook Form is not a dependency of this app (AGENTS.md 4, 6.1).
export function useScorecardController(data: ScorecardData, back = '/app/interviews') {
  const router = useRouter();
  const [draft, setDraft] = useState(data.draft);
  // SAFETY: kept with the draft it came with: a refresh reads the interview again, while the form keeps these words.
  const [interviewerUserId] = useState(data.interviewerUserId);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'newInterviewer'>('idle');
  // Typed and not stored yet: closing the tab asks first, and a link saves before it leaves (AIV-P1-784).
  const [dirty, setDirty] = useState(false);
  // "Submit scorecard" was chosen: from then on the form says what still blocks it.
  const [checked, setChecked] = useState(false);
  const [outcome, setOutcome] = useState<SubmitOutcome | 'submitting' | null>(null);
  // "3 of 7 competencies are not rated. Submit anyway?", or no recommendation is chosen: the preview id to submit with
  // once confirmed (AIV-P1-172, AIV-P1-784).
  const [unratedAsk, setUnratedAsk] = useState<{ previewId: string | null } | null>(null);
  // "This interview is scheduled for Wed 16 Dec, 10:30. Submit the scorecard now?": the preview id to carry on with (AIV-P1-487).
  const [earlyAsk, setEarlyAsk] = useState<{ previewId: string | null } | null>(null);
  // The first rated competency with no note when a submit was refused for it: its note takes the focus (AIV-P1-274).
  const [focusNote, setFocusNote] = useState<string | null>(null);
  // Every check passed: the preview card asks for the person's confirmation before anything is sent (AIV-P1-387).
  const [confirming, setConfirming] = useState<{ previewId: string | null } | null>(null);
  const latest = useRef(draft);
  // "Other competencies in this job" are optional: never counted as "not rated" (AIV-P1-473).
  const others = othersOf(data.competencies);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef<Promise<unknown>>(undefined);

  const save = async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setSaving('saving');
    // shortcut: a scorecard opened on a closed job looks editable until its first save is refused (the job's page then
    // says the changes were not saved, AIV-P1-766); open it read-only if interviewers report it.
    // SAFETY: one save at a time: an older draft still on its way could land after this one and replace it (AIV-P1-801).
    while (running.current) await running.current;
    setSaving('saving');
    const sent = latest.current;
    // A throw would reach the error boundary and take the typed notes with it.
    const sending = saveScorecardDraft({
      interviewId: data.interviewId,
      draft: sent,
      interviewerUserId,
    }).catch(() => false as const);
    running.current = sending;
    const saved = await sending;
    running.current = undefined;
    setSaving(
      saved === true ? 'saved' : saved === false ? 'failed' : saved === 'newInterviewer' ? 'newInterviewer' : 'idle',
    );
    // Stored, or refused for good (the form says why): either way there is nothing left to wait for.
    if (saved !== false && latest.current === sent) setDirty(false);
    // Submitted from another tab, or by a request that answered after it had committed, or cancelled: the form says
    // which, and the page reads the closed interview.
    if (saved === 'submitted' || saved === 'closed') {
      setOutcome(saved === 'submitted' ? 'already' : 'closed');
      router.refresh();
    }
    // Access to the job was lost while the page was open: no retry can work, and Interviews says what was not saved
    // (AIV-P1-710). The same for "Save and close", an autosave and a submit.
    if (saved === 'gone') router.push(JOB_GONE as Route);
    return saved;
  };

  // Closing or reloading the tab gets the browser's own prompt; a link saves first and stays, saying so, when that fails.
  // Pressed again with nothing changed since, it leaves: the person has been told.
  const told = useRef<ScorecardDraft | null>(null);
  // No dependency list: the guard calls this render's functions, and listening again costs nothing.
  useEffect(() =>
    dirty
      ? guardLeaving((href) => {
          if (told.current === latest.current) return router.push(href as Route);
          told.current = latest.current;
          void saveAndGo(href);
        })
      : undefined,
  );

  // Leaving with Back within the autosave delay still saves what was typed.
  useEffect(
    () => () => {
      if (timer.current === undefined) return;
      clearTimeout(timer.current);
      const last = { interviewId: data.interviewId, draft: latest.current, interviewerUserId };
      // After a save still on its way, as every other one; at once with none, before the page is gone.
      void (running.current ? running.current.then(() => saveScorecardDraft(last)) : saveScorecardDraft(last)).catch(
        () => false,
      );
    },
    [data.interviewId, interviewerUserId],
  );

  const change = (next: ScorecardDraft) => {
    latest.current = next;
    setDraft(next);
    setDirty(true);
    setFocusNote(null);
    // Both were asked about the draft before this change.
    setUnratedAsk(null);
    setConfirming(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  };
  const changeCompetency = (competencyId: string, edit: (competency: DraftCompetency) => DraftCompetency) =>
    change({
      ...latest.current,
      competencies: latest.current.competencies.map((c) => (c.competencyId === competencyId ? edit(c) : c)),
    });

  // The page read new questions (a guide, or those just suggested, AIV-P1-784): they join the form with every note,
  // rating and mark kept, unsaved ones included.
  const asked = JSON.stringify(data.competencies.map((c) => [c.competencyId, c.questions.map((q) => q.text)]));
  const shown = useRef(asked);
  useEffect(() => {
    if (shown.current === asked || !data.canEdit) return;
    // SAFETY: never fewer competencies than the form holds (a newer scoring guide reads as none): that would save it empty.
    if (!latest.current.competencies.every((c) => data.competencies.some((d) => d.competencyId === c.competencyId)))
      return;
    shown.current = asked;
    change(startingDraft(data.competencies, latest.current));
  });

  const blocked = checked && nothingAssessed(draft);
  const noNote = checked ? unexplained(draft) : [];
  return {
    draft,
    interviewerUserId,
    saving,
    /** Nothing is rated or marked as not tested, once "Submit scorecard" was chosen. */
    blocked,
    /** Rated competencies with no note, once "Submit scorecard" was chosen. */
    noNote,
    focusNote,
    /** How the last submit ended; `submitting` while it runs. */
    outcome,
    /** The preview card is open: `onConfirm` submits, `onCancelConfirm` goes back to the form. */
    confirming: confirming !== null,
    onConfirm: () => send(confirming?.previewId ?? null),
    onCancelConfirm: () => setConfirming(null),
    onRate: (competencyId: string, rating: Rating) => changeCompetency(competencyId, (c) => ({ ...c, rating })),
    onNote: (competencyId: string, note: string) => changeCompetency(competencyId, (c) => ({ ...c, note })),
    /** Marks one question; the same mark again clears it. A question has one mark at a time (Not asked, Not answered or Asked and answered). */
    onMark: (competencyId: string, index: number, mark: Mark) =>
      changeCompetency(competencyId, (c) => ({
        ...c,
        questions: c.questions.map((q, i) => (i === index ? { ...q, mark: q.mark === mark ? null : mark } : q)),
      })),
    onRecommend: (recommendation: Recommendation) => change({ ...latest.current, recommendation }),
    /**
     * The meeting summary filled `competencyIds` (AIV-P2-097): their rating and note from the stored `filled` draft, the
     * form's own questions, marks and unsaved edits kept; then it saves itself as after any change.
     */
    onFilled: (filled: ScorecardDraft, competencyIds: readonly string[]) =>
      change({
        ...latest.current,
        competencies: latest.current.competencies.map((c) => {
          const from = competencyIds.includes(c.competencyId)
            ? filled.competencies.find((f) => f.competencyId === c.competencyId)
            : undefined;
          return from ? { ...c, rating: from.rating, note: from.note } : c;
        }),
      }),
    onSaveAndClose: () => saveAndGo(back),
    /** Saves, then opens `href` (AIV-P1-196): the next page reads the draft, so the last change is in it first. */
    onSaveAndGo: saveAndGo,
    /** Saves, then runs `go`: what leaves the page reads the draft. */
    onSaveThen: saveThen,
    /** What "Submit anyway?" asks about while it waits for the person; null otherwise. */
    unrated: unratedAsk && {
      count: unratedCount(draft, others),
      of: draft.competencies.length - others.size,
      noRecommendation: draft.recommendation === null,
    },
    /** The interview has not started yet: the ask comes before anything else is checked; null otherwise. */
    early: earlyAsk && data.scheduledAt,
    onNotYet: () => setEarlyAsk(null),
    onSubmitNow: () => submit(earlyAsk?.previewId ?? null, false, true),
    /** "Rate them": back to the form, nothing submitted. */
    onRateThem: () => setUnratedAsk(null),
    /** "Submit anyway": submits with the preview shown when "Submit scorecard" was chosen. */
    onSubmitAnyway: () => submit(unratedAsk?.previewId ?? null, true, true),
    /** `previewId`: the preview shown for the ratings now, null with none rated (or none shown yet). */
    onSubmit: (previewId: string | null) => submit(previewId, false, false),
  };

  function saveAndGo(href: string) {
    return saveThen(() => router.push(href as Route));
  }

  async function saveThen(go: () => void) {
    // A page that read the draft before this save would autosave its older copy over it, so a change made while the
    // save ran is saved too before leaving.
    for (;;) {
      const sent = latest.current;
      if ((await save()) !== true) return;
      if (latest.current === sent) return go();
    }
  }

  async function submit(previewId: string | null, unratedConfirmed: boolean, earlyConfirmed: boolean) {
    setChecked(true);
    setUnratedAsk(null);
    setEarlyAsk(null);
    setConfirming(null);
    if (nothingAssessed(latest.current)) return setOutcome(null);
    const [noteless] = unexplained(latest.current);
    if (noteless) {
      setFocusNote(noteless);
      setOutcome('incomplete');
      // Not submitted, but saved, and it says so beside the error (AIV-P1-288).
      return void save();
    }
    // SAFETY: a scorecard for an interview that has not happened yet is sent only once the person says so (AIV-P1-487).
    if (!earlyConfirmed && data.scheduledAt && new Date(data.scheduledAt) > new Date())
      return setEarlyAsk({ previewId });
    // SAFETY: a competency left unrated stays a gap, and a missing recommendation is named; nothing is submitted until
    // the person confirms that.
    if (!unratedConfirmed && (unratedCount(latest.current, others) > 0 || latest.current.recommendation === null))
      return setUnratedAsk({ previewId });
    // SAFETY: nothing is sent until the person confirms the preview (AGENTS.md 1.5).
    setConfirming({ previewId });
  }

  async function send(previewId: string | null) {
    setConfirming(null);
    setOutcome('submitting');
    // Saved first, in its own transaction: a submit that fails leaves the ratings saved ("try again").
    const saved = await save();
    if (saved === 'newInterviewer') return setOutcome(saved);
    if (saved !== true) return setOutcome((now) => (now === 'already' || now === 'closed' ? now : null));
    const ended = await submitScorecard({ interviewId: data.interviewId, previewId, interviewerUserId }).catch(
      () => 'failed' as const,
    );
    setOutcome(ended);
    // Submitted (or already): the page reads the completed interview; changed: it re-reads the new snapshot to preview.
    if (['updated', 'unchanged', 'already', 'changed'].includes(ended)) router.refresh();
  }
}
