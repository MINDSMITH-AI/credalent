'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { ComponentType } from 'react';
import type { ErrorSurface } from '../domain/errorSurface.ts';
import { useReportedError } from './useReportedError.ts';

type Props = { error: unknown; retry: () => void };

/** A section's own error.tsx, unchanged, plus the crash report and the "Reference <digest>" line to quote (AIV-P1-347). */
export function withReportedError(surface: ErrorSurface, Page: ComponentType<Props>) {
  return function ReportedErrorPage(props: Props) {
    const t = useTranslations('errors');
    const digest = useReportedError(props.error, surface);
    return (
      <>
        <Page {...props} />
        {/* Same line as components/ReferenceLine: hooks may not import components (ADR-003). */}
        {digest && <p className="mt-3 font-mono text-meta text-text-2">{t('reference', { digest })}</p>}
      </>
    );
  };
}
