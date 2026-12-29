// @vitest-environment jsdom
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MovedJobsPage from './(candidate)/candidates/jobs/[[...path]]/page.tsx';
import { generateMetadata as jobsList } from './(candidate)/jobs/(list)/page.tsx';
import { generateMetadata as job } from './(candidate)/jobs/[slug]/page.tsx';
import { generateMetadata as candidateSignUp } from './(candidate)/candidates/signup/page.tsx';
import { generateMetadata as candidateSignIn } from './(candidate-auth)/candidates/sign-in/page.tsx';
import InvitePage, { generateMetadata as invite } from './(marketing)/invite/page.tsx';
import sitemap from './sitemap.ts';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { CandidateSignInForm } from '@/features/candidate-sign-in/components/CandidateSignInForm.tsx';

// What a public page says about itself, and where the public addresses lead (AIV-P1-493, AIV-P5-005, AIV-P1-346).
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('next/navigation', () => ({
  permanentRedirect: (to: string) => {
    throw new Error(`308:${to}`);
  },
}));
const { listed, held } = vi.hoisted(() => {
  const openJob = {
    slug: 'senior-ai-engineer-3f9a1c0b2d4e',
    title: 'Senior AI Engineer',
    description: 'Build the assistant.',
    descriptor: 'A BNPL fintech',
    competencies: [],
    postedAt: new Date('2026-11-12T09:00:00.000Z'),
    applicationsOpenOn: null,
    applicationsCloseOn: null,
  };
  return {
    listed: openJob,
    held: { ...openJob, slug: 'held-3f9a1c0b2d4f', description: 'Applicants pay a AED 200 processing fee.' },
  };
});
vi.mock('@/server/flags', () => ({ candidateSite: () => undefined, pilotMode: () => false }));
vi.mock('@/server/seo', () => ({ siteOrigin: () => 'https://credalent.example' }));
vi.mock('@/server/publicJobs', () => ({
  getPublicJobs: () => ({
    findPublicJob: async () => null,
    listPublicJobs: async () => [listed, held, { ...held, slug: 'cleared-3f9a1c0b2d50', searchCleared: true }],
  }),
}));
vi.mock('@/server/auth', () => ({ getSessionUserId: async () => null }));
vi.mock('@/features/join/services/limit.ts', () => ({ inviteAllowed: async () => true }));
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => ({ findInvitation: async () => null }) }));
afterEach(cleanup);

describe('page titles', () => {
  it('the candidate pages and an invalid invitation say what they are in the tab', async () => {
    const slug = { params: Promise.resolve({ slug: 'does-not-exist' }) };
    expect((await jobsList()).title).toBe('Jobs');
    expect((await candidateSignUp()).title).toBe('Create free account');
    expect((await candidateSignIn()).title).toBe('Candidate sign-in');
    expect((await job(slug as never)).title).toBe('Job not found');
    expect((await invite({ searchParams: Promise.resolve({ token: 'nope' }) } as never)).title).toBe(
      'Invitation not valid',
    );
  });
});

describe('public pages lead somewhere', () => {
  it('an invalid invitation offers sign-in and the website', async () => {
    const page = await InvitePage({ searchParams: Promise.resolve({ token: 'nope' }) } as never);
    // StatusPage is an async server component, so it is called rather than mounted.
    render(await StatusPage(page.props as never));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Invitation not valid');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in');
    expect(screen.getByRole('link', { name: 'Go to Credalent' }).getAttribute('href')).toBe('/');
  });

  it('the candidate sign-in keeps its own logo and offers Jobs', async () => {
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const jobs = t('candidate.signIn.jobs');
    render(
      <CandidateSignInForm
        action={async () => undefined}
        next="/candidates/me"
        error={null}
        labels={{
          wordmark: 'Credalent',
          panelLabel: 'p',
          headline: 'h',
          panelLead: 'l',
          points: [],
          title: 't',
          lead: 'd',
          jobs,
          signIn: 's',
          passwordNote: 'n',
          or: 'o',
          google: 'g',
          noAccount: 'a',
          createAccount: 'c',
        }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Credalent' }).getAttribute('href')).toBe('/candidates');
    expect(screen.getByRole('link', { name: jobs }).getAttribute('href')).toBe('/jobs');
    // AIV-P0-011: two ways in and no email field, so no address is typed here (AGENTS.md 1.2).
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['s', 'g']);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('the old candidate jobs address redirects permanently, keeping the path and query', async () => {
    const moved = MovedJobsPage({
      params: Promise.resolve({ path: ['qa-lead'] }),
      searchParams: Promise.resolve({ q: 'qa' }),
    } as never);
    await expect(moved).rejects.toThrow('308:/jobs/qa-lead?q=qa');
  });

  it('the sitemap lists the website pages and open jobs, and no /candidates/jobs address', async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain('https://credalent.example');
    expect(urls).toContain('https://credalent.example/jobs/senior-ai-engineer-3f9a1c0b2d4e');
    expect(urls.join()).not.toContain('/candidates/jobs');
  });

  // SAFETY: mutation check: sitemap() skipped indexableJobs -> this test failed (the held listing was in the sitemap)
  it('the sitemap leaves out a listing that asks applicants to pay until a person chose "No problem" (#189)', async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).not.toContain('https://credalent.example/jobs/held-3f9a1c0b2d4f');
    expect(urls).toContain('https://credalent.example/jobs/cleared-3f9a1c0b2d50');
  });
});
