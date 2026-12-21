'use client';

// AIV-P1-707. Deviation: Candidate.dc.html draws no CV card; it sits with the evidence cards, built from the shared
// Card, StatusBadge and button classes. "Re-read CV and links" belongs to AIV-P1-703 (#1769) and is added to this card
// there; it is not drawn here.
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card, StatusBadge, type StatusBadgeStatus } from '@credalent/ui';
import { Download } from 'lucide-react';
import type { CvDownload, CvReadState } from '../domain/cvDownloads.ts';

const BADGE: Record<CvReadState, StatusBadgeStatus> = {
  read: 'informational',
  reading: 'informational',
  notRead: 'informational',
  unreadable: 'needsValidation',
};

export function CvCard({ cvs }: { cvs: CvDownload[] }) {
  const t = useTranslations('cvCard');
  const format = useFormatter();
  return (
    <Card as="section" level={2} title={t('title')} aria-label={t('title')} contentClassName="flex flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {cvs.map((cv) => {
          const date = format.dateTime(new Date(cv.addedAt), { day: 'numeric', month: 'short', year: 'numeric' });
          return (
            <li key={cv.sourceId} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-meta text-text-2">{t('cameIn', { date })}</span>
              <StatusBadge status={BADGE[cv.read]} label={t(`read.${cv.read}`)} />
              {cv.file === 'ready' && cv.fileId ? (
                // A same-tab link: the answer is a download, so the profile stays put. The id is opaque.
                <a
                  href={`/api/files/${cv.fileId}/link`}
                  className={buttonClassName('secondary')}
                  aria-label={t('downloadFor', { date })}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {t('download')}
                </a>
              ) : (
                <span className="text-meta text-text-2">{t(cv.file === 'waiting' ? 'waiting' : 'unavailable')}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
