import 'server-only';
/**
 * A clean workspace logo as a response (AIV-P2-077, ADR-016 point 2), for the members' route and a shared link's
 * (AIV-P1-291). `private`: a link's or a member's own copy, never a shared cache's.
 */
export const logoResponse = (file: { contentType: string; data: Uint8Array }) =>
  new Response(new Uint8Array(file.data), {
    headers: {
      'content-type': file.contentType,
      // An SVG opened on its own runs nothing: no script, no fetch, sandboxed (ADR-016 point 2).
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'x-content-type-options': 'nosniff',
      // What an address serves never changes (its file id, or the one fixed with the link), so it may be kept.
      'cache-control': 'private, max-age=86400',
    },
  });
