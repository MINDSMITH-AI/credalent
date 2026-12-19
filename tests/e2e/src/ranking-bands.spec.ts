import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { CV_ROLE_LIMIT, CV_SKILL_LIMIT } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Locator, Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-244 (J2 step 3): claims-only candidates rank in tied bands of the "up to" score, 10 points wide on this
// 8-competency guide, in the order they applied. Its own workspace: Ayesha Perera (admin) and a QA Automation Engineer
// job. Hessa, Hala and Maria have checked work (35, 25, 15 backed); Kristine (up to 45), Noura (45), Imran (49), Lukas
// (15) and Paolo (0) have CV claims only, and applied in that order after Paolo. Every need is level 3 and the score
// is capped at it (AIV-P1-271), so a claim at 3 or above counts its whole weight and one at 2 two thirds. No worker runs.
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1280, height: 800 } });

const WEIGHTS = [35, 25, 15, 10, 5, 4, 3, 3];
/** [name, checked work or a CV claim, [competency index, level]], in application order. */
const CAST = [
  ['Paolo Garcia', 'claim', [[0, 0]]],
  ['Lukas Schmidt', 'claim', [[2, 4]]],
  [
    'Kristine Dela Cruz',
    'claim',
    [
      [0, 5],
      [2, 2],
    ],
  ],
  [
    'Noura Al Ketbi',
    'claim',
    [
      [0, 5],
      [3, 3],
    ],
  ],
  [
    'Imran Qureshi',
    'claim',
    [
      [0, 5],
      [3, 5],
      [5, 5],
    ],
  ],
  ['Hessa Al Mazrouei', 'work', [[0, 5]]],
  ['Hala Saleh', 'work', [[1, 5]]],
  ['Maria Santos', 'work', [[2, 5]]],
] as const;
const ORDER = [
  'Hessa Al Mazrouei',
  'Hala Saleh',
  'Maria Santos',
  'Kristine Dela Cruz',
  'Noura Al Ketbi',
  'Imran Qureshi',
  'Lukas Schmidt',
  'Paolo Garcia',
];
const RULE =
  'Candidates with only claims are grouped in bands of 10 points of the “up to” score: that is how far the score moved when the same CV was read again (measured 4 December 2026). Within a band, candidates are listed in the order they applied.';

/** A line of a CV as CV parsing stores it: a claim with nothing to inspect. */
const cvLine = (excerpt: string, limit: string) => ({
  excerpt,
  excerptSpan: 'page 1',
  provenance: 'claim' as const,
  strength: 'claim' as const,
  limit,
});

