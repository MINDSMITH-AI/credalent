import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { SLUG } from '@credalent/jobs';
import tokens from '@credalent/tokens/tokens.json' with { type: 'json' };
import { notFound } from 'next/navigation';
import { ImageResponse } from 'next/og';
import { candidateSite } from '@/server/flags';
import { getPublicJobs } from '@/server/publicJobs';

// A job's social preview (AIV-P5-005): its title and what it needs, from the public read model only.
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const NEEDS_SHOWN = 4;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  candidateSite();
  const { slug } = await params;
  const found = slug.length <= 100 && SLUG.test(slug) ? await getPublicJobs().findPublicJob(slug) : null;
  if (!found?.job) notFound();
  const { job } = found;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const c = tokens.color.light;
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: '100%',
        height: '100%',
        padding: 72,
        background: c.bg,
        color: c.text,
      }}
    >
      <div style={{ display: 'flex', fontSize: 40, fontWeight: 700 }}>{t('app.title')}</div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', fontSize: 72, fontWeight: 700, lineHeight: 1.1 }}>{job.title}</div>
        <div style={{ display: 'flex', fontSize: 32, marginTop: 40, color: c['text-2'] }}>
          {t('candidate.job.ogNeeds')}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 16, fontSize: 36 }}>
          {job.competencies.slice(0, NEEDS_SHOWN).map(({ name }) => (
            <div key={name} style={{ display: 'flex', marginTop: 8 }}>
              {name}
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 24, color: c['text-3'] }}>{t('app.description')}</div>
    </div>,
    size,
  );
}
