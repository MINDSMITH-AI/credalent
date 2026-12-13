import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { proofLabels } from './proofLabels.tsx';

// AIV-P1-528: the real sign-in copy, not a fixture, says no "Sample".
describe('proofLabels', () => {
  it('builds the panel card from the English messages without the word "Sample"', async () => {
    const labels = proofLabels(await getTranslations(defaultLocale, defaultTimeZone));
    const words = [labels.name, labels.role, labels.ringLabel, labels.unit, labels.upToLine];
    expect(labels.name).toBe('Hessa Al Mazrouei');
    expect(words.join(' ')).not.toMatch(/sample/i);
  });
});