let creator: string;
/** A hiring owner in the workspace granted no job. */
let owner: string;
let workspaceId: string;
let jobId: string;
/** Kristine Dela Cruz's person id: her profile's address. */
let kristine: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ayesha+bands-${stamp}@example.com`;
  owner = `hana+bands-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Bands ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'QA Automation Engineer',
        jobType: 'ai_llm_engineering',
        description: 'QA Automation Engineer, synthetic e2e job for the claims-only bands.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable test suites.',
        competencies: WEIGHTS.map((weightPercent, i) => ({
          name: `Testing competency ${i + 1}`,
          evidenceExpected: `Evidence of testing competency ${i + 1}`,
          weightPercent,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        })),
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, [name, kind, links]] of CAST.entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        const competencies = links.map(([at, level]) => ({
          jobId: job.id,
          competencyId: rubric.competencies[at]?.id ?? '',
          level,
        }));
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source:
            kind === 'work'
              ? {
                  kind: 'repository',
                  label: 'checkout-e2e',
                  url: 'https://code.credalent.example/candidate/checkout-e2e',
                  blobFileId: null,
                  capturedAt: new Date('2026-11-10T08:00:00.000Z'),
                  checkedAt: new Date('2026-11-12T08:00:00.000Z'),
                  checkMethod: 'Commit history',
                }
              : {
                  kind: 'cv',
                  label: 'CV',
                  url: null,
                  blobFileId: null,
                  capturedAt: new Date('2026-11-10T08:00:00.000Z'),
                  checkedAt: null,
                  checkMethod: null,
                },
          items:
            kind === 'work'
              ? [
                  {
                    excerpt: 'authored 148 of 171 test cases',
                    excerptSpan: null,
                    provenance: 'corroborated',
                    strength: 'strong',
                    limit: 'Shows the tests, not how they were used.',
                    competencies,
                  },
                ]
              : // One CV line per competency: one line cited for several widens "up to" once (AIV-P1-285).
                competencies.map((competency, n) => ({
                  excerpt: `built the regression suite for the checkout flow (${n + 1})`,
                  excerptSpan: 'page 1',
                  provenance: 'claim' as const,
                  strength: 'supporting' as const,
                  limit: 'A line in the CV; nothing to inspect yet.',
                  competencies: [competency],
                })),
          synthetic: true,
        });
        // AIV-P1-256: the rest of Kristine's CV as CV parsing stores it, linked to no competency of this job: two
        // positions with their dates, a statement and a skills-list entry. None of it changes her score.
        if (name === 'Kristine Dela Cruz') {
          kristine = personId;
          const { itemIds } = await evidence.recordEvidence(ctx, {
            candidateId: personId,
            source: {
              kind: 'cv',
              label: 'CV',
              url: null,
              blobFileId: null,
              capturedAt: new Date('2026-11-10T08:00:00.000Z'),
              checkedAt: null,
              checkMethod: null,
            },
            items: [
              cvLine('Test Automation Lead, Harbour Retail', CV_ROLE_LIMIT),
              cvLine('QA Engineer, Gulf Logistics', CV_ROLE_LIMIT),
              cvLine(
                'Led a team of 12 test engineers across three countries.',
                'CV statement only; nothing to inspect yet.',
              ),
              cvLine('Playwright', CV_SKILL_LIMIT),
            ],
            synthetic: true,
          });
          // Written to the tables directly: only CV parsing stores a position's dates (AIV-P1-251) and a listed
          // profile's expansion (AIV-P1-112), and no worker or model runs in this harness; the evidence contract's
          // `recordEvidence` takes neither. Same shape as tests/e2e/seed.ts stores them.
          for (const [at, dates] of [
            [0, 'Mar 2019 – Present'],
            [1, 'Jun 2015 - Feb 2019'],
          ] as const)
            await ctx.tx.execute(
              sql`update evidence.item set date_excerpt = ${dates}, date_excerpt_span = 'page 1' where id = ${itemIds[at] ?? ''}`,
            );
          // Her CV lists a GitHub profile whose read has not run because Credalent's GitHub reader app is unavailable (AIV-P1-259).
          await ctx.tx.execute(sql`insert into evidence.profile_expansion (workspace_id, id, candidate_id, login,
              synthetic, status, queued, reader_app_unavailable)
            values (${made.workspaceId}, ${crypto.randomUUID()}, ${personId}, 'kristine-dela-cruz-credalent-example',
              true, 'pending', 0, true)`);
          // And a repository whose read waits for the same reason: a pending source with no items, which scores nothing.
          const sourceId = crypto.randomUUID();
          await ctx.tx.execute(sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, url,
              captured_at, synthetic, created_at)
            values (${sourceId}, ${made.workspaceId}, ${personId}, 'repository', 'ledger-sync',
              'https://github.com/kristine-dela-cruz-credalent-example/ledger-sync', now(), true, now())`);
          await ctx.tx.execute(sql`insert into evidence.repository_read (workspace_id, source_id, candidate_id, url,
              emails, status, reader_app_unavailable)
            values (${made.workspaceId}, ${sourceId}, ${personId},
              'https://github.com/kristine-dela-cruz-credalent-example/ledger-sync', '{}', 'pending', true)`);
        }
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
      }
    });
    const ownerId = await syntheticUser(db, owner);
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${ownerId}, 'hiring_owner', 'active')`),
    );
    await workspaces.switchWorkspace({ userId: ownerId }, workspaceId);
  } finally {
    await db.$client.end();
  }
});

const table = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });
const boxes = (page: Page) => table(page).getByRole('checkbox', { name: /^Select [A-Z]/ });
const row = (page: Page, name: string) => table(page).getByRole('row').filter({ hasText: name });
// Every band heads "Claims only" ("· tied" when it holds two or more people, AIV-P1-488), so a band is found by its first member.
const band = (page: Page, firstMember: string) =>
  table(page)
    .getByRole('rowgroup')
    .filter({ has: page.getByRole('rowheader', { name: /^Claims only/ }) })
    .filter({ has: page.getByRole('checkbox', { name: `Select ${firstMember}` }) });

/** The candidates a set of row checkboxes names, in the displayed order. */
const named = (checkboxes: Locator) =>
  checkboxes.evaluateAll((els) =>
    els.map((el) => (el as HTMLInputElement).labels?.[0]?.textContent?.replace(/^Select /, '')),
  );

