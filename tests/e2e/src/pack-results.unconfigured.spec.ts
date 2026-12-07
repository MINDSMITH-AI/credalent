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
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessible, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-306 Scenario: Email is off in the pilot. The "unconfigured" app has OUTBOUND unset, so off: a decided pack's
// results are previewed and copied, never sent. The send itself is j3-interviews-decisions.spec.ts. A workspace of its
// own, its pack decided through the modules' contracts. Synthetic people only.

test('the results preview offers "Copy report" and no send button, and the copy is audited', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const recruiter = `alex+results-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(recruiter, `Results ${stamp}`);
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
    const path = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for copied results.',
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
      return `/app/jobs/${job.id}/packs/${packId}`;
    });

    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signIn(page, { email: recruiter });
    await page.goto(path);
    await expect(page.getByRole('button', { name: 'Email the results' })).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: 'Preview: copy the results' });
    await expect(async () => {
      await page.getByRole('button', { name: 'Copy the results' }).focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible({ timeout: 500 });
    }).toPass();
    const report = dialog.getByRole('region', { name: 'The report' });
    await expect(report.getByRole('heading', { level: 4 })).toHaveText(['Sara Al Qahtani']);
    await expect(dialog.getByRole('button', { name: 'Send email' })).toHaveCount(0);
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    for (const theme of themes) {
      await page.evaluate((value) => {
        document.documentElement.dataset['theme'] = value;
      }, theme);
      await expectAccessible(page);
    }
    // AIV-P1-308: the outcome is beside the buttons, in view above a report longer than the window.
    await page.addStyleTag({ content: '[role="dialog"] section[aria-label="The report"] { min-height: 2000px }' });
    await dialog.getByRole('button', { name: 'Copy report' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('status')).toHaveText('Report copied.');
    await expect(dialog.getByRole('status')).toBeInViewport({ ratio: 1 });
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^Interview results: Senior AI Engineer\nDecisions recorded by /);
    expect(copied).toMatch(/\nRanking orders attention\. A person made every decision here\.$/);
    expect(copied).not.toMatch(/@|cost evidence/);
    // Every line of the copied text is on the preview, in its order.
    const shown = (await report.textContent()) ?? '';
    let at = 0;
    for (const line of copied.split('\n').map((l) => l.replace(/^(- | {2})/, ''))) {
      const found = shown.indexOf(line, at);
      expect(found, line).toBeGreaterThanOrEqual(0);
      at = found + line.length;
    }
    const [emails, exported] = await withWorkspace(db, workspaceId, async (tx) => [
      [...(await tx.execute(sql`select id from notifications.message`))],
      [
        ...(await tx.execute(
          sql`select actor_id, after->>'format' as format from audit.entry where action = 'pack.exported'`,
        )),
      ],
    ]);
    expect(emails).toEqual([]);
    expect(exported).toEqual([{ actor_id: creatorUserId, format: 'text' }]);
  } finally {
    await db.$client.end();
  }
});
