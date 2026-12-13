import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { useEffect, useRef, useState } from 'react';
import type { KeptDraft } from '../domain/draft.ts';
import type { NewJobValues } from '../domain/jobNew.ts';
import { clearDraft, readDraft, writeDraft } from '../services/draftStorage.ts';
import { guardLeaving } from '../services/leaveGuard.ts';

type Parts = {
  /** The workspace and user the draft is kept for. */
  scope: string;
  /** Something was typed or drafted, and the job is not saved yet. */
  unsaved: boolean;
  values: NewJobValues;
  kept: Omit<KeptDraft, 'values'>;
  restoreValues: (values: NewJobValues) => void;
  restoreRows: (kept: Omit<KeptDraft, 'values'>) => void;
  /** Remounts Add a job empty, for "Start again". */
  onReset: () => void;
};

/**
 * Add a job's unsaved work (AIV-P1-481): kept in this tab through a refresh and restored with "We restored what you
 * typed.", and guarded while unsaved: a reload or closed tab gets the browser's prompt, a link to another page "Leave
 * without saving?" with Stay and Leave. "Save draft" keeps it at once and says so. Leave and "Start again" clear the kept draft; so do save and Discard
 * (useNewJobController).
 */
export function useUnsavedJobController({ scope, unsaved, values, kept, restoreValues, restoreRows, onReset }: Parts) {
  const router = useRouter();
  const [restored, setRestored] = useState(false);
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  // The snapshot "Save draft" kept; the status shows only while nothing has changed since.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  // Set once the page is leaving or starting again, so nothing is kept after the clear.
  const done = useRef(false);

  // After the first render, so the server and browser renders match: sessionStorage exists only in the browser.
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const draft = readDraft(scope);
    if (!draft) return;
    restoreValues(draft.values);
    restoreRows(draft);
    // oxlint-disable-next-line react/set-state-in-effect -- syncs from sessionStorage, which the server render cannot read
    setRestored(true);
  }, [scope, restoreValues, restoreRows]);

  const snapshot = JSON.stringify({ values, ...kept });
  useEffect(() => {
    if (unsaved && !done.current) writeDraft(scope, JSON.parse(snapshot) as KeptDraft);
  }, [scope, unsaved, snapshot]);

  useEffect(() => (unsaved ? guardLeaving(setLeavingTo) : undefined), [unsaved]);

  return {
    restored,
    /** "Save draft": keeps the half-made job in this browser tab (sessionStorage, gone when the tab closes) now; the page keeps it as you type anyway. No server call. */
    onSaveDraft: () => {
      writeDraft(scope, JSON.parse(snapshot) as KeptDraft);
      setSavedSnapshot(snapshot);
    },
    draftSaved: savedSnapshot === snapshot,
    onStartAgain: () => {
      done.current = true;
      clearDraft(scope);
      onReset();
    },
    leaving: leavingTo !== null,
    onStay: () => setLeavingTo(null),
    onLeave: () => {
      if (!leavingTo) return;
      done.current = true;
      clearDraft(scope);
      router.push(leavingTo as Route);
    },
  };
}
