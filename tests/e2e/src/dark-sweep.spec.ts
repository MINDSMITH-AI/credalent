import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, tab, themes } from './gallery.ts';
import { sendToYoussef } from './portalRequest.ts';

// AIV-P1-356: every route in docs/01-design/screens.md, once per theme, with synthetic data: axe (contrast included),
// a visible focus ring, and a screenshot per route and theme attached to the run for review (not a baseline). Each test
// is one person and one theme; every route's findings are collected, so one run names them all.
// shortcut: 390 px covers the representative routes marked `small` below, not the whole list, to keep the run short;
// widen it by marking more routes.

type Who = 'public' | 'recruiter' | 'candidate' | 'operator';
type Ids = Record<'jobId' | 'candidateId' | 'interviewId' | 'slug' | 'token' | 'opsWorkspace' | 'jobTypeId', string>;
type Entry = { pattern: string; who: Who; url: (ids: Ids) => string; small?: true };

/** An id no row has: its page is the branded 404, which is a page to read in dark too. */
const NONE = '00000000-0000-4000-8000-000000000000';
const DEAD_TOKEN = 'A'.repeat(43);

const at = (pattern: string, who: Who, url: string | ((ids: Ids) => string), small?: true): Entry => ({
  pattern,
  who,
  url: typeof url === 'string' ? () => url : url,
  ...(small && { small }),
});

