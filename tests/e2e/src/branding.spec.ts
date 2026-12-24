import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-077, a J1 step: the admin of "Gulf Talent Partners" sets the workspace's accent in Settings > Branding, and it
// is stored, audited and on the decision pack's client view. Its own workspace, so no other spec's pages change. The
// default tile is PackPreview.test.tsx, refused logos branding.test.ts (domain), who may save BrandingSection.test.tsx
// and tests/integration/src/branding.test.ts, which also proves the logo upload.

let admin: string;
let workspaceId: string;
let creatorUserId: string;
let name: string;
let packPath: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  admin = `alex+brand-${stamp}@example.com`;
  name = `Gulf Talent Partners ${stamp}`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(admin, name));
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for workspace branding.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          {
            name: 'Python service engineering',
            evidenceExpected: 'Evidence of python service engineering',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const { personId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Sara Al Qahtani',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      await evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind: 'repository',
          label: 'rag-service',
          url: 'https://code.credalent.example/candidate/rag-service',
          blobFileId: null,
          capturedAt: new Date('2026-11-10T08:00:00.000Z'),
          checkedAt: new Date('2026-11-12T08:00:00.000Z'),
          checkMethod: 'Commit history',
        },
        items: [
          {
            excerpt: 'authored 301 of 340 commits',
            excerptSpan: null,
            provenance: 'corroborated',
            strength: 'strong',
            limit: 'Shows the code, not its use.',
            competencies: [{ jobId: job.id, competencyId: rubric.competencies[0]?.id ?? '', level: 4 }],
          },
        ],
        synthetic: true,
      });
      await assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
      });
      const { packId } = await decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId: job.id,
        name: 'Round 2 shortlist',
        members: [{ candidateId: personId }],
      });
      packPath = `/app/jobs/${job.id}/packs/${packId}`;
    });
  } finally {
    await db.$client.end();
  }
});

/** The branding row and its audit entries, read in this spec's workspace. */
async function stored() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => ({
      branding: [...(await tx.execute<{ accent: string }>(sql`select accent from workspaces.branding`))],
      audited: [
        ...(await tx.execute<{ before: unknown; after: unknown }>(
          sql`select before, after from audit.entry where action = 'workspace.settings_changed'`,
        )),
      ],
    }));
  } finally {
    await db.$client.end();
  }
}

const tile = (page: Page) => page.getByRole('img', { name: `${name} logo` });
const accentGroup = (page: Page) => page.getByRole('radiogroup', { name: 'Accent colour' });

test('Scenario: Set the accent: "Deep teal" saved, audited, and on the decision pack', async ({ page }) => {
  await signIn(page, { email: admin });
  await page.goto('/app/settings/branding');
  const teal = accentGroup(page).getByRole('radio', { name: 'Deep teal' });
  // Retried until React has hydrated: before that the choice reaches no handler.
  await expect(async () => {
    await teal.check({ timeout: 1000, force: true });
    await page.getByRole('button', { name: 'Save branding' }).click();
    await expect(page.getByText('Branding saved.')).toBeVisible({ timeout: 2000 });
  }).toPass();
  await page.reload();
  await expect(teal).toBeChecked();
  const { branding, audited } = await stored();
  expect(branding).toEqual([{ accent: 'teal' }]);
  expect(audited).toEqual([{ before: { accent: 'ink' }, after: { accent: 'teal' } }]);
  await expectAccessible(page);
  // The decision pack's client view carries it.
  await page.goto(`${packPath}/preview`);
  await expect(tile(page)).toHaveClass(/\bbg-accent-teal\b/);
  await expect(page.getByText(/^Powered by Credalent\. People decide/)).toBeVisible();
});
