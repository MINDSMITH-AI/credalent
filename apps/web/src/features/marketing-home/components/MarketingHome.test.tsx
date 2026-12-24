/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketingHome, type MarketingHomeLabels } from './MarketingHome.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const labels: MarketingHomeLabels = {
  wordmark: 'Credalent',
  homeLabel: 'Credalent home',
  navLabel: 'Website',
  menu: 'Menu',
  howItWorks: 'How it works',
  roles: 'Roles',
  trust: 'Why trust it',
  candidates: 'For candidates',
  signIn: 'Sign in',
  createWorkspaceShort: 'Create workspace',
  eyebrow: 'Evidence-based hiring',
  headline: 'See the work behind every score.',
  lead: 'Lead',
  createWorkspace: 'Create a workspace',
  tour: <button type="button">See how it works</button>,
  reassurance: 'Reassurance',
};
const card = {
  backed: 72,
  upTo: 85,
  evidence: 'She wrote 148 of 171 test cases.',
  citations: [],
  labels: {
    name: 'Hessa Al Mazrouei',
    role: 'QA Automation Engineer',
    scoreName: 'Backed score 72',
    backed: '72 backed by evidence',
    caption: '72 backed by evidence',
    upTo: 'up to 85',
    unavailable: 'Score cannot be shown',
    competency: 'Test automation design',
    weight: '· weight 35%',
    strength: 'Strong',
    provenance: 'Confirmed by a second source',
    markLabel: 'cited evidence',
    sources: 'Sources',
    sourceRepo: 'hessa.credalent.example/checkout-e2e',
    sourceCi: 'CI history',
    synthetic: 'Illustrative candidate, synthetic data.',
    sample: 'Sample',
    view: 'View evidence',
    close: 'Close',
    question: 'What did you test?',
    limit: 'One skill',
    unit: '/ 100',
    backedTitle: 'Backed by evidence',
    summary: 'The suite caught 23 regressions.',
  },
};

const show = (l: MarketingHomeLabels) => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  render(<MarketingHome labels={l} card={card} footer={null} />);
};

describe('Feature: Pilot mode closes the candidate site (AIV-P2-094)', () => {
  it('Scenario: Nothing links into the closed candidate site: no "For candidates" without its label', () => {
    const { candidates: _closed, ...pilot } = labels;
    show(pilot);
    expect(screen.queryByRole('link', { name: 'For candidates' })).toBeNull();
    expect(document.querySelector('a[href^="/candidates"], a[href^="/jobs"]')).toBeNull();
  });

  it('shows "For candidates" when the candidate site is open', () => {
    show(labels);
    expect(screen.getByRole('link', { name: 'For candidates' }).getAttribute('href')).toBe('/candidates');
  });
});

describe('Feature: the header fits who is reading (AIV-P1-493)', () => {
  it('Scenario: a visitor sees Sign in and Create workspace, and a guided tour alongside the How it works link', () => {
    show(labels);
    expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Go to your desk' })).toBeNull();
    expect(screen.getByRole('button', { name: 'See how it works' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('#how-it-works');
  });

  it('Scenario: a signed-in recruiter sees a way back to the desk, not Sign in or Create workspace', () => {
    show({ ...labels, desk: 'Go to your desk' });
    expect(
      screen.getAllByRole('link', { name: 'Go to your desk' }).every((a) => a.getAttribute('href') === '/app'),
    ).toBe(true);
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Create workspace' })).toBeNull();
  });
});

describe('Feature: the website header and calls to action', () => {
  // The banner's links in DOM order are the keyboard order; Sign in follows the sections.
  it('Scenario: the header reads home, the sections, then Sign in, and the calls to action go to sign-up', () => {
    show(labels);
    const names = within(screen.getByRole('banner'))
      .getAllByRole('link')
      .map((a) => a.getAttribute('aria-label') ?? a.textContent);
    expect(names.slice(0, 6)).toEqual([
      'Credalent home',
      'How it works',
      'Roles',
      'Why trust it',
      'For candidates',
      'Sign in',
    ]);
    expect(within(screen.getByRole('banner')).getAllByRole('link', { name: 'Sign in' })[0]?.getAttribute('href')).toBe(
      '/sign-in',
    );
    expect(screen.getByRole('link', { name: 'Create a workspace' }).getAttribute('href')).toBe('/signup');
  });
});
