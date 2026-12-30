import { keptDraftSchema, type KeptDraft } from '../domain/draft.ts';

// Add a job kept in this tab's sessionStorage through a refresh (AIV-P1-481). The workspace's own job text, not candidate
// personal data (AGENTS.md 1.2); cleared on save, Discard, Leave and "Start again". `scope` is the workspace and user it
// was typed in (opaque ids), so another workspace, or the next person signed in on this tab, never gets it back.

const key = (scope: string) => `credalent.jobNew.draft:${scope}`;

// What "Save draft" kept, beside the copy made while typing: Leave goes back to it (AIV-P1-E23).
const savedKey = (scope: string) => `${key(scope)}:saved`;

function read(at: string): KeptDraft | null {
  try {
    const parsed = keptDraftSchema.safeParse(JSON.parse(sessionStorage.getItem(at) ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function write(at: string, draft: KeptDraft): boolean {
  try {
    sessionStorage.setItem(at, JSON.stringify(draft));
    return true;
  } catch {
    // Storage full or blocked: the page still works, only a refresh loses the draft.
    return false;
  }
}

/** The kept draft, or null when there is none or it no longer reads as one. */
export const readDraft = (scope: string) => read(key(scope));
export const writeDraft = (scope: string, draft: KeptDraft) => write(key(scope), draft);
export const readSavedDraft = (scope: string) => read(savedKey(scope));
export const writeSavedDraft = (scope: string, draft: KeptDraft) => write(savedKey(scope), draft);

export function clearDraft(scope: string): void {
  try {
    sessionStorage.removeItem(key(scope));
    sessionStorage.removeItem(savedKey(scope));
  } catch {
    // Blocked storage holds nothing to clear.
  }
}
