'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { SourceChip } from '../domain/evidenceCards.ts';

/** One source of a card: a link or file opening in a new tab, plain text, or how it was checked. */
export function SourceChipLink({ chip }: { chip: SourceChip }) {
  const t = useTranslations('candidateProfile');
  const via = useTranslations('evidence.sourceVia');
  if (chip.kind === 'check') return <>{t('checked', { method: chip.method, at: chip.at })}</>;
  if (chip.kind === 'text') return <>{chip.text}</>;
  // From the closed catalogue only: a `via` with no message shows no suffix, never its raw value.
  const from = chip.kind === 'link' && chip.via && via.has(chip.via) ? via(chip.via) : null;
  return (
    <a
      // A file opens through the route that issues its 5-minute link and audits the access; the id is opaque.
      href={chip.kind === 'link' ? chip.url : `/api/files/${chip.fileId}/link`}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:text-text"
    >
      <span className="underline underline-offset-2">{chip.text}</span>
      {/* Provenance in plain ink, inside the link so it is part of its name; never the highlighter (AGENTS.md 4). */}
      {from && <span className="font-sans">{` · ${from}`}</span>}
      <span className="sr-only"> {t('newTab')}</span>
    </a>
  );
}
