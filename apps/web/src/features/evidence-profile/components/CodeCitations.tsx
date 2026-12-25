'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ProvenanceTag } from '@credalent/ui';
import type { CodeCitationView } from '../domain/questions.ts';

/**
 * The lines of the candidate's own code a question cites (AIV-P1-191), on the profile and the scorecard: each opens
 * those lines at the commit on GitHub. Sent by the candidate, never checked. No code text, so nothing is highlighted.
 */
export function CodeCitations({ code }: { code: readonly CodeCitationView[] }) {
  const t = useTranslations();
  return code.map((c) => (
    <span key={c.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a
        href={c.href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center font-mono text-meta wrap-anywhere underline underline-offset-2 hover:text-text"
      >
        {t(c.startLine === c.endLine ? 'codeReading.line' : 'codeReading.lines', {
          file: c.file,
          start: String(c.startLine),
          end: String(c.endLine),
        })}
        <span className="sr-only"> {t('codeReading.newTab')}</span>
      </a>
      <ProvenanceTag provenance="submitted" label={t('evidence.provenance.submitted')} />
    </span>
  ));
}
