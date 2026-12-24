/** @vitest-environment jsdom */
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { HiringGuide, ProductTour } from '@/app/(marketing)/Guides.tsx';
import { TrustAndPilot } from './TrustAndPilot.tsx';
import { trustPrinciples, valueKeys } from '../domain/sections.ts';
import { Benefits } from './Landing.tsx';
import { hiringExamples } from './HiringExamples.tsx';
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
  it('explains human decisions and unbacked claims by keyboard, with a route to signup', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const user = userEvent.setup();
    render(
      <TrustAndPilot
        id="trust"
        eyebrow="Why trust it"
        trustTitle="Who decides?"
        principles={trustPrinciples.map((key) => ({
          title: t(`home.trust.principles.${key}.title`),
          body: t(`home.trust.principles.${key}.body`),
        }))}
        pilotTitle="Pilot"
        pilotBody={t('home.pilot.body')}
        action="Create your workspace"
        href="/signup"
      />,
    );
    expect(screen.getByText(/only a person can advance or reject/).closest('[hidden]')).toBeNull();
    const claims = screen.getByRole('button', { name: 'How do claims affect the score?' });
    claims.focus();
    await user.keyboard('{Enter}');
    expect(claims.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/A claim adds zero to the backed score/).closest('[hidden]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Create your workspace' }).getAttribute('href')).toBe('/signup');
  });
  it('Scenario: the three values and the four steps, rendered from the i18n keys in order', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const steps = hiringExamples(t, t('score.backedUpToCompact', { backed: 72, upTo: 85 }));
    const user = userEvent.setup();
    render(
      <>
        <Benefits
          items={valueKeys.map((key) => ({ title: t(`home.values.${key}.title`), body: t(`home.values.${key}.body`) }))}
        />
        <HiringGuide
          steps={steps}
          id="how-it-works"
          title="From job brief to shortlist."
          eyebrow="How it works"
          jobTitle="QA Automation Engineer"
          sample="Sample hiring process"
        />
        <ProductTour
          steps={steps}
          labels={{
            title: 'Walkthrough',
            open: 'See how it works',
            close: 'Close',
            back: 'Back',
            next: 'Next',
            finish: 'Finish',
            sample: t('home.how.illustrative'),
            counts: ['1', '2', '3', '4'],
          }}
        />
      </>,
    );
    // The header's "How it works" anchor lands here: the heading takes focus, so it must be focusable.
    // SAFETY: mutation check: removed tabIndex={-1} from the How it works heading -> this test failed
    const heading = screen.getByRole('heading', { level: 2, name: 'From job brief to shortlist.' });
    expect([heading.id, heading.getAttribute('tabindex')]).toEqual(['how-it-works', '-1']);
    const values = screen.getAllByRole('list')[0];
    expect(
      within(values as HTMLElement)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['Agree on the criteria', 'Check the evidence', 'Focus the interview']);
    const stage = screen.getByRole('region', { name: 'From job brief to shortlist.' });
    const buttons = within(stage).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(screen.getByText('35%')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Read the work behind the CV' }));
    expect(screen.getByRole('img', { name: '5 backed, 3 claim, 2 unknown' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Plan the interview' }));
    expect(screen.getByText(/Which checkout risk/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Explain your shortlist' }));
    expect(screen.getByRole('img', { name: '72 of 100 backed by evidence · up to 85 if claims hold' })).toBeTruthy();
    const launch = screen.getByRole('button', { name: 'See how it works' });
    await user.click(launch);
    const tour = within(screen.getByRole('dialog'));
    expect(tour.getByText('Illustrative figures from the sample candidate above. Synthetic data.')).toBeTruthy();
    expect(tour.getByRole('button', { name: 'Back' }).hasAttribute('disabled')).toBe(true);
    await user.click(tour.getByText('Next'));
    await user.click(tour.getByText('Back'));
    for (const step of steps) {
      expect(tour.getByText(step.title)).toBeTruthy();
      const advance = tour.getByRole('button', { name: step === steps.at(-1) ? 'Finish' : 'Next' });
      if (step === steps[0]) advance.focus();
      expect(document.activeElement).toBe(advance);
      await user.keyboard('{Enter}');
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(launch);
    expect(screen.getByRole('dialog').textContent).toContain('Define what matters');
  });
});
