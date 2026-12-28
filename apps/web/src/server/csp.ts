import 'server-only';
// The Content Security Policy of one response (AIV-P1-400), set per request by proxy.ts. Pure: no I/O.

/**
 * Scripts run only with this request's nonce, or when a script that has it loads them ('strict-dynamic'); Next reads the
 * nonce from the request's copy of this header for its own. `connect-src` names our one storage account, where the
 * browser uploads with a signed URL (AIV-P0-016). `form-action` lists the sign-in hosts because browsers apply it to
 * the redirect after a form post (Auth.js sign-in); a custom External ID domain would need its host added here.
 * `next dev` needs eval for HMR and the mocked sign-in hosts on localhost.
 */
export function contentSecurityPolicy({ nonce, blobUrl, dev }: { nonce: string; blobUrl?: string; dev: boolean }) {
  // The account's origin only; anything that is not one exact host (unset, a wildcard) leaves uploads to 'self'.
  const blob = URL.parse(blobUrl ?? '')?.origin;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // shortcut: 'unsafe-inline' styles, because Tailwind, Radix and next/font set inline style attributes, which a nonce
    // does not cover; upgrade by moving those to classes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${blob && !blob.includes('*') ? ` ${blob}` : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    // The OAuth consent returns to ChatGPT's and Claude's callbacks (AIV-P1-224); the stand-in client only in dev.
    `form-action 'self' https://*.ciamlogin.com https://accounts.google.com https://chatgpt.com https://claude.ai${dev ? ' http://localhost:* https://client.credalent.example' : ''}`,
    "frame-ancestors 'none'",
    // Not in dev, which is served over http.
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}
