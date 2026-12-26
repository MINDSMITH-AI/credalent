import { useEffect } from 'react';
import { errorDigest, type ErrorSurface } from '../domain/errorSurface.ts';
import { rememberError } from '../domain/lastError.ts';
import { reportClientError } from '../services/reportClientError.ts';

/** Reports the crash once through the telemetry allowlist (digest, surface and route template only) and returns the digest to show. */
export function useReportedError(error: unknown, surface: ErrorSurface): string | undefined {
  const digest = errorDigest(error);
  useEffect(() => {
    // AIV-P2-185: a request for help sent after this crash carries its reference.
    if (digest) rememberError(digest);
    const { pathname } = window.location;
    // Loaded now, not with the page (routeTemplate.ts). A crash is often a file that would not load: report it without
    // its route then, never with the raw address. shortcut: a page left before the list has loaded sends no report; send
    // it on pagehide if crash reports go missing.
    import('../domain/routeTemplate.ts')
      .then(({ routeTemplate }) => routeTemplate(pathname))
      .catch(() => '/[id]')
      .then((route) => reportClientError({ digest, surface, route }));
  }, [digest, surface]);
  return digest;
}
