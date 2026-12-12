import { keptDraftSchema, type KeptDraft } from '../domain/draft.ts';

// Add a job kept in this tab's sessionStorage through a refresh (AIV-P1-481). The workspace's own job text, not candidate
// personal data (AGENTS.md 1.2); cleared on save, Discard, Leave and "Start again".

const KEY = 'credalent.jobNew.draft';

/** The kept draft, or null when there is none or it no longer reads as one. */
export function readDraft(): KeptDraft | null {
  try {
    const parsed = keptDraftSchema.safeParse(JSON.parse(sessionStorage.getItem(KEY) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeDraft(draft: KeptDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the page still works, only a refresh loses the draft.
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Blocked storage holds nothing to clear.
  }
}