/** The single route list. A route in screens.md missing here fails the first test below. */
const routes: Entry[] = [
  at('/', 'public', '/', true),
  at('/signup', 'public', '/signup'),
  at('/sign-in', 'public', '/sign-in', true),
  at('/candidates/sign-in', 'public', '/candidates/sign-in'),
  at('/app', 'recruiter', '/app', true),
  at('/app/account', 'recruiter', '/app/account'),
  at('/app/jobs', 'recruiter', '/app/jobs', true),
  at('/app/jobs/new', 'recruiter', '/app/jobs/new'),
  at('/app/jobs/[jobId]/rubric', 'recruiter', (i) => `/app/jobs/${i.jobId}/rubric`),
  at('/app/inbox', 'recruiter', '/app/inbox'),
  at('/app/jobs/[jobId]/candidates', 'recruiter', (i) => `/app/jobs/${i.jobId}/candidates`, true),
  at('/app/candidates/[candidateId]', 'recruiter', (i) => `/app/candidates/${i.candidateId}?job=${i.jobId}`, true),
  at('/app/jobs/[jobId]/compare', 'recruiter', (i) => `/app/jobs/${i.jobId}/compare`),
  at('/app/candidates', 'recruiter', '/app/candidates'),
  at('/r/[token]', 'public', (i) => `/r/${i.token}`),
  at('/pick/[token]', 'public', `/pick/${DEAD_TOKEN}`),
  at('/i/[token]', 'public', `/i/${DEAD_TOKEN}`),
  at('/t/[token]', 'public', `/t/${DEAD_TOKEN}`),
  at('/app/interviews', 'recruiter', '/app/interviews'),
  at('/app/jobs/[jobId]/interviews', 'recruiter', (i) => `/app/jobs/${i.jobId}/interviews`),
  at('/app/interviews/[interviewId]', 'recruiter', (i) => `/app/interviews/${i.interviewId}`),
  at('/app/interviews/[interviewId]/live', 'recruiter', (i) => `/app/interviews/${i.interviewId}/live`),
  at('/app/jobs/[jobId]/pack', 'recruiter', (i) => `/app/jobs/${i.jobId}/pack`),
  at('/app/jobs/[jobId]/packs/[packId]', 'recruiter', (i) => `/app/jobs/${i.jobId}/packs/${NONE}`),
  at('/app/jobs/[jobId]/packs/[packId]/preview', 'recruiter', (i) => `/app/jobs/${i.jobId}/packs/${NONE}/preview`),
  at('/share/[token]', 'public', `/share/${DEAD_TOKEN}`),
  at('/app/packs', 'recruiter', '/app/packs'),
  at('/app/settings', 'recruiter', '/app/settings'),
  at('/app/jobs/[jobId]/import', 'recruiter', (i) => `/app/jobs/${i.jobId}/import`),
  at('/app/jobs/[jobId]/evidence', 'recruiter', (i) => `/app/jobs/${i.jobId}/evidence`),
  at('/app/jobs/[jobId]/calibrate', 'recruiter', (i) => `/app/jobs/${i.jobId}/calibrate`),
  at('/app/jobs/[jobId]/message', 'recruiter', (i) => `/app/jobs/${i.jobId}/message`),
  at('/app/pool', 'recruiter', '/app/pool'),
  at('/app/value', 'recruiter', '/app/value'),
  at('/candidates', 'public', '/candidates', true),
  at('/jobs', 'public', '/jobs', true),
  at('/jobs/[slug]', 'public', (i) => `/jobs/${i.slug}`),
  at('/jobs/[slug]/apply', 'candidate', (i) => `/jobs/${i.slug}/apply`),
  at('/candidates/cv-check', 'public', '/candidates/cv-check'),
  at('/candidates/signup', 'public', '/candidates/signup'),
  at('/candidates/me', 'candidate', '/candidates/me', true),
  at('/candidates/plans', 'candidate', '/candidates/plans'),
  at('/candidates/plus/checkout', 'candidate', '/candidates/plus/checkout'),
  at('/candidates/plus', 'candidate', '/candidates/plus'),
  at('/candidates/plus/address', 'candidate', '/candidates/plus/address'),
  at('/candidates/me/cv/[jobSlug]', 'candidate', (i) => `/candidates/me/cv/${i.slug}`),
  at('/ops/**', 'operator', '/ops/not-a-page'),
  at('/ops', 'operator', '/ops', true),
  at('/ops/health', 'operator', '/ops/health'),
  at('/ops/audit', 'operator', '/ops/audit'),
  at('/ops/workspaces', 'operator', '/ops/workspaces'),
  at('/ops/workspaces/[id]', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}`),
  at('/ops/billing', 'operator', '/ops/billing'),
  at('/ops/billing/plans', 'operator', '/ops/billing/plans'),
  at('/ops/billing/invoices', 'operator', '/ops/billing/invoices'),
  at('/ops/billing/invoices/new', 'operator', '/ops/billing/invoices/new'),
  at('/ops/billing/features', 'operator', '/ops/billing/features'),
  at('/ops/billing/features/[key]', 'operator', '/ops/billing/features/example-feature'),
  at('/ops/billing/new', 'operator', '/ops/billing/new'),
  at('/ops/billing/plans/new', 'operator', '/ops/billing/plans/new'),
  at('/ops/moderation', 'operator', '/ops/moderation'),
  at('/ops/privacy', 'operator', '/ops/privacy'),
  at('/ops/master-data', 'operator', '/ops/master-data'),
  at('/ops/master-data/job-types/new', 'operator', '/ops/master-data/job-types/new'),
  at('/ops/master-data/job-types/[id]', 'operator', (i) => `/ops/master-data/job-types/${i.jobTypeId}`),
  at('/ops/quality', 'operator', '/ops/quality'),
];

/** The routes screens.md names: every backticked path, without its query. A prose path may write the job id as <id>: the same route. Prose paths (files, packages) do not start with "/app" etc. */
function screenRoutes() {
  const text = readFileSync(join(import.meta.dirname, '../../../docs/01-design/screens.md'), 'utf8');
  const found = [...text.matchAll(/`(\/[^`\s]*)`/g)].map((m) =>
    ((m[1] ?? '').split('?')[0] ?? '').replace('/jobs/<id>/', '/jobs/[jobId]/'),
  );
  return [...new Set(found.filter((p) => p !== '' && !p.startsWith('/Volumes')))];
}

