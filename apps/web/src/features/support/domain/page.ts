// Kept apart from help.ts: the shell and the error pages of every surface import it, so it pulls in nothing else.

/**
 * A page of the app as it may be sent with a request: the path only. A query string can hold a typed name, and the
 * upload page's last segment is a signed link, so neither is kept. Null for anything outside /app and for help itself.
 */
export function pagePath(path: string): string | null {
  const bare = path.split(/[?#]/)[0] ?? '';
  if (!/^\/app(\/|$)/.test(bare) || /^\/app\/help(\/|$)/.test(bare) || /\s/.test(bare)) return null;
  if (bare.startsWith('/app/upload/')) return '/app/upload';
  return bare.length > 200 ? null : bare;
}
