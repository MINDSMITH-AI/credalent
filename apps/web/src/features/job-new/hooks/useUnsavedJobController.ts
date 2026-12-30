import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { useEffect, useRef, useState } from 'react';
import type { KeptDraft } from '../domain/draft.ts';
import type { NewJobValues } from '../domain/jobNew.ts';
import { clearDraft, readDraft, readSavedDraft, writeDraft, writeSavedDraft } from '../services/draftStorage.ts';
import { guardLeaving } from '@/features/forms';

/** One text per draft, whatever order its keys were built in: a restored draft reads as the one saved. */
const fingerprint = (draft: unknown) =>
  JSON.stringify(draft, (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)))
      : value,
  );

type Parts = {
  /** The workspace and user the draft is kept for. */
  scope: string;
  /** Something was typed or drafted, and the job is not saved yet. */
  unsaved: boolean;
  values: NewJobValues;
  kept: Omit<KeptDraft, 'values'>;
  restoreValues: (values: NewJobValues) => void;
  restoreRows: (kept: KeptDraft) => void;
  /** Remounts Add a job empty, for "Start again". */
  onReset: () => void;
};

/**
 * Add a job's unsaved work (AIV-P1-481): kept in this tab through a refresh and restored with "We restored what you
 * typed.", and guarded while unsaved: a reload or closed tab gets the browser's prompt, a link to another page "Leave
 * without saving?" with Stay and Leave. "Save draft" keeps it at once and says so; while nothing changed since, a link
 * leaves without asking. Leave goes back to that saved draft, or clears the kept one when none was saved. "Start again"
 * clears both; so do save and Discard (useNewJobController).
 */
export function useUnsavedJobController({ scope, unsaved, values, kept, restoreValues, restoreRows, onReset }: Parts) {
  const router = useRouter();
  const [restored, setRestored] = useState(false);
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  // The snapshot "Save draft" kept; the status shows only while nothing has changed since.
  const [saved, setSaved] = useState<string | null>(null);
  const [notKept, setNotKept] = useState(false);
  // Set once the page is leaving or starting again, so nothing is kept after the clear.
  const done = useRef(false);

  // After the first render, so the server and browser renders match: sessionStorage exists only in the browser.
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const draft = readDraft(scope);
    if (!draft) return;
    const stored = readSavedDraft(scope);
    // oxlint-disable-next-line react/set-state-in-effect -- as below
    if (stored) setSaved(fingerprint(stored));
    restoreValues(draft.values);
    restoreRows(draft);
    // oxlint-disable-next-line react/set-state-in-effect -- syncs from sessionStorage, which the server render cannot read
    setRestored(true);
  }, [scope, restoreValues, restoreRows]);

  const snapshot = JSON.stringify({ values, ...kept });
  useEffect(() => {
    if (unsaved && !done.current) writeDraft(scope, JSON.parse(snapshot) as KeptDraft);
  }, [scope, unsaved, snapshot]);

  const draftSaved = saved !== null && saved === fingerprint(JSON.parse(snapshot));
  // A saved draft still prompts on closing the tab, which loses it; a link just leaves.
  useEffect(
    () => (unsaved ? guardLeaving(draftSaved ? (href) => router.push(href as Route) : setLeavingTo) : undefined),
    [unsaved, draftSaved, router],
  );

  return {
    restored,
    /** "Save draft": keeps the half-made job in this browser tab (sessionStorage, gone when the tab closes) now; the page keeps it as you type anyway. No server call. */
    onSaveDraft: () => {
      const draft = JSON.parse(snapshot) as KeptDraft;
      const stored = writeDraft(scope, draft) && writeSavedDraft(scope, draft);
      setSaved(stored ? fingerprint(draft) : null);
      setNotKept(!stored);
    },
    draftSaved,
    /** The browser refused the last "Save draft". */
    draftNotKept: notKept,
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
      const draft = readSavedDraft(scope);
      if (draft) writeDraft(scope, draft);
      else clearDraft(scope);
      router.push(leavingTo as Route);
    },
  };
}