test('Scenario: Every route is covered: each route in screens.md is in the sweep', () => {
  const swept = new Set(routes.map((r) => r.pattern));
  expect(screenRoutes().filter((p) => !swept.has(p))).toEqual([]);
  expect(routes.map((r) => r.pattern).length).toBe(swept.size);
});

const hrefs = (page: Page, prefix: string) =>
  page.locator(`a[href^="${prefix}"]`).evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
const uuidIn = (list: (string | null)[]) =>
  list.map((h) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.exec(h ?? '')?.[0]).find(Boolean) ??
  '';

let ids: Ids;

async function newPage(browser: Browser) {
  const context = await browser.newContext({ baseURL: mainOrigin });
  return { page: await context.newPage(), context };
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  const { token } = await sendToYoussef();
  const found: Ids = {
    jobId: NONE,
    candidateId: NONE,
    interviewId: NONE,
    slug: 'nowhere',
    token,
    opsWorkspace: NONE,
    jobTypeId: NONE,
  };
  const visitor = await newPage(browser);
  await visitor.page.goto('/jobs');
  found.slug =
    (await hrefs(visitor.page, '/jobs/')).map((h) => h.split('/')[2]?.split('?')[0]).find((s) => s && s !== 'search') ??
    found.slug;
  await visitor.context.close();

  const recruiter = await newPage(browser);
  await signIn(recruiter.page, { email: 'ap@example.com' });
  await recruiter.page.waitForURL(/\/app/);
  await recruiter.page.goto('/app/jobs');
  const job = recruiter.page.getByRole('link', { name: /Senior AI Engineer/ }).first();
  found.jobId = uuidIn([await job.getAttribute('href')]) || found.jobId;
  await recruiter.page.goto(`/app/jobs/${found.jobId}/candidates`);
  found.candidateId = uuidIn(await hrefs(recruiter.page, '/app/candidates/')) || found.candidateId;
  await recruiter.page.goto('/app/interviews');
  found.interviewId = uuidIn(await hrefs(recruiter.page, '/app/interviews/')) || found.interviewId;
  await recruiter.context.close();

  const operator = await newPage(browser);
  await signInOperator(operator.page, 'pia.platform@example.com');
  await operator.page.goto('/ops/workspaces');
  found.opsWorkspace = uuidIn(await hrefs(operator.page, '/ops/workspaces/')) || found.opsWorkspace;
  await operator.page.goto('/ops/master-data');
  found.jobTypeId = uuidIn(await hrefs(operator.page, '/ops/master-data/job-types/')) || found.jobTypeId;
  await operator.context.close();
  // A route whose id is missing would audit the 404 in its place and pass.
  expect(Object.entries(found).filter(([k, v]) => k !== 'jobTypeId' && (v === NONE || v === 'nowhere'))).toEqual([]);
  ids = found;
});

/** Why the focus ring is not visible on the focused control, or '' when it is (WCAG 2.4.7); in dark it is the highlighter yellow. */
async function focusRingProblem(page: Page) {
  await tab(page);
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return 'nothing took focus';
    const probe = document.createElement('i');
    probe.style.color = 'var(--focus)';
    document.body.append(probe);
    const focus = getComputedStyle(probe).color;
    probe.remove();
    const s = getComputedStyle(el);
    const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
    if (!outline && s.boxShadow === 'none') return `no ring on <${el.localName}>`;
    return outline && s.outlineColor !== focus ? `ring ${s.outlineColor} is not --focus ${focus}` : '';
  });
}

const widths = [
  { width: 1280, height: 800, small: false },
  { width: 390, height: 844, small: true },
];
const people: Who[] = ['public', 'recruiter', 'candidate', 'operator'];

