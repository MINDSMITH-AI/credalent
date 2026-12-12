/** @vitest-environment jsdom */
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { howSteps, valueKeys } from '../domain/sections.ts';
import { HowItWorks } from './HowItWorks.tsx';

vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

vi.stubGlobal('matchMedia', () => ({ matches: false }));

describe('Feature: How it works (R-Website)', () => {
  it('Scenario: the three values and the four steps, rendered from the i18n keys in order', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    render(
      <HowItWorks
        values={valueKeys.map((key) => ({
          key,
          title: t(`home.values.${key}.title`),
          body: t(`home.values.${key}.body`),
        }))}
        title={t('home.how.title')}
        steps={howSteps.map((key) => ({
          key,
          title: t(`home.how.steps.${key}.title`),
          caption: t(`home.how.steps.${key}.caption`),
        }))}
        illustrative={t('home.how.illustrative')}
        visual={{
          ringLabel: t('score.backedUpToCompact', { backed: 72, upTo: 85 }),
          ringUnit: t('home.how.unit'),
          mixLabel: t('home.how.mixLabel', { backed: 5, claim: 3, unknown: 2 }),
          unavailable: t('score.unavailable'),
        }}
        sample={{ backed: 72, upTo: 85 }}
      />,
    );
    const [values, steps] = screen.getAllByRole('list');
    expect(
      within(values as HTMLElement)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['Agree on the criteria', 'Check the sources', 'Focus the interview']);
    expect(
      within(steps as HTMLElement)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['1. Define', '2. Collect', '3. Score', '4. Decide']);
    // The score is the sample's backed figure with its claim range, and the claims split is labelled.
    expect(screen.getByRole('img', { name: '72 of 100 backed by evidence · up to 85 if claims hold' })).toBeTruthy();
    expect(screen.getByRole('img', { name: '5 backed, 3 claim, 2 unknown' })).toBeTruthy();
    expect(screen.getByText('Illustrative figures from the sample candidate above. Synthetic data.')).toBeTruthy();
  });
});
