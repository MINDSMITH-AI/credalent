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
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expand, expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-306: the results of a decided pack are emailed from its preview (this app has OUTBOUND on). Email off is
// pack-results.unconfigured.spec.ts; the preview's content and refusals are EmailResults.test.tsx, results.test.ts and
// tests/integration pack-results.test.ts. A workspace of its own, its pack decided through the modules' contracts.

test('the recruiter previews and emails a decided pack’s results to two people', async ({ page }) => {
  const stamp = Date.now();
  const recruiter = `alex+send-results-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(recruiter, `Send results ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    const pack = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for emailed results.',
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
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.', { revision: saved.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const { personId: candidateId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Sara Al Qahtani',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      await assessment.assessCandidate(ctx, {
        candidateId,
        jobId: job.id,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, candidateId, job.id),
      });
      const { packId } = await decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId: job.id,
        name: 'Round 2 shortlist',
        members: [{ candidateId }],
      });
      await decisions.recordDecisions(ctx, {
        packId,
        decisions: [{ candidateId, decision: 'hold', note: 'Waiting for the cost evidence' }],
      });
      return { packId, path: `/app/jobs/${job.id}/packs/${packId}` };
    });
    const stored = () =>
      withWorkspace(db, workspaceId, async (tx) => {
        const n = async (query: ReturnType<typeof sql>) => Number((await tx.execute<{ n: number }>(query))[0]?.n);
        return {
          emails: await n(sql`select count(*)::int as n from notifications.message where template = 'pack-results'`),
          audited: await n(
            sql`select count(*)::int as n from audit.entry where action = 'pack.results_emailed' and subject_id = ${pack.packId}`,
          ),
        };
      });

    await signIn(page, { email: recruiter });
    await page.goto(pack.path);
    const open = page.getByRole('button', { name: 'Email the results' });
    await hydrated(open);
    await open.click();
    const dialog = page.getByRole('dialog', { name: 'Preview: email the results' });
    await expect(dialog.getByRole('region', { name: 'The email' })).toBeVisible();
    await expectAccessible(page);

    await dialog.getByRole('button', { name: 'Add another person' }).click();
    for (const [i, [name, address]] of [
      ['Hassan Barakat', 'hassan.barakat@example.com'],
      ['Panel lead', 'panel.lead@example.com'],
    ].entries()) {
      const person = dialog.getByRole('group', { name: `Person ${i + 1}` });
      await person.getByRole('textbox', { name: 'Name' }).fill(name ?? '');
      await person.getByRole('textbox', { name: 'Email' }).fill(address ?? '');
    }
    expect(await stored()).toEqual({ emails: 0, audited: 0 });
    await dialog.getByRole('button', { name: 'Send email' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await stored()).toEqual({ emails: 2, audited: 2 });

    // No worker runs here: mark the send log as its send does (proven in pack-results.test.ts).
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`update notifications.message set status = 'sent' where template = 'pack-results'`),
    );
    await page.reload();
    await expand(page, 'Show links and access');
    const sent = page.getByRole('region', { name: 'Results emailed' }).getByRole('listitem');
    await expect(sent).toHaveText([/Sent$/, /Sent$/]);
  } finally {
    await db.$client.end();
  }
});
