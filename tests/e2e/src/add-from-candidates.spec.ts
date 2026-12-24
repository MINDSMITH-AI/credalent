import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { databaseUrl, unconfiguredPort } from '../playwright.config.ts';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-153 and AIV-P2-156: from a new job's Ranking to the matches, one added after the preview and ranked; one who
// applied himself is invited by link and accepts. By keyboard, in a workspace of its own. The worker does not run here,
// so the match result is assessed by the test, as the run would store it. The list's states are Matches.test.tsx; who
// may use it, matchRun.test.ts; what adding and inviting write, tests/integration (add-to-job, invitations).

const competency = (name: string, weightPercent: number) => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory' as const,
  origin: 'from_description' as const,
});

test('Scenario: Add one of your candidates to a job, and invite an applicant who accepts by link', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const recruiter = `hana+find-${Date.now()}@example.com`;
  const { workspaceId, creatorUserId: userId } = await approvedWorkspace(recruiter, `Find ${Date.now()}`);
  const db = createDb(databaseUrl, { max: 1 });
  let qa = '';
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const { approvedRubric } = createApprovedRubricReads();
    await workspaces.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const approved = async (title: string) => {
        const job = await jobs.createJob(ctx, {
          title,
          jobType: 'qa_test_automation',
          description: `${title}, synthetic e2e job for Add from your candidates.`,
          synthetic: true,
        });
        const saved = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Ships reliable releases.',
          competencies: [competency('Test automation', 60), competency('Test strategy', 40)],
        });
        const sent = await jobs.submitRubric(ctx, saved.id);
        await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
        return job.id;
      };
      const earlier = await approved('Staff Backend Engineer');
      qa = await approved('QA Automation Engineer');
      const { personId } = await receiveConfirmed(intake, ctx, {
        jobId: earlier,
        person: {
          displayName: 'Noura Al Ketbi',
          identifiers: [{ type: 'email', value: `noura.al.ketbi+${Date.now()}@example.com` }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      const rubric = await approvedRubric(ctx.tx, workspaceId, qa);
      if (!rubric) throw new Error('The rubric was not approved.');
      // Imran applied himself, so he can only be invited (AIV-P2-023).
      const imran = await intake.receiveCareersApplication(ctx, {
        jobId: earlier,
        applyKey: crypto.randomUUID(),
        applicantConsented: true,
        applicant: { displayName: 'Imran Qureshi', email: `imran.qureshi+${Date.now()}@example.com`, synthetic: true },
      });
      await evidence.recordEvidence(ctx, {
        candidateId: imran.personId,
        source: {
          kind: 'document',
          label: 'Release test plan',
          url: null,
          blobFileId: null,
          capturedAt: new Date(),
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: 'Wrote the release test plan the team follows.',
            excerptSpan: null,
            provenance: 'submitted',
            strength: 'medium',
            limit: 'Their own work, with no second source.',
            competencies: rubric.competencies.map((c) => ({ jobId: qa, competencyId: c.id, level: 2 })),
          },
        ],
        synthetic: true,
      });
      await assessment.assessCandidate(ctx, {
        candidateId: imran.personId,
        jobId: qa,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, imran.personId, qa),
      });
      await evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind: 'repository',
          label: 'checkout-suite',
          url: 'https://code.credalent.example/noura/checkout-suite',
          blobFileId: null,
          capturedAt: new Date(),
          checkedAt: new Date(),
          checkMethod: 'Commit history',
        },
        items: [
          {
            excerpt: 'authored 212 of 240 commits',
            excerptSpan: null,
            provenance: 'corroborated',
            strength: 'strong',
            limit: 'Shows the code, not its use.',
            competencies: rubric.competencies.map((c) => ({ jobId: qa, competencyId: c.id, level: 3 })),
          },
        ],
        synthetic: true,
      });
      await assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: qa,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, personId, qa),
      });
    });
  } finally {
    await db.$client.end();
  }

  await signIn(page, { email: recruiter });
  await expect(page).toHaveURL(/\/app$/);
  await page.goto(`/app/jobs/${qa}/candidates`);
  await page.getByRole('link', { name: 'Add from your candidates' }).press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${qa}/add-from-candidates$`), { timeout: 30_000 });
  const table = page.getByRole('table');
  await expect(table.getByRole('link', { name: 'Noura Al Ketbi' })).toBeVisible();
  await expect(table).toContainText('2 of 2 competencies have evidence');
  await expect(table).toContainText('backed by evidence');
  await expect(table.getByRole('link', { name: /checkout-suite/ })).toHaveAttribute(
    'href',
    'https://code.credalent.example/noura/checkout-suite',
  );
  await expectAccessible(page);

  const tick = page.getByRole('checkbox', { name: 'Select Noura Al Ketbi' });
  await expect(async () => {
    await tick.press('Space');
    await expect(tick).toBeChecked({ timeout: 1000 });
  }).toPass();
  await page
    .getByRole('region', { name: 'Selected people' })
    .getByRole('button', { name: 'Add to job' })
    .press('Enter');
  const preview = page.getByRole('dialog', { name: 'Preview: add to job' });
  await expect(preview).toContainText('Add 1 person to QA Automation Engineer.');
  const confirm = preview.getByRole('button', { name: 'Add to job' });
  await expect(confirm).toBeDisabled();
  await preview.getByRole('checkbox').press('Space');
  await confirm.press('Enter');
  await expect(page.getByText('1 person added to the job.')).toBeVisible();

  await page.goto(`/app/jobs/${qa}/candidates`);
  await expect(page.getByRole('table').getByRole('link', { name: 'Noura Al Ketbi' })).toBeVisible();

  // Invite the one who applied himself. On the app with email off (port 3201, the pilot's default), so the link is
  // shown to copy; the session cookie is the same host's.
  const off = `http://localhost:${unconfiguredPort}`;
  await page.goto(`${off}/app/jobs/${qa}/add-from-candidates`);
  const invite = page.getByRole('button', { name: 'Invite to this job: Imran Qureshi' });
  const message = page.getByRole('dialog', { name: 'Preview: invite Imran Qureshi to QA Automation Engineer' });
  await expect(async () => {
    await invite.press('Enter', { timeout: 1000 });
    await expect(message).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(message).toContainText('No link yet');
  await message.getByRole('button', { name: 'Create link' }).press('Enter');
  const copy = page.getByRole('dialog', { name: 'Copy the invitation' });
  const link = await copy.getByRole('textbox', { name: 'Link' }).inputValue();

  await context.clearCookies();
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('QA Automation Engineer');
  const consent = page.getByRole('checkbox');
  await expect(async () => {
    await consent.check({ timeout: 1000 });
    await page.getByRole('button', { name: 'Yes, consider me' }).click({ timeout: 1000 });
    await expect(page.getByText('Thank you. You are now being considered for this job.')).toBeVisible({
      timeout: 5000,
    });
  }).toPass();

  await signIn(page, { email: recruiter });
  await expect(page).toHaveURL(/\/app$/);
  await page.goto(`/app/jobs/${qa}/candidates`);
  await expect(page.getByRole('table').getByRole('link', { name: 'Imran Qureshi' })).toBeVisible();
});
