import { rankedRowId } from '../domain/ranking.ts';

// Mirrors the ranking's selection to the URL without a server round trip, as the Jobs list keeps its filter
// (filterUrl.ts), so a reload or a shared link restores it. The ids are opaque application ids (AGENTS.md 1.2).
export function replaceSelectedInUrl(ids: string[]) {
  const url = new URL(window.location.href);
  if (ids.length === 0) url.searchParams.delete('selected');
  else url.searchParams.set('selected', ids.join(','));
  window.history.replaceState(null, '', url);
}

// The ranking's stage, missing-evidence and suggestion filters and its sort (AIV-P1-496): replaceState, so no history
// entry per change and no server round trip. Never the search text, which is a candidate's name (AGENTS.md 1.2).
export function replaceListInUrl(params: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(params))
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  window.history.replaceState(null, '', url);
}

// My desk's "Invite all N" link (AIV-P1-266) is read once, then dropped, so a reload does not reopen the preview.
export function dropInviteFromUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('invite')) return;
  url.searchParams.delete('invite');
  window.history.replaceState(null, '', url);
}

// "Show competencies" in a table row's menu opens that candidate's row in the ranked list above; this brings it into view.
export function revealRankedRow(personId: string) {
  requestAnimationFrame(() => document.getElementById(rankedRowId(personId))?.scrollIntoView?.({ block: 'nearest' }));
}
