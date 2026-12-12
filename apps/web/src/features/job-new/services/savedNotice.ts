/** Drops `saved=1` from the address once "Job saved" shows (AIV-P1-481), so a reload or Back does not show it again. */
export function forgetSaved(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('saved');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}
