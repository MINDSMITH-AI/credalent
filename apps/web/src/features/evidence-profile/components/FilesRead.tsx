'use client';

// Deviation AIV-P1-193: Candidate.dc.html has no "Files read" line. It sits under the cited work, beside the GitHub
// account check, one line per competency with code anchors, the paths in a disclosure.
import { useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import type { FilesRead as FilesReadView } from '../domain/filesRead.ts';

export function FilesRead({ repositories }: { repositories: FilesReadView[] }) {
  const t = useTranslations('filesRead');
  return (
    <Card as="section" level={2} title={t('title')} aria-label={t('title')} contentClassName="flex flex-col gap-4">
      {repositories.map((r) => (
        <div key={r.sourceId} className="flex flex-col gap-2 text-body wrap-anywhere">
          <strong>{r.repository}</strong>
          {r.competencies.map((c) => (
            <div key={c.competencyId} className="flex flex-col gap-1">
              <p className="text-meta text-text-2">{c.name}</p>
              {/* shortcut: only the QA job type's competencies have code anchors, so "none" names test files; word it per
                  competency once another job type's anchors are signed off. */}
              {c.eligible === 0 ? (
                <p>{t('none')}</p>
              ) : c.read.length === 0 ? (
                <p>{t('summary', { read: 0, eligible: c.eligible, commit: r.commit })}</p>
              ) : (
                <details>
                  <summary className="min-h-11 cursor-pointer">
                    {t('summary', { read: c.read.length, eligible: c.eligible, commit: r.commit })}
                  </summary>
                  <ul className="flex flex-col gap-1 ps-5 font-mono text-meta">
                    {c.read.map((path) => (
                      <li key={path} className="list-disc">
                        {path}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </div>
      ))}
    </Card>
  );
}
