'use client';

// AIV-P1-707. Deviation: Candidate.dc.html draws no CV card; it sits with the evidence cards, built from the shared
// Card, StatusBadge and button classes, with "Re-read CV and links" (AIV-P1-703) beside each CV's download.
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, StatusBadge, type StatusBadgeStatus } from '@credalent/ui';
import { Download, FileSearch } from 'lucide-react';
import type { CvDownload, CvReadState } from '../domain/cvDownloads.ts';
import type { RereadView } from '../domain/reread.ts';
import { Reread } from './Reread.tsx';

const BADGE: Record<CvReadState, StatusBadgeStatus> = {
  read: 'informational',
  reading: 'informational',
  notRead: 'informational',
  unreadable: 'needsValidation',
};

export function CvCard({ cvs, name, reread }: { cvs: CvDownload[]; name: string; reread?: RereadView | undefined }) {
  const t = useTranslations('cvCard');
  const tr = useTranslations('rereadCv');
  const format = useFormatter();
  return (
    <Card as="section" level={2} title={t('title')} aria-label={t('title')} contentClassName="flex flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {cvs.map((cv) => {
          const date = format.dateTime(new Date(cv.addedAt), { day: 'numeric', month: 'short', year: 'numeric' });
          return (
            <li key={cv.sourceId} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-meta text-text-2">
                {t('cameIn', { date, job: cv.jobTitle ?? '', known: cv.jobTitle ? 'yes' : 'no' })}
              </span>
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
              {cv.reread && reread && (
                <>
                  <Button
                    variant="secondary"
                    disabled={cv.reread.running || reread.pending}
                    aria-label={t('rereadFor', { date })}
                    onClick={() => cv.reread && reread.onOpen(cv.reread.target)}
                  >
                    <FileSearch className="size-4" aria-hidden="true" />
                    {tr('action')}
                  </Button>
                  <Reread state={cv.reread} name={name} view={reread} />
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
