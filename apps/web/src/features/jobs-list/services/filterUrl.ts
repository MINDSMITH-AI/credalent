// Keeps the tab in the URL without a server round trip, so reload and Back keep it; '' removes it. Next syncs
// useSearchParams only when the state is not its own. The URL carries the tab's key, never a name.
export function replaceInUrl(value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set('filter', value);
  else url.searchParams.delete('filter');
  window.history.replaceState(null, '', url);
}
