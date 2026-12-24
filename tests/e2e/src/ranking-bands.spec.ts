import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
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
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-244 (J2 step 3): the ranking read from the database lists backed candidates first, then the claims-only ones
// in tied bands, and reading it hides, moves and writes nothing. Its own workspace: Ayesha Perera (admin) and a QA
// Automation Engineer job. Hessa, Hala and Maria have checked work (35, 25, 15 backed); Kristine (up to 45), Noura (45),
// Imran (49), Lukas (15) and Paolo (0) have CV claims only, and applied in that order after Paolo. Every need is level 3
// and the score is capped at it (AIV-P1-271), so a claim at 3 or above counts its whole weight and one at 2 two thirds.
// No worker runs. Band copy, names and order within a band: Ranking.test.tsx.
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
  'Imran Qureshi',
  'Kristine Dela Cruz',
  'Noura Al Ketbi',
  'Lukas Schmidt',
  'Paolo Garcia',
];
let creator: string;
let workspaceId: string;
let jobId: string;
test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `ayesha+bands-${stamp}@example.com`;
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
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
      }
    });
  } finally {
    await db.$client.end();
  }
});

const table = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });
const boxes = (page: Page) => table(page).getByRole('checkbox', { name: /^Select [A-Z]/ });
/** The candidates a set of row checkboxes names, in the displayed order. */
const named = (checkboxes: Locator) =>
  checkboxes.evaluateAll((els) =>
    els.map((el) => (el as HTMLInputElement).labels?.[0]?.textContent?.replace(/^Select /, '')),
  );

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

test('Scenario: Nobody is hidden, rejected or advanced by the bands', async ({ page }) => {
  // Signed in first, so the snapshot holds only what opening the ranking could write.
  await signIn(page, { email: creator });
  const before = await writes();
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page).toHaveTitle('Ranking · QA Automation Engineer · Credalent', { timeout: 15_000 });
  // AIV-P1-322: every assessed candidate is in the table, all eight.
  await expect(boxes(page)).toHaveCount(8);
  expect(await named(boxes(page))).toEqual(ORDER);
  await expectAccessible(page);
  // The address carries no band, score or name.
  expect(new URL(page.url()).pathname).toBe(`/app/jobs/${jobId}/candidates`);
  expect(new URL(page.url()).search).toBe('');
  expect(await writes()).toEqual(before);
});