async function openRanking(page: Page, signedIn = false) {
  if (!signedIn) await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page).toHaveTitle('Ranking · QA Automation Engineer · Credalent', { timeout: 15_000 });
  // AIV-P1-322: every assessed candidate is in the table, all eight, six a page (AIV-P1-551).
  await expect(boxes(page)).toHaveCount(6);
  await expect(page.getByText('Showing 1–6 of 8 · 8 assessed')).toBeVisible();
}
const PAGE_1 = ORDER.slice(0, 6);
const PAGE_2 = ORDER.slice(6);
const nextPage = (page: Page) => page.getByRole('button', { name: 'Next page' }).click();

/** Audit entries, outbox emails and application stages of the workspace: what a ranking read must not change. */
async function writes() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => ({
      audited: (await tx.execute<{ n: number }>(sql`select count(*)::int as n from audit.entry`))[0]?.n,
      emails: (await tx.execute<{ n: number }>(sql`select count(*)::int as n from notifications.outbox`))[0]?.n,
      stages: (await tx.execute<{ stage: string }>(sql`select stage from intake.application order by id`)).map(
        (r) => r.stage,
      ),
    }));
  } finally {
    await db.$client.end();
  }
}

test('Scenarios: Claims-only candidates are grouped in bands of 10, in application order, below every backed candidate', async ({
  page,
}) => {
  await openRanking(page);
  expect(await named(band(page, 'Kristine Dela Cruz').getByRole('checkbox'))).toEqual([
    'Kristine Dela Cruz',
    'Noura Al Ketbi',
    'Imran Qureshi',
  ]);
  // Every assessed candidate shows (AIV-P1-322); no band header sits above the backed candidates.
  expect(await named(boxes(page))).toEqual(PAGE_1);
  await expect(table(page).getByRole('rowgroup').nth(1).getByRole('rowheader')).toHaveCount(0);
  // The # column: a shared band reads its first and last positions; one alone in its band reads "Claims only" (AIV-P1-277).
  for (const [name, rank] of [
    ['Hessa Al Mazrouei', '1'],
    ['Maria Santos', '3'],
    ['Kristine Dela Cruz', 'Tied #4–6'],
    ['Noura Al Ketbi', 'Tied #4–6'],
    ['Imran Qureshi', 'Tied #4–6'],
  ] as const)
    await expect(row(page, name).getByRole('cell').nth(1)).toHaveText(rank);
  // Each row keeps its backed score, a claim counts 0 (AGENTS.md 1.6), and its exact "up to" (AIV-P1-488; the band only orders rows).
  await expect(row(page, 'Kristine Dela Cruz')).toContainText('0 of 100up to 45 if claims hold');
  await expect(row(page, 'Kristine Dela Cruz')).not.toContainText(/up to \d+–\d+/);
  // The rest are on page 2, in order.
  await nextPage(page);
  expect(await named(boxes(page))).toEqual(PAGE_2);
  expect(await named(band(page, 'Lukas Schmidt').getByRole('checkbox'))).toEqual(['Lukas Schmidt']);
  await expect(row(page, 'Lukas Schmidt').getByRole('cell').nth(1)).toHaveText('Claims only');
});

// AIV-P1-255: one line of explanation above the table; the detail is behind "How this is ordered".
const SHORT = 'Ranked by the score backed by evidence: only inspected work counts. A claim counts 0.';
const BASIS = 'Scores and needed levels met are counted from inspected work.';
const how = (page: Page) => page.locator('summary').filter({ hasText: 'How this is ordered' });
const stages = (page: Page) => page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('link');

/**
 * Tabs from the last step of the job's step bar to "How this is ordered", as a keyboard user reaches it: past Simple
 * mode's top 3, chart and panel first (AIV-P1-263).
 */
