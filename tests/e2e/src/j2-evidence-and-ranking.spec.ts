import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { portalPath, type RecordEvidenceInput } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { expectAccessibleInBothThemes, t } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP, inDemo, seededScore } from './demo.ts';
import { hydrated, openCard } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-050, journey J2 (docs/01-design/journeys.md) in two parts, each axe clean in light and dark on every screen.
// Part 1 walks the recruiter's pages on AP's workspace "Demo" (seed.ts, where Sara Al Qahtani ranks first at the score
// assess() stored): Inbox, Import, Evidence, the ranking, a bulk evidence request previewed and cancelled (nothing
// sent), Sara's profile, Compare three, and all candidates. Part 2 is the evidence loop in a workspace of its own, so
// Demo's rows stay as the other specs expect them: a bulk request sent after its preview, a candidate's answer on the
// upload page, and the re-assessed profile.
// Where this differs from the ticket's wording: the preview reads "Preview: evidence requests to 2 people"; new
// evidence shows as "Sent by the candidate"; Calibrate is hidden until built (AIV-P1-330, job-header.spec.ts), so it
// is not walked; the e2e harness runs no worker, so the worker's step (evidence from the answer, then the re-assessment) is
// written through the contracts, as evidence-portal.spec.ts and desk.spec.ts do; the emailed request's link cannot be
// read back, so the candidate who answers has her request sent through the module, as portalRequest.ts does.

const stages = (page: Page) => page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('link');
const table = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });
const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
// A click before the page hydrates is lost; check() does nothing once the box is ticked, so it is safe to repeat.
const tick = (page: Page, name: string) =>
  expect(() =>
    table(page)
      .getByRole('checkbox', { name: `Select ${name}` })
      .check({ timeout: 1000 }),
  ).toPass();
