import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { mainOrigin } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, tab } from './gallery.ts';
import { sendToYoussef } from './portalRequest.ts';

// AIV-P1-356: every route in docs/01-design/screens.md in the dark theme, with synthetic data: axe (contrast included)
// and a visible focus ring. Each test is one person; every route's findings are collected, so one run names them all.

type Who = 'public' | 'recruiter' | 'candidate' | 'operator';
type Ids = Record<'jobId' | 'candidateId' | 'interviewId' | 'slug' | 'token' | 'opsWorkspace' | 'jobTypeId', string>;
type Entry = { pattern: string; who: Who; url: (ids: Ids) => string };

/** An id no row has: its page is the branded 404, which is a page to read in dark too. */
const NONE = '00000000-0000-4000-8000-000000000000';
const DEAD_TOKEN = 'A'.repeat(43);

const at = (pattern: string, who: Who, url: string | ((ids: Ids) => string)): Entry => ({
  pattern,
  who,
  url: typeof url === 'string' ? () => url : url,
});

/** The single route list. A route in screens.md missing here fails the first test below. */
const routes: Entry[] = [
  at('/', 'public', '/'),
  at('/signup', 'public', '/signup'),
  at('/privacy', 'public', '/privacy'),
  at('/sign-in', 'public', '/sign-in'),
  at('/candidates/sign-in', 'public', '/candidates/sign-in'),
  at('/app', 'recruiter', '/app'),
  at('/app/account', 'recruiter', '/app/account'),
  // The page with a change to confirm is read in both themes in mcp-journey.spec.ts, which can prepare one.
  at('/app/connector/confirm/[confirmationId]', 'recruiter', `/app/connector/confirm/${NONE}`),
  at('/app/jobs', 'recruiter', '/app/jobs'),
  at('/app/jobs/new', 'recruiter', '/app/jobs/new'),
  at('/app/jobs/[jobId]/rubric', 'recruiter', (i) => `/app/jobs/${i.jobId}/rubric`),
  // No such decision: the branded 404. The page with one is AppealClient.test.tsx's.
  at('/app/jobs/[jobId]/appeal/[decisionId]', 'recruiter', (i) => `/app/jobs/${i.jobId}/appeal/${NONE}`),
  at('/app/inbox', 'recruiter', '/app/inbox'),
  at('/app/jobs/[jobId]/candidates', 'recruiter', (i) => `/app/jobs/${i.jobId}/candidates`),
  at('/app/candidates/[candidateId]', 'recruiter', (i) => `/app/candidates/${i.candidateId}?job=${i.jobId}`),
  at('/app/jobs/[jobId]/compare', 'recruiter', (i) => `/app/jobs/${i.jobId}/compare`),
  at('/app/candidates', 'recruiter', '/app/candidates'),
  at('/r/[token]', 'public', (i) => `/r/${i.token}`),
  at('/pick/[token]', 'public', `/pick/${DEAD_TOKEN}`),
  at('/i/[token]', 'public', `/i/${DEAD_TOKEN}`),
  at('/t/[token]', 'public', `/t/${DEAD_TOKEN}`),
  at('/invited/[token]', 'public', `/invited/${DEAD_TOKEN}`),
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
  at('/app/settings/library', 'recruiter', '/app/settings/library'),
  at('/app/settings/library/definition/[id]', 'recruiter', '/app/settings/library/definition/new?kind=skill'),
  at('/app/settings/library/templates/[id]', 'recruiter', '/app/settings/library/templates/new'),
  at('/app/jobs/[jobId]/import', 'recruiter', (i) => `/app/jobs/${i.jobId}/import`),
  at('/app/jobs/[jobId]/evidence', 'recruiter', (i) => `/app/jobs/${i.jobId}/evidence`),
  at('/app/jobs/[jobId]/calibrate', 'recruiter', (i) => `/app/jobs/${i.jobId}/calibrate`),
  at('/app/jobs/[jobId]/message', 'recruiter', (i) => `/app/jobs/${i.jobId}/message`),
  at('/app/jobs/[jobId]/add-from-candidates', 'recruiter', (i) => `/app/jobs/${i.jobId}/add-from-candidates`),
  at('/app/value', 'recruiter', '/app/value'),
  at('/app/settings/members', 'recruiter', '/app/settings/members'),
  at('/app/settings/members/roles', 'recruiter', '/app/settings/members/roles'),
  at('/app/settings/members/new', 'recruiter', '/app/settings/members/new'),
  at('/app/settings/members/import', 'recruiter', '/app/settings/members/import'),
  // Nobody has this id: the 404. A person's page is read in light in invite-members.spec.ts.
  at('/app/settings/members/[userId]', 'recruiter', `/app/settings/members/${NONE}`),
  at('/app/settings/support-access', 'recruiter', '/app/settings/support-access'),
  at('/app/settings/data-requests', 'recruiter', '/app/settings/data-requests'),
  at('/app/settings/groups', 'recruiter', '/app/settings/groups'),
  at('/app/settings/plan', 'recruiter', '/app/settings/plan'),
  at('/app/notifications', 'recruiter', '/app/notifications'),
  at('/app/help', 'recruiter', '/app/help'),
  at('/app/help/new', 'recruiter', '/app/help/new'),
  // A request with its conversation is read in light in help.spec.ts and ops-support.spec.ts, which make one.
  at('/app/help/[requestId]', 'recruiter', `/app/help/${NONE}`),
  at('/invite', 'public', '/invite'),
  at('/invite/welcome', 'recruiter', '/invite/welcome'),
  // An operator invitation (AIV-P2-202): with no token it reads "no longer valid".
  at('/invite/team', 'public', '/invite/team'),
  at('/candidates', 'public', '/candidates'),
  at('/jobs', 'public', '/jobs'),
  at('/jobs/[slug]', 'public', (i) => `/jobs/${i.slug}`),
  at('/jobs/[slug]/apply', 'candidate', (i) => `/jobs/${i.slug}/apply`),
  at('/candidates/cv-check', 'public', '/candidates/cv-check'),
  at('/candidates/signup', 'public', '/candidates/signup'),
  at('/candidates/me', 'candidate', '/candidates/me'),
  // No such token: "This link is not valid." A live link needs an email, which the sweep does not send.
  at('/candidates/data-request/[token]', 'public', `/candidates/data-request/${DEAD_TOKEN}`),
  at('/candidates/me/notifications', 'candidate', '/candidates/me/notifications'),
  at('/candidates/plans', 'candidate', '/candidates/plans'),
  at('/candidates/plus/checkout', 'candidate', '/candidates/plus/checkout'),
  at('/candidates/plus', 'candidate', '/candidates/plus'),
  at('/candidates/plus/address', 'candidate', '/candidates/plus/address'),
  at('/candidates/me/cv/[jobSlug]', 'candidate', (i) => `/candidates/me/cv/${i.slug}`),
  at('/ops/business', 'operator', '/ops/business'),
  at('/ops/business/sales', 'operator', '/ops/business/sales'),
  at('/ops/business/profit', 'operator', '/ops/business/profit'),
  at('/ops/business/customers', 'operator', '/ops/business/customers'),
  at('/ops/business/how-people-come', 'operator', '/ops/business/how-people-come'),
  at('/ops/business/support', 'operator', '/ops/business/support'),
  at('/ops/business/what-if', 'operator', '/ops/business/what-if'),
  at('/ops/business/report', 'operator', '/ops/business/report'),
  at('/ops/business/pilot', 'operator', '/ops/business/pilot'),
  at('/ops/**', 'operator', '/ops/not-a-page'),
  at('/ops', 'operator', '/ops'),
  at('/ops/health', 'operator', '/ops/health'),
  at('/ops/audit', 'operator', '/ops/audit'),
  at('/ops/events', 'operator', '/ops/events'),
  at('/ops/notifications', 'operator', '/ops/notifications'),
  at('/ops/notifications/new', 'operator', '/ops/notifications/new'),
  at('/ops/notifications/automatic', 'operator', '/ops/notifications/automatic'),
  at('/ops/requests', 'operator', '/ops/requests'),
  at('/ops/support', 'operator', '/ops/support'),
  at('/ops/support/[requestId]', 'operator', `/ops/support/${NONE}`),
  at('/ops/support/problems/[problemId]', 'operator', `/ops/support/problems/${NONE}`),
  at('/ops/workspaces', 'operator', '/ops/workspaces'),
  at('/ops/workspaces/[id]', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}`),
  at('/ops/workspaces/[id]/people', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/people`),
  at('/ops/workspaces/[id]/subscription', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/subscription`),
  at('/ops/workspaces/[id]/invoices', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/invoices`),
  at('/ops/workspaces/[id]/support', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/support`),
  at('/ops/workspaces/[id]/messages', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/messages`),
  at('/ops/workspaces/[id]/activity', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/activity`),
  // Without a grant in force this is the 403 page, which the sweep also draws in the dark theme.
  at('/ops/workspaces/[id]/setup', 'operator', (i) => `/ops/workspaces/${i.opsWorkspace}/setup`),
  at('/ops/billing', 'operator', '/ops/billing'),
  at('/ops/billing/plans', 'operator', '/ops/billing/plans'),
  at('/ops/billing/invoices', 'operator', '/ops/billing/invoices'),
  at('/ops/billing/invoices/new', 'operator', '/ops/billing/invoices/new'),
  at('/ops/billing/transactions', 'operator', '/ops/billing/transactions'),
  at('/ops/billing/features', 'operator', '/ops/billing/features'),
  at('/ops/billing/features/[key]', 'operator', '/ops/billing/features/example-feature'),
  at('/ops/billing/countries', 'operator', '/ops/billing/countries'),
  at('/ops/billing/new', 'operator', '/ops/billing/new'),
  at('/ops/billing/plans/new', 'operator', '/ops/billing/plans/new'),
  at('/ops/moderation', 'operator', '/ops/moderation'),
  at('/ops/privacy', 'operator', '/ops/privacy'),
  at('/ops/master-data', 'operator', '/ops/master-data'),
  at('/ops/master-data/families', 'operator', '/ops/master-data/families'),
  at('/ops/master-data/skills', 'operator', '/ops/master-data/skills'),
  at('/ops/master-data/skills/new', 'operator', '/ops/master-data/skills/new'),
  at('/ops/master-data/skills/[key]/edit', 'operator', '/ops/master-data/skills/prompt_design/edit'),
  at('/ops/master-data/skills/review', 'operator', '/ops/master-data/skills/review'),
  at('/ops/master-data/competencies', 'operator', '/ops/master-data/competencies'),
  at('/ops/master-data/competencies/new', 'operator', '/ops/master-data/competencies/new'),
  at(
    '/ops/master-data/competencies/[key]/edit',
    'operator',
    '/ops/master-data/competencies/system_design_in_production/edit',
  ),
  at('/ops/master-data/job-types/[key]/edit', 'operator', '/ops/master-data/job-types/software_engineering/edit'),
  at('/ops/master-data/job-types/new', 'operator', '/ops/master-data/job-types/new'),
  at('/ops/master-data/job-types/[id]', 'operator', (i) => `/ops/master-data/job-types/${i.jobTypeId}`),
  at('/ops/master-data/job-types', 'operator', '/ops/master-data/job-types'),
  at('/ops/master-data/industry-packs', 'operator', '/ops/master-data/industry-packs'),
  at('/ops/master-data/industry-packs/[key]', 'operator', '/ops/master-data/industry-packs/payments_fintech'),
  at('/ops/master-data/industry-packs/new', 'operator', '/ops/master-data/industry-packs/new'),
  at('/ops/master-data/industry-packs/[key]/edit', 'operator', '/ops/master-data/industry-packs/payments_fintech/edit'),
  at(
    '/ops/master-data/industry-packs/[key]/competencies/new',
    'operator',
    '/ops/master-data/industry-packs/payments_fintech/competencies/new',
  ),
  at(
    '/ops/master-data/industry-packs/[key]/competencies/[position]/edit',
    'operator',
    '/ops/master-data/industry-packs/payments_fintech/competencies/0/edit',
  ),
  at('/ops/master-data/versions', 'operator', '/ops/master-data/versions'),
  at('/ops/master-data/versions/[n]', 'operator', '/ops/master-data/versions/1'),
  at('/ops/master-data/evaluations', 'operator', '/ops/master-data/evaluations'),
  at('/ops/master-data/import', 'operator', '/ops/master-data/import'),
  at('/ops/quality', 'operator', '/ops/quality'),
  at('/ops/ai', 'operator', '/ops/ai'),
  at('/ops/team', 'operator', '/ops/team'),
  at('/ops/team/roles', 'operator', '/ops/team/roles'),
  at('/ops/team/new', 'operator', '/ops/team/new'),
  at('/ops/team/[operatorId]', 'operator', `/ops/team/${NONE}`),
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

// Guards the helper every spec's axe check rests on (AIV-P0-032).
// SAFETY: mutation check: emptied the body of expectAccessible -> this test failed
test('Scenario: Every visited page is checked by axe', async ({ page }) => {
  // A deliberately failing page: an image with no text alternative is a critical violation (axe rule image-alt).
  await page.setContent('<html lang="en"><title>Fixture</title><main><img id="no-alt" src="data:,"></main></html>');
  await expect(expectAccessible(page)).rejects.toThrow(/"image-alt"[\s\S]*"critical"[\s\S]*"#no-alt"/);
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
  // The page opens with focus on <main>; where it holds no control the first Tab
  // leaves the document, and the next one comes back in at the skip link.
  if (await page.evaluate(() => document.activeElement === document.body)) await tab(page);
  return page.evaluate(async () => {
    const el = document.activeElement;
    if (!el || el === document.body) return 'nothing took focus';
    // `transition-colors` fades the ring in too: read it once it has settled.
    await Promise.allSettled(el.getAnimations().map((a) => a.finished));
    const probe = document.createElement('i');
    probe.style.color = 'var(--focus)';
    document.body.append(probe);
    const focus = getComputedStyle(probe).color;
    probe.remove();
    const own = getComputedStyle(el);
    // The select that carries its label inside (ToolbarSelect) draws the ring on its frame, the control's parent
    // (`has-focus-visible:outline-*`), and none on the button itself. An outline only: a parent's shadow is no ring.
    const frame = el.parentElement ? getComputedStyle(el.parentElement) : null;
    const framed = own.outlineStyle === 'none' && frame !== null && frame.outlineStyle !== 'none';
    const s = framed && frame ? frame : own;
    const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
    if (!outline && s.boxShadow === 'none') return `no ring on <${el.localName}>`;
    return outline && s.outlineColor !== focus ? `ring ${s.outlineColor} is not --focus ${focus}` : '';
  });
}

const people: Who[] = ['public', 'recruiter', 'candidate', 'operator'];

for (const who of people) {
  const mine = routes.filter((r) => r.who === who);
  test(`Scenario Outline: ${who} routes have no violations and a visible focus ring (dark)`, async ({ browser }) => {
    test.setTimeout(60_000 + mine.length * 30_000);
    const { page, context } = await newPage(browser);
    await context.addCookies([{ name: 'theme', value: 'dark', url: mainOrigin }]);
    if (who === 'recruiter') await signIn(page, { email: 'ap@example.com' });
    if (who === 'candidate') await signIn(page, { email: 'sara@example.com', from: '/candidates/sign-in' });
    if (who === 'operator') await signInOperator(page, 'pia.platform@example.com');
    const findings: string[] = [];
    const statuses: string[] = [];
    for (const route of mine) {
      try {
        const response = await page.goto(route.url(ids));
        statuses.push(`${response?.status()} ${route.pattern}`);
        if ((response?.status() ?? 0) >= 500) findings.push(`${route.pattern}: status ${response?.status()}`);
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await expectAccessible(page);
        const ring = await focusRingProblem(page);
        if (ring) findings.push(`${route.pattern}: focus ring: ${ring}`);
      } catch (error) {
        findings.push(`${route.pattern}: ${String(error instanceof Error ? error.message : error).slice(0, 1500)}`);
      }
    }
    await test.info().attach('statuses', { body: statuses.join('\n'), contentType: 'text/plain' });
    await context.close();
    expect(findings).toEqual([]);
  });
}