async function tabToHow(page: Page) {
  await stages(page).last().focus();
  for (let i = 0; i < 40 && !(await how(page).evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(how(page)).toBeFocused();
}

test('Scenario: The band width states its basis, behind "How this is ordered"', async ({ page }) => {
  await openRanking(page);
  // SAFETY (AGENTS.md 1.7): with the disclosure closed the line still carries its value-basis marker; the mutation
  // check is recorded in apps/web's Ranking.test.tsx.
  const line = page
    .locator('div')
    .filter({ has: page.locator(':scope > details') })
    .filter({ hasText: SHORT })
    .last();
  await expect(line.getByText(SHORT, { exact: true })).toBeVisible();
  await expect(line.locator(':scope > :not(details)').filter({ hasText: /^Observed$/ })).toBeVisible();
  // Hessa has backed evidence, so there is no "Not verified" banner.
  await expect(page.getByText('Not verified', { exact: true })).toHaveCount(0);
  await expect(page.locator('details').filter({ has: how(page) })).not.toHaveAttribute('open');
  for (const text of [RULE, BASIS]) await expect(page.getByText(text)).toBeHidden();
  // Tab to it and press Enter: the full intro, the band rule with its own marker, and the scores' basis.
  await tabToHow(page);
  await page.keyboard.press('Enter');
  for (const text of [RULE, BASIS]) await expect(page.getByText(text)).toBeVisible();
  await expect(page.locator('p').filter({ hasText: RULE })).toContainText('Observed');
  // The basis sentence is there once: the line under the filters is gone.
  await expect(page.getByText(BASIS)).toHaveCount(1);
  // The disclosure's state is in neither the address nor browser storage.
  expect(new URL(page.url()).search).toBe('');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(
    /ordered|disclosure|details/i,
  );
});

test('Scenario: Nobody is hidden, rejected or advanced by the bands', async ({ page }) => {
  // Signed in first, so the snapshot holds only what opening the ranking could write.
  await signIn(page, { email: creator });
  const before = await writes();
  await openRanking(page, true);
  expect(await named(boxes(page))).toEqual(PAGE_1);
  await nextPage(page);
  expect(await named(boxes(page))).toEqual(PAGE_2);
  expect(await named(band(page, 'Paolo Garcia').getByRole('checkbox'))).toEqual(['Paolo Garcia']);
  await expect(row(page, 'Paolo Garcia').getByRole('cell').nth(1)).toHaveText('Claims only');
  await expect(page.getByText('Showing 7–8 of 8 · 8 assessed')).toBeVisible();
  // The address carries no band, score or name.
  expect(new URL(page.url()).pathname).toBe(`/app/jobs/${jobId}/candidates`);
  expect(new URL(page.url()).search).toBe('');
  expect(await writes()).toEqual(before);
});

test('Scenario: A job-scoped member outside the job sees no band', async ({ page }) => {
  await signIn(page, { email: owner });
  const response = await page.goto(`/app/jobs/${jobId}/candidates`);
  expect(response?.status()).toBe(403);
  await expect(page.getByText('Ask your workspace admin.', { exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('rowheader')).toHaveCount(0);
  // Nor the job's step bar, with its counts (AIV-P1-255).
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).toHaveCount(0);
  // The response carries the copy catalogue (which names Hessa and Maria as samples), so it is checked for the others.
  expect(await response?.text()).not.toMatch(
    /Kristine Dela Cruz|Noura Al Ketbi|Imran Qureshi|Lukas Schmidt|Hala Saleh|Paolo Garcia/,
  );
});

// AIV-P1-256: one status line on the Fit card; AIV-P1-263: on the ranking row, Simple mode's suggestion.
const ON_PAPER = 'On paper only · nothing inspected yet';
const MORE = 'Needs evidence';
const VERDICT = /\b(select|reject|hir|pass|fail|advanc)/i;
async function openKristine(page: Page) {
  await row(page, 'Kristine Dela Cruz').getByRole('link', { name: 'Kristine Dela Cruz' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Kristine Dela Cruz' })).toBeVisible({ timeout: 45_000 });
  return page.locator('section:has(> #fit)');
}

{
  test('Scenarios: The profile and the ranking row say the same, a shared top band names no one strongest, never a verdict, axe', async ({
    page,
  }) => {
    test.slow(); // Opens the ranking and a profile, both slow on a loaded CI runner.
    await signIn(page, { email: creator });
    const before = await writes();
    await openRanking(page, true);
    // The suggestion is one tick away in Columns since the ranking redesign (15 Dec 2026).
    await page.locator('summary', { hasText: 'Columns' }).click();
    await page.getByRole('checkbox', { name: 'Suggestion' }).check();
    await page.keyboard.press('Escape');
    // Kristine, Noura and Imran share the highest claims-only band: each needs more evidence, none is "strongest".
    for (const name of ['Kristine Dela Cruz', 'Noura Al Ketbi', 'Imran Qureshi', 'Hessa Al Mazrouei'])
      await expect(row(page, name).getByText(MORE, { exact: true })).toBeVisible();
    await expect(page.getByText(/Strongest on paper/)).toHaveCount(0);
    // Never a verdict, never colour alone, never the highlighter, and never the error or amber status.
    const statuses = table(page).getByText(/^(Interview|Verify first|Maybe|Needs evidence)$/);
    // All eight assessed are in the table (AIV-P1-322), each with its suggestion: six on page 1, two on page 2.
    for (const count of [6, 2]) {
      await expect(statuses).toHaveCount(count);
      for (const status of await statuses.all()) {
        expect(await status.textContent()).not.toMatch(VERDICT);
        await expect(status.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      }
      // AIV-P1-518: the highlight marks a row's cited words, never a status.
      for (const status of await statuses.all()) await expect(status.locator('mark')).toHaveCount(0);
      if (count === 6) await nextPage(page);
    }
    await expect(row(page, 'Lukas Schmidt').getByText(MORE, { exact: true })).toBeVisible();
    expect(await named(boxes(page))).toEqual(PAGE_2);
    await page.getByRole('button', { name: 'Previous page' }).click();
    // The reason line (AIV-P1-685: at the top of the row's details, opened from its menu) drops its repeated lead,
    // still calls it a claim, and still links to the cited item.
    const kristineRow = row(page, 'Kristine Dela Cruz');
    await expect(async () => {
      await kristineRow.getByRole('button', { name: 'More actions for Kristine Dela Cruz' }).click({ timeout: 1000 });
      await page.getByRole('menuitem', { name: 'Show Kristine Dela Cruz’s competencies' }).click({ timeout: 1000 });
    }).toPass();
    await expect(table(page)).toContainText(
      'Largest claim: Testing competency 1, claimed at Expert (5 of 5). A claim counts 0.',
    );
    await expect(table(page)).not.toContainText('No work inspected yet');
    await expect(table(page).getByRole('link', { name: 'Testing competency 1' })).toHaveAttribute(
      'href',
      /#evidence-[0-9a-f-]{36}$/,
    );
    // Everyone is still listed in the same order, and reading the ranking wrote nothing.
    expect(await named(boxes(page))).toEqual(PAGE_1);
    await expectAccessible(page);
    const status = kristineRow.getByText(MORE, { exact: true });
    await expect(status).toBeVisible();
    const fit = await openKristine(page);
    // The address carries opaque ids only: no status, score or name (AGENTS.md 1.2).
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(`/app/candidates/${kristine}?job=${jobId}`);
    // The first line under the CV's own facts is the status; under it the score is unchanged, with its basis.
    const status2 = fit.getByText(ON_PAPER, { exact: true });
    await expect(status2).toBeVisible();
    await expect(status2.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    const score = fit.getByRole('img', { name: /^0 of 100 backed by evidence · up to 45 if / });
    await expect(score).toBeVisible();
    await expect(fit.getByText('Observed', { exact: true })).toBeVisible();
    await expect(fit.locator('mark')).toHaveCount(0);

    // Widened scope (owner, 4 Dec 2026). 1: the career line, in the CV's own words, marked a CV statement; in the
    // summary above the Fit card since Simple mode's candidate page (AIV-P1-264).
    const glance = page.getByRole('region', { name: 'At a glance' });
    const career = glance.getByText(
      'Current position on the CV: Test Automation Lead, Harbour Retail · Mar 2019 – Present.',
      { exact: true },
    );
    await expect(career).toBeVisible();
    await expect(glance.getByText('Positions listed run from 2015 to the present.', { exact: true })).toBeVisible();
    await expect(glance.getByText(/^From the CV, not verified/)).toBeVisible();
    // 2: the CV statements this job does not score, opened by keyboard; the skills-list entry is not one of them.
    const outside = glance.getByText('3 CV statements are not scored for this job', { exact: true });
    await expect(glance.getByText('Led a team of 12 test engineers across three countries.')).toBeHidden();
    await outside.focus();
    await page.keyboard.press('Enter');
    // Stored lines carry no order within one CV read, so each is looked for by its words.
    const lines = glance.locator('details').getByRole('listitem');
    await expect(lines).toHaveCount(3);
    for (const line of [
      'Test Automation Lead, Harbour Retail · Mar 2019 – Present',
      'QA Engineer, Gulf Logistics · Jun 2015 - Feb 2019',
      'Led a team of 12 test engineers across three countries.',
    ])
      await expect(lines.getByText(line, { exact: true })).toBeVisible();
    await expect(glance.getByText('Playwright', { exact: true })).toHaveCount(0);
    await expect(glance).not.toContainText(/overqualified|years of experience/i);
    // 3: a GitHub profile whose read has not run is listed, as a claim, where an unreadable one is.
    const profile = page.getByRole('article', { name: 'GitHub profile listed, not read yet' });
    await expect(profile.getByText('Claim only', { exact: true })).toBeVisible();
    await expect(profile.getByText('Listed on the CV: github.com/kristine-dela-cruz-credalent-example')).toBeVisible();
    await expect(profile.getByRole('button')).toHaveCount(0);
    await expect(
      profile.getByText(
        'Not read yet: Credalent’s GitHub access is unavailable. This says nothing about the candidate’s work.',
      ),
    ).toBeVisible();
    const repository = page.getByRole('article', { name: 'Repository not read yet' });
    await expect(
      repository.getByText('https://github.com/kristine-dela-cruz-credalent-example/ledger-sync'),
    ).toBeVisible();
    await expect(
      repository.getByText(
        'Not read yet: Credalent’s GitHub access is unavailable. This says nothing about the candidate’s work.',
      ),
    ).toBeVisible();
    // No stage changed, nothing was sent, nothing was audited by reading either page.
    expect(await writes()).toEqual(before);
  });
}

// A hiring owner granted no job gets the 403 page: the job grant is checked before anything of hers is read (the
// refusal itself is mutation-checked in candidate-profile.spec.ts and in the evidence module's tests).
test('Scenario: Readers outside the job see no status line, CV fact or listed profile', async ({ page }) => {
  test.slow(); // Sign-in plus the 403 page's first render exceeded 30 s on a loaded CI runner.
  await signIn(page, { email: owner });
  const response = await page.goto(`/app/candidates/${kristine}?job=${jobId}`);
  await expect(page.getByText('Ask your workspace admin.', { exact: true })).toBeVisible();
  await expect(page.getByText(/nothing inspected yet|Inspected work meets|From the CV, not verified/)).toHaveCount(0);
  // The response carries the copy catalogue, so it is checked for her own data.
  expect(await response?.text()).not.toMatch(
    /Kristine Dela Cruz|Harbour Retail|kristine-dela-cruz-credalent-example|team of 12/,
  );
});

// AIV-P1-257 "The counts and the score do not change": Kristine has CV claims only, on competencies 1 and 3 of 8.
// SAFETY: mutation check: `row.inspected === false` -> `false` in AgainstNeed.tsx -> this test failed (her rows read
// "Claim only" and "Below target")
{
  test('Scenario: A claims-only candidate\'s rows read "Not inspected yet", never "Below target" or "Claim only"', async ({
    page,
  }) => {
    await openRanking(page);
    await row(page, 'Kristine Dela Cruz').getByRole('link', { name: 'Kristine Dela Cruz' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Kristine Dela Cruz' })).toBeVisible({ timeout: 45_000 });
    const needs = page.getByRole('region', { name: 'Against what the job needs' });
    await needs.getByRole('button', { name: 'Show level bars' }).click();
    await expect(
      needs.getByRole('heading', { level: 3, name: 'At the needed level on 0 of 8 competencies' }),
    ).toBeVisible();
    const rows = needs.getByRole('listitem').filter({ hasText: 'job needs Proficient (3 of 5)' });
    await expect(rows).toHaveCount(8);
    await expect(rows.getByText('Not inspected yet · claimed', { exact: true })).toHaveCount(2);
    await expect(rows.getByText('Not inspected yet', { exact: true })).toHaveCount(6);
    await expect(needs.getByText(/Below target|Claim only/)).toHaveCount(0);
    // Status is never colour alone: each chip carries its icon and words.
    await expect(rows.locator('svg[aria-hidden="true"]')).toHaveCount(8);
    // The score is untouched: a claim counts 0 (AGENTS.md 1.6).
    // At a glance and Full detail now both say the exact figure, never the band (AIV-P1-488).
    await expect(page.getByText(/^0 of 100 backed by evidence · up to 45 if /)).toHaveCount(2);
    await expect(page.getByText(/up to \d+–\d+ if/)).toHaveCount(0);
    // Her claimed competencies are collapsed with their state; the six with nothing cited say so.
    const cards = page.getByRole('article');
    await expect(cards.getByRole('button', { name: /^Show the evidence for Testing competency / })).toHaveCount(2);
    await expect(cards.getByText('No evidence is cited for this competency yet.')).toHaveCount(6);
    await expect(page.getByText('built the regression suite for the checkout flow')).toHaveCount(0);
  });
}
