import { useEffect } from 'react';
import { errorDigest, type ErrorSurface } from '../domain/errorSurface.ts';
import { reportClientError } from '../services/reportClientError.ts';

/** Reports the crash once through the telemetry allowlist (digest and surface only) and returns the digest to show. */
export function useReportedError(error: unknown, surface: ErrorSurface): string | undefined {
  const digest = errorDigest(error);
  useEffect(() => reportClientError({ digest, surface }), [digest, surface]);
  return digest;
}
