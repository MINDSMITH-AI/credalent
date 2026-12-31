'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Chip, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import { clientPageOf } from '../domain/client.ts';
import type { PackPreview as Preview } from '../domain/pack.ts';
import { ClientPage } from './ClientPage.tsx';

// AIV-P1-116, AIV-P1-551: the decision pack as the hiring owner will see it. The frame draws the client's own report
// (ClientPage.tsx, which lists its deviations from the approved agency reference) from the same pack data, in the
// workspace's branding and brand colour, so the preview is the page the link opens. Only this frame adds the recruiter's
// "Preview" badge, "Back to the pack" and the line saying nothing is shared yet; the report's answers are drawn disabled
// and record nothing (AGENTS.md 1.5). Printed, the line above the frame is left out.

export function PackPreview({
  preview,
  branding,
  jobId,
  packId,
}: {
  preview: Preview;
  branding: BrandingView;
  jobId: string;
  packId: string;
}) {
  const t = useTranslations('decisionPack.preview');
  const tAll = useTranslations();
  return (
    <div className="flex flex-col gap-4 self-stretch">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="flex flex-wrap items-center gap-3">
          <Chip>{t('badge')}</Chip>
          <span className="text-meta text-text-2">{t('notShared')}</span>
        </span>
        {/* packHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link href={packHref(jobId, packId) as Route} className={buttonClassName('secondary')}>
          {t('back')}
        </Link>
      </div>
      <Card
        as="article"
        tone="page"
        flush
        aria-label={
          preview.name.includes(preview.job)
            ? preview.name
            : tAll('decisionPack.title', { name: preview.name, job: preview.job })
        }
      >
        <ClientPage
          page={clientPageOf({ ...preview, accent: branding.accent })}
          choices={null}
          logoSrc={branding.logoSrc}
          brand={{ color: branding.brandColor, onColor: branding.onBrand }}
        />
      </Card>
    </div>
  );
}
