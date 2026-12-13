// Keeps a filter in the URL without a server round trip, as the Jobs list keeps its filter. `kept` is the default,
// which leaves no parameter.
export function replaceParamInUrl(name: string, value: string, kept: string) {
  const url = new URL(window.location.href);
  if (value === kept) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  window.history.replaceState(null, '', url);
}
