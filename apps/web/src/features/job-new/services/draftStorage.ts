import { keptDraftSchema, type KeptDraft } from '../domain/draft.ts';

// Add a job kept in this tab's sessionStorage through a refresh (AIV-P1-481). The workspace's own job text, not candidate
// personal data (AGENTS.md 1.2); cleared on save, Discard, Leave and "Start again". `scope` is the workspace and user it
// was typed in (opaque ids), so another workspace, or the next person signed in on this tab, never gets it back.

const key = (scope: string) => `credalent.jobNew.draft:${scope}`;

/** The kept draft, or null when there is none or it no longer reads as one. */
export function readDraft(scope: string): KeptDraft | null {
  try {
    const parsed = keptDraftSchema.safeParse(JSON.parse(sessionStorage.getItem(key(scope)) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeDraft(scope: string, draft: KeptDraft): void {
  try {
    sessionStorage.setItem(key(scope), JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the page still works, only a refresh loses the draft.
  }
}

export function clearDraft(scope: string): void {
  try {
    sessionStorage.removeItem(key(scope));
  } catch {
    // Blocked storage holds nothing to clear.
  }
}
