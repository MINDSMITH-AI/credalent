import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { heroCandidate as h } from '@/features/marketing-home/domain/hero.ts';

// Scenario: Social preview images: the home image's score line is the synthetic score card's "72 · up to 85".
describe('the home social image', () => {
  it('reads "72 · up to 85"', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    expect(t('home.seo.ogScore', { backed: h.backed, upTo: h.upTo })).toBe('72 · up to 85');
  });
});