for (const { width, height, small } of widths)
  for (const theme of themes)
    for (const who of people) {
      const mine = routes.filter((r) => r.who === who && (!small || r.small));
      if (mine.length === 0) continue;
      test.describe(`${width}px ${theme}`, () => {
        test.use({ viewport: { width, height } });
        test(`Scenario Outline: ${who} routes have no violations and a visible focus ring (${theme}, ${width}px)`, async ({
          browser,
        }, testInfo) => {
          test.setTimeout(60_000 + mine.length * 30_000);
          const { page, context } = await newPage(browser);
          await context.addCookies([{ name: 'theme', value: theme, url: mainOrigin }]);
          if (who === 'recruiter') await signIn(page, { email: 'ap@example.com' });
          if (who === 'candidate') await signIn(page, { email: 'sara@example.com', from: '/candidates/sign-in' });
          if (who === 'operator') await signInOperator(page, 'pia.platform@example.com');
          const findings: string[] = [];
          const statuses: string[] = [];
          for (const route of mine) {
            const path = route.url(ids);
            try {
              const response = await page.goto(path);
              statuses.push(`${response?.status()} ${route.pattern}`);
              if ((response?.status() ?? 0) >= 500) findings.push(`${route.pattern}: status ${response?.status()}`);
              await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
              await expectAccessible(page);
              const ring = await focusRingProblem(page);
              if (ring) findings.push(`${route.pattern}: focus ring: ${ring}`);
            } catch (error) {
              findings.push(
                `${route.pattern}: ${String(error instanceof Error ? error.message : error).slice(0, 1500)}`,
              );
            }
            await testInfo.attach(`${route.pattern} ${theme} ${width}`, {
              body: await page.screenshot({ fullPage: true }),
              contentType: 'image/png',
            });
          }
          await testInfo.attach('statuses', { body: statuses.join('\n'), contentType: 'text/plain' });
          await context.close();
          expect(findings).toEqual([]);
        });
      });
    }

// Meaning does not depend on the theme (AIV-P1-356): the ranking and a profile in dark.
test('Scenario: Meaning does not depend on the theme: hatched claim range, solid score, ink-underlined highlight, icon and word on status', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { page, context } = await newPage(browser);
  await context.addCookies([{ name: 'theme', value: 'dark', url: mainOrigin }]);
  await signIn(page, { email: 'ap@example.com' });
  await page.goto(`/app/jobs/${ids.jobId}/candidates`);
  const claimed = page.locator('[data-part="claimed"]').first();
  await expect(claimed).toBeVisible();
  // The claim range is a pattern, never a flat fill: a gradient on the bar, a dashed stroke on the Credalent Blue ring.
  const pattern = await claimed.evaluate((el) => {
    const s = getComputedStyle(el);
    return `${s.backgroundImage} ${s.strokeDasharray}`;
  });
  expect(pattern).toMatch(/gradient|\d(px)?[ ,]+\d/);
  // The backed part is solid: a plain fill on the bar, a stroke on the ring.
  const solid = page.locator('[data-part="solid"], .score-solid, [data-part="backed"]').first();
  await expect(solid).toBeVisible();
  expect(await solid.evaluate((el) => getComputedStyle(el).backgroundColor + getComputedStyle(el).stroke)).not.toBe(
    'rgba(0, 0, 0, 0)none',
  );
  await page.goto(`/app/candidates/${ids.candidateId}?job=${ids.jobId}`);
  const mark = page.locator('mark').first();
  await expect(mark).toBeVisible();
  const style = await mark.evaluate((el) => {
    const s = getComputedStyle(el);
    return { line: s.textDecorationLine, color: s.color, fill: s.backgroundColor };
  });
  expect(style.line).toContain('underline');
  expect(style.fill).not.toBe('rgba(0, 0, 0, 0)');
  // Status chips carry an icon with their word (DESIGN.md): a chip with colour and no icon is a finding.
  const bare = await page
    .locator('main [class*="bg-ok-bg"], main [class*="bg-warn-bg"], main [class*="bg-err-bg"]')
    .evaluateAll((els) =>
      els
        .filter((el) => !el.querySelector('svg') || !(el.textContent ?? '').trim())
        .map((el) => el.outerHTML.slice(0, 80)),
    );
  expect(bare).toEqual([]);
  await context.close();
});
