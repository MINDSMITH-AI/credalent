import { useState } from 'react';
import type { DraftRow } from '../domain/draft.ts';

/**
 * A new draft or a copy over rows already on the page asks first (AGENTS.md 1.5, AIV-P1-482): the preview lists what
 * would be replaced, and only its confirm runs it.
 */
export function useReplacePrompts(
  rows: DraftRow[],
  runDraft: (data: FormData, replacing?: readonly DraftRow[]) => void,
  runCopy: (id: string, from: string, template?: boolean) => void,
) {
  // The form read by "Draft competencies" while the preview asks before replacing the rows on the page.
  const [redraft, setRedraft] = useState<FormData | null>(null);
  const [copying, setCopying] = useState<{ jobId: string; from: string; title: string; template: boolean } | null>(
    null,
  );
  const kept = rows.filter((row) => !row.removed);
  return {
    /** A new draft replaces the rows; a failed one keeps what the recruiter already has. */
    onDraft: (form: HTMLFormElement) => {
      const data = new FormData(form);
      if (rows.length) setRedraft(data);
      else runDraft(data);
    },
    /** The names of the kept competencies a re-draft would replace, while its preview is open; null otherwise. */
    replacing: redraft ? kept.map((row) => row.name) : null,
    onConfirmRedraft: () => {
      if (redraft) runDraft(redraft, rows);
      setRedraft(null);
    },
    onCancelRedraft: () => setRedraft(null),
    /**
     * "Copy competencies from an earlier job" (AIV-P1-165): that job's competencies become the rows, each the recruiter's
     * own from here on. `from` is the job as listed.
     */
    onDuplicate: (jobId: string, from: string, title: string) => {
      if (kept.length) setCopying({ jobId, from, title, template: false });
      else runCopy(jobId, from);
    },
    /** "Start from a template" (AIV-P1-559): as `onDuplicate`, with a role template's competencies. */
    onTemplate: (templateId: string, name: string) => {
      if (kept.length) setCopying({ jobId: templateId, from: name, title: name, template: true });
      else runCopy(templateId, name, true);
    },
    /** The copy waiting for "Replace", with the competencies it would replace; null when none waits. */
    copying: copying && { title: copying.title, count: kept.length },
    onConfirmCopy: () => {
      if (copying) runCopy(copying.jobId, copying.from, copying.template);
      setCopying(null);
    },
    onCancelCopy: () => setCopying(null),
  };
}
