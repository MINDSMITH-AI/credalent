import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import tokens from '@credalent/tokens/tokens.json' with { type: 'json' };
import { ImageResponse } from 'next/og';
import { heroCandidate as h } from '@/features/marketing-home/domain/hero.ts';

// The home page's social preview (AIV-P5-005): the synthetic score card, "72 · up to 85". Colours are the light Case
// file tokens; an image has no CSS variables.
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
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
        <div style={{ display: 'flex', fontSize: 40, color: c['text-2'] }}>{t('app.description')}</div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            marginTop: 32,
            padding: 40,
            borderRadius: 16,
            border: `2px solid ${c.border}`,
            background: c.surface,
          }}
        >
          <div style={{ display: 'flex', fontSize: 120, fontWeight: 700, lineHeight: 1 }}>
            <span style={{ background: c.hl, padding: '0 16px' }}>
              {t('home.seo.ogScore', { backed: h.backed, upTo: h.upTo })}
            </span>
          </div>
          <div style={{ display: 'flex', fontSize: 32, marginTop: 16, color: c['text-2'] }}>
            {t('home.seo.ogCaption', { upTo: h.upTo })}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 24, color: c['text-3'] }}>{t('home.seo.ogSynthetic')}</div>
    </div>,
    size,
  );
}
