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
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-073 Scenario: Email is off in the pilot. The "unconfigured" app has OUTBOUND unset, so off: each person has
// "Copy email" with their own subject and text, there is no "Send", copying queues nothing, is audited as copied and is
// never shown as sent. The send itself is message-candidates.spec.ts. A workspace of its own, its decisions recorded
// through the modules' contracts. Synthetic people only.

test('each person has "Copy email" and there is no "Send"; copying queues nothing and is audited', async ({
  page,
  context,
}) => {
  const stamp = Date.now();
  const recruiter = `ayesha+copy-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(recruiter, `Copy ${stamp}`);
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
    const { path, arjun } = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for copied decision emails.',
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
      const ids: string[] = [];
      for (const [i, name] of ['Sara Al Qahtani', 'Arjun Menon'].entries()) {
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
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        ids.push(personId);
      }
      const { packId } = await decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId: job.id,
        name: 'Round 2 shortlist',
        members: ids.map((candidateId) => ({ candidateId })),
      });
      await decisions.recordDecisions(ctx, {
        packId,
        decisions: ids.map((candidateId) => ({ candidateId, decision: 'advance', note: 'Round 1 reviewed' })),
      });
      return { path: `/app/jobs/${job.id}/message?pack=${packId}`, arjun: ids[1] };
    });

    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signIn(page, { email: recruiter });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: 'Message candidates' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review and send' })).toHaveCount(0);
    await expect(page.getByText(/^Credalent sends no email here\./)).toBeVisible();
    for (const theme of themes) {
      await page.evaluate((value) => {
        document.documentElement.dataset['theme'] = value;
      }, theme);
      await expectAccessible(page);
    }
    const copy = page.getByRole('button', { name: 'Copy email for Arjun Menon' });
    await hydrated(copy);
    await copy.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText(
      'Email copied for Arjun Menon. It was not sent: paste it into your own email.',
    );
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^An update on your application: Senior AI Engineer\n\n/);
    expect(copied).toContain('Dear Arjun,');
    expect(copied).toContain('Ask us to delete your data: ');
    expect(copied).not.toMatch(/Sara|Round 1 reviewed/);
    // Never shown as sent: no row says "Sent", and nothing reached the send log.
    await expect(page.getByText('Sent', { exact: true })).toHaveCount(0);
    const [emails, entries] = await withWorkspace(db, workspaceId, async (tx) => [
      [...(await tx.execute(sql`select id from notifications.message`))],
      [
        ...(await tx.execute(
          sql`select actor_id, subject_id, after->>'template' as template from audit.entry where action = 'candidate.email_copied'`,
        )),
      ],
    ]);
    expect(emails).toEqual([]);
    expect(entries).toEqual([{ actor_id: creatorUserId, subject_id: arjun, template: 'decision-advance' }]);
  } finally {
    await db.$client.end();
  }
});