/** Opens `preview` from `button`, clicking again only while it is closed: a click before hydration is lost. */
const openPreview = (button: ReturnType<Page['getByRole']>, preview: ReturnType<Page['getByRole']>) =>
  expect(async () => {
    if ((await preview.count()) === 0) await button.click({ timeout: 1000 });
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();

const messages = () =>
  inDemo(
    async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int as n from notifications.message`))[0]?.n,
  );

test('J2 on the harness workspace: Inbox, Import, Evidence, ranking, profile, Compare, all candidates', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, { email: AP });
  await expect(page).toHaveURL(/\/app$/);

  // Inbox: applications merged into one person each, in views; Youssef Aziz arrived and is not assessed.
  await page.goto('/app/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  const views = page.getByRole('radiogroup', { name: 'Views' });
  await expect(views.getByRole('radio', { name: /^Everyone \d+$/ })).toBeChecked();
  await expect(page.getByText('Youssef Aziz', { exact: true }).first()).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // The job's pages, with the six-stage header on each.
  await page.goto('/app/jobs');
  const jobLink = page.getByRole('link', { name: 'Senior AI Engineer', exact: true });
  await expect(jobLink).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await jobLink.click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const jobId = new URL(page.url()).pathname.split('/')[3] ?? '';
  expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(stages(page)).toHaveCount(7);

  await page.goto(`/app/jobs/${jobId}/import`);
  await expect(page).toHaveTitle('Add CVs · Senior AI Engineer · Credalent');
  await expect(stages(page).and(page.locator('[aria-current="page"]'))).toHaveText(/^\d\. Add CVs/);
  await expectAccessibleInBothThemes(page);

  await page.goto(`/app/jobs/${jobId}/evidence`);
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent');
  await expect(stages(page).and(page.locator('[aria-current="page"]'))).toHaveText(/^\d\. Evidence/);
  await expectAccessibleInBothThemes(page);

  // Ranking: Sara first, at her stored backed score and claim range (AIV-P1-073: read, never typed).
  const score = await seededScore('Sara Al Qahtani');
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(table(page).getByRole('checkbox', { name: /^Select / })).toHaveCount(9);
  const first = table(page).getByRole('row').nth(1);
  await expect(first).toContainText('Sara Al Qahtani');
  await expect(first).toContainText(String(score.backed));
  await expect(first).toContainText(`up to ${score.upTo} if claims hold`);
  await expect(stages(page).and(page.locator('[aria-current="page"]'))).toHaveText(/^4\. Ranking/);
  await expectAccessibleInBothThemes(page);

  // A bulk evidence request opens its preview and Cancel sends nothing: no email is queued.
  // Another spec may have sent their requests; a sent one is not drafted again, so those are closed first.
  await inDemo((tx) =>
    tx.execute(sql`update evidence.request r set status = 'closed' from candidates.person p
      where p.id = r.candidate_id and p.display_name in ('Sara Al Qahtani', 'Daniel Novak')
        and r.job_id = ${jobId} and r.status <> 'draft'`),
  );
  const queued = await messages();
  for (const name of ['Sara Al Qahtani', 'Daniel Novak']) await tick(page, name);
  const preview = page.getByRole('region', { name: 'Preview: evidence requests to 2 people' });
  await openPreview(bar(page).getByRole('button', { name: 'Request evidence' }), preview);
  await expect(preview.getByText('Not sent yet')).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toHaveCount(0);
  expect(await messages()).toBe(queued);

  // Sara's profile: why she ranks there.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  const saraLink = table(page).getByRole('link', { name: 'Sara Al Qahtani', exact: true });
  await hydrated(saraLink); // a click before React has hydrated the link is lost
  await saraLink.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  const glance = page.getByRole('region', { name: t('evidenceProfile.simple.summary') });
  await expect(
    glance.getByRole('img', { name: `${score.backed} of 100 backed by evidence · up to ${score.upTo} if claims hold` }),
  ).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // Compare three.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori']) await tick(page, name);
  await bar(page).getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Compare candidates' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Candidates compared competency by competency' })).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // All candidates: Sara once, with the same figures.
  await page.goto('/app/candidates');
  const sara = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Sara Al Qahtani', exact: true }) });
  await expect(sara).toHaveCount(1);
  await expect(sara).toContainText(String(score.backed));
  await expect(sara).toContainText(`up to ${score.upTo} if claims hold`);
  await expectAccessibleInBothThemes(page);
});

// Part 2: a workspace of its own. Priya Nair, Omar Al Suwaidi and Maria Santos each rest on a repository for Python and
// carry a CV claim on Cost and reliability, with an email on record. Priya and Omar have a request in "Draft ready";
// Maria's is sent through the module, so her upload-page link can be opened.
// shortcut: this setup is copied from evidence-page-request.spec.ts; extract a shared fixture when a third spec needs it.
const PEOPLE = ['Priya Nair', 'Omar Al Suwaidi', 'Maria Santos'] as const;
const CLAIM = 'cut inference cost by 40%';

const competency = (name: string, weightPercent: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'from_description',
});

function modulesOf(db: ReturnType<typeof createDb>) {
  const audit = createAudit(db);
  const workspaces = createWorkspaces(db, audit);
  const jobs = createJobs(workspaces, audit);
  const applied = createCandidateJobResolver(jobs);
  return {
    workspaces,
    jobs,
    intake: createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit),
    evidence: createEvidence(workspaces, audit, undefined, applied),
    assessment: createAssessment(workspaces, audit, jobs, undefined, applied),
  };
}

/** Runs `work` as the workspace's creator on a connection of its own. */
async function asCreator<T>(
  creatorUserId: string,
  workspaceId: string,
  work: (m: ReturnType<typeof modulesOf>, ctx: WorkspaceContext) => Promise<T>,
): Promise<T> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const m = modulesOf(db);
    return await m.workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) => work(m, ctx));
  } finally {
    await db.$client.end();
  }
}

type Provenance = 'claim' | 'corroborated' | 'submitted';
const KIND = { claim: 'cv', corroborated: 'repository', submitted: 'portal_submission' } as const;
const STRENGTH = { claim: 'supporting', corroborated: 'strong', submitted: 'medium' } as const;

const recordFor = (
  jobId: string,
  candidateId: string,
  competencyId: string,
  provenance: Provenance,
): RecordEvidenceInput => ({
  candidateId,
  source: {
    kind: KIND[provenance],
    label: provenance === 'submitted' ? 'Sent for the evidence request' : provenance === 'claim' ? 'CV' : 'rag-service',
    url: provenance === 'claim' ? null : 'https://code.credalent.example/candidate/rag-service',
    blobFileId: null,
    capturedAt: new Date('2026-11-10T08:00:00.000Z'),
    checkedAt: provenance === 'claim' ? null : new Date('2026-11-12T08:00:00.000Z'),
    checkMethod: provenance === 'claim' ? null : 'Commit history',
  },
  items: [
    {
      excerpt: provenance === 'corroborated' ? 'authored 301 of 340 commits' : CLAIM,
      excerptSpan: provenance === 'claim' ? 'page 1' : null,
      provenance,
      strength: STRENGTH[provenance],
      limit: 'Synthetic limit statement.',
      competencies: [{ jobId, competencyId, level: 4 }],
    },
  ],
  synthetic: true,
});

test('J2 evidence loop: a bulk request after its preview, the candidate answers, the profile is re-assessed', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const creator = `ap+j2-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `J2 ${stamp}`);
  const { jobId, mariaId, cost, rubricId, competencies } = await asCreator(
    creatorUserId,
    workspaceId,
    async ({ jobs, intake, evidence, assessment }, ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the J2 journey.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Python service engineering', 60), competency('Cost and reliability', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      const python = idOf('Python service engineering');
      const costId = idOf('Cost and reliability');
      let maria = '';
      for (const [i, name] of PEOPLE.entries()) {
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
        await evidence.recordEvidence(ctx, recordFor(job.id, personId, python, 'corroborated'));
        await evidence.recordEvidence(ctx, recordFor(job.id, personId, costId, 'claim'));
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        await ctx.tx.execute(
          sql`update candidates.person set emails = array[${`applicant${i + 1}.${stamp}@example.com`}] where id = ${personId}`,
        );
        if (name === 'Maria Santos') {
          maria = personId;
          continue;
        }
        const draft = await evidence.createDraftRequest(ctx, { candidateId: personId, jobId: job.id });
        await evidence.saveRequestMessage(
          ctx,
          draft.id,
          `Hi ${name.split(' ')[0] ?? ''}, could you share the cost work?`,
        );
      }
      return { jobId: job.id, mariaId: maria, cost: costId, rubricId: rubric.id, competencies: rubric.competencies };
    },
  );
  const queued = async () => {
    const db = createDb(databaseUrl, { max: 1 });
    try {
      return await withWorkspace(
        db,
        workspaceId,
        async (tx) =>
          (await tx.execute<{ n: number }>(sql`select count(*)::int as n from notifications.message`))[0]?.n,
      );
    } finally {
      await db.$client.end();
    }
  };

  // Evidence page: the bulk request previews first; Cancel sends nothing, then "Send 2 requests" sends both.
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/evidence`);
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent', { timeout: 15_000 });
  const preview = page.getByRole('region', { name: 'Preview: evidence requests to 2 people' });
  const open = () => openPreview(page.getByRole('button', { name: 'Request evidence from 2' }), preview);
  await open();
  await expectAccessibleInBothThemes(page);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toHaveCount(0);
  expect(await queued()).toBe(0);
  await open();
  await preview.getByRole('button', { name: 'Send 2 requests' }).click();
  await expect(page.getByText('2 evidence requests sent. My desk will tell you if anyone goes quiet.')).toBeVisible();
  expect(await queued()).toBe(2);
  await expectAccessibleInBothThemes(page);

  // Maria's request is sent through the module; she opens its link and answers with a link to her work.
  const token = await asCreator(creatorUserId, workspaceId, async ({ evidence }, ctx) => {
    const draft = await evidence.createDraftRequest(ctx, { candidateId: mariaId, jobId });
    const sent = await evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi Maria, a link please.', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    );
    return sent.portalToken;
  });
  const ranking = () => page.goto(`/app/jobs/${jobId}/candidates`);
  const maria = () => table(page).getByRole('row').filter({ hasText: 'Maria Santos' });
  await ranking();
  await expect(maria()).toBeVisible();
  // Her cost claim counts zero: 60 backed, up to 100 if it holds, third.
  await expect(maria()).toContainText(/^Select Maria Santos3Maria Santos.*60 of 100up to 100 if claims hold/s);

  const portal = await page.context().newPage();
  await portal.goto(portalPath(token));
  await portal
    .getByRole('textbox', { name: 'Link to the work' })
    .fill('https://work.credalent.example/maria/cost-dashboard');
  await expectAccessibleInBothThemes(portal);
  await portal.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(
    portal.getByText('Thank you, Maria. Your evidence has gone to the hiring team for Senior AI Engineer.'),
  ).toBeVisible();
  await portal.close();
  const [answered] = await asCreator(creatorUserId, workspaceId, (_modules, ctx) =>
    ctx.tx.execute<{ status: string }>(
      sql`select status from evidence.request where candidate_id = ${mariaId} and job_id = ${jobId}`,
    ),
  );
  expect(answered?.status).toBe('answered');

  // shortcut: the worker's step is written here, not produced from her answer, because the harness runs no worker; upgrade when e2e starts one.
  await asCreator(creatorUserId, workspaceId, async ({ evidence, assessment }, ctx) => {
    await evidence.recordEvidence(ctx, recordFor(jobId, mariaId, cost, 'submitted'));
    await assessment.assessCandidate(ctx, {
      candidateId: mariaId,
      jobId,
      rubric: { versionId: rubricId, competencies },
      evidence: await evidence.listEvidenceForCandidate(ctx, mariaId, jobId),
    });
  });

  // The ranking moved, and her profile shows the new evidence as sent by her.
  await ranking();
  // Her link is evidence of medium strength: 100 backed, no claim left, first.
  await expect(maria()).toContainText(/^Select Maria Santos1Maria Santos.*100 of 100/s);
  await expect(maria()).not.toContainText('up to');
  await expectAccessibleInBothThemes(page);
  await maria().getByRole('link', { name: 'Maria Santos', exact: true }).click();
  const card = await openCard(page, 'Cost and reliability');
  await expect(card.getByText('Sent by the candidate').first()).toBeVisible();
  await expectAccessibleInBothThemes(page);
});
