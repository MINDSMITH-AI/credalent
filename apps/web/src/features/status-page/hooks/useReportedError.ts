import { useEffect } from 'react';
import { errorDigest, routeTemplate, type ErrorSurface } from '../domain/errorSurface.ts';
import { rememberError } from '../domain/lastError.ts';
import { reportClientError } from '../services/reportClientError.ts';

/** Reports the crash once through the telemetry allowlist (digest, surface and route template only) and returns the digest to show. */
export function useReportedError(error: unknown, surface: ErrorSurface): string | undefined {
  const digest = errorDigest(error);
  useEffect(() => {
    // AIV-P2-185: a request for help sent after this crash carries its reference.
    if (digest) rememberError(digest);
    reportClientError({ digest, surface, route: routeTemplate(window.location.pathname) });
  }, [digest, surface]);
  return digest;
}
