'use client';

// AIV-P1-195: the AI reading of the candidate's code, inside its competency's card. The artboard (Candidate.dc.html) has
// no code reading, so this keeps the card's own excerpt, source and limit layout. Deviations:
// - a block per repository under the competency, which the artboard does not draw;
// - the cited lines are highlighted whole, in the mono face, with the file and line numbers as their source;
// - the provenance reads "Sent by the candidate", the catalogue's one label for Candidate-submitted;
// - "not enough code" has two wordings: no test files of the candidate's own, or too little in the files read;
// - a spent budget says it is read again after the reset, since nobody has to ask for it.
import { useTranslations } from '@credalent/i18n/react';
import { EvidenceHighlight } from '@credalent/ui';
import type { ReadingView } from '../domain/codeReading.ts';
import { Standing } from './Standing.tsx';

export function CodeReadings({ readings }: { readings: readonly ReadingView[] }) {
  const t = useTranslations('codeReading');
  return (
    <>
      {readings.map((r) => (
        <section
          key={r.sourceId}
          aria-label={t('label', { repository: r.repository })}
          className="flex max-w-[72ch] flex-col gap-2 text-body wrap-anywhere"
        >
          <p className="text-meta text-text-2">{t('label', { repository: r.repository })}</p>
          {r.state !== 'read' ? (
            <p>{t(r.state)}</p>
          ) : (
            <>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <strong>{t('level', { level: r.level })}</strong>
                {r.standing && <Standing {...r.standing} />}
              </p>
              {r.anchor && <p className="text-meta text-text-2">{t('anchor', r.anchor)}</p>}
              <ul className="flex flex-col gap-3">
                {r.findings.map((f) => {
                  // The source line is the link to those lines at the commit.
                  const link = (
                    <a
                      href={f.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-text"
                    >
                      {t(f.startLine === f.endLine ? 'line' : 'lines', {
                        file: f.file,
                        start: String(f.startLine),
                        end: String(f.endLine),
                      })}
                      <span className="sr-only"> {t('newTab')}</span>
                    </a>
                  );
                  return (
                    <li key={f.key} className="flex flex-col items-start gap-1">
                      <span>{f.observation}</span>
                      {/* SAFETY: the highlighter marks only what backs a level; a Supporting reading counts as a claim. */}
                      {f.excerpt && r.standing?.strength !== 'supporting' ? (
                        <span className="block max-w-full font-mono text-meta whitespace-pre-wrap">
                          <EvidenceHighlight
                            text={f.excerpt}
                            citations={[{ start: 0, end: f.excerpt.length, sourceId: f.key }]}
                            markLabel={t('markLabel')}
                            source={link}
                          />
                        </span>
                      ) : (
                        <span className="block max-w-full font-mono text-meta whitespace-pre-wrap text-text-2">
                          {f.excerpt}
                          <span className="block">{link}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="text-meta text-text-2">
                {t('files', { read: r.filesRead, eligible: r.filesEligible, commit: r.commit })}
              </p>
              <p className="text-meta text-text-2">
                <strong className="font-bold text-text">{t('limit')}</strong> {r.limit}
              </p>
              {/* shortcut: a Supporting reading (counted 2 at most) reads as a claim and says no number; say the counted
                  level for every strength if recruiters read its level as the score's. */}
              {/* SAFETY: one AI reading is at most Medium, which counts level 4 at most (AGENTS.md 1.6). */}
              {r.level === 5 && r.standing?.strength === 'medium' && (
                <p className="text-meta text-text-2">{t('capped')}</p>
              )}
              <p className="text-meta text-text-2">{t('notVerified')}</p>
            </>
          )}
        </section>
      ))}
    </>
  );
}
