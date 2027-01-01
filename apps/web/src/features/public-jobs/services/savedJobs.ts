// AIV-P1-802: which listings the visitor bookmarked, for this tab only, so a search (a full page load) or a filter keeps
// them. Only the slugs, their own choice: the cards are asked from the server again (loadSavedJobs.ts, ADR-003 point 4).
// No zod here: it would ship to every public page (AIV-P5-006); the server action validates what it is sent.
const KEY = 'credalent.savedJobs';

export function readSavedSlugs(): string[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((slug) => typeof slug === 'string') : [];
  } catch {
    return []; // Storage blocked, or not what this wrote: start with nothing saved.
  }
}

export function writeSavedSlugs(slugs: string[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(slugs));
  } catch {
    // Storage blocked or full: the bookmarks last until the page is left.
  }
}
