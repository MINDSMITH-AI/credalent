import { handleIn } from '@credalent/db/consumer';
import { readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import { createAssessment, createAssessmentHandlers } from '@credalent/assessment/composition';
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
import { t } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { AP, inDemo, seededScore } from './demo.ts';
import { expectAccessible, hydrated, openCard, tickBox } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-050, journey J2 (docs/01-design/journeys.md) in two parts.
// Part 1 walks the recruiter's pages on AP's workspace "Demo" (seed.ts, where Sara Al Qahtani ranks first at the score
// assess() stored): Inbox, the ranking, a bulk evidence request previewed and cancelled (nothing
// sent), Sara's profile, Compare three, and all candidates. Part 2 is the evidence loop in a workspace of its own, so
// Demo's rows stay as the other specs expect them: a bulk request sent after its preview, a candidate's answer on the
// upload page, and the re-assessed profile.
// Where this differs from the ticket's wording: the preview reads "Preview: evidence requests to 2 people"; new
// evidence shows as "Sent by the candidate"; Calibrate is hidden until built (AIV-P1-330, job-header.spec.ts), so it
// is not walked; the e2e harness runs no worker, so the worker's step (evidence from the answer, then the re-assessment) is
// written through the contracts, as evidence-portal.spec.ts and desk.spec.ts do; the emailed request's link cannot be
// read back, so the candidate who answers has her request sent through the module, as portalRequest.ts does.

const table = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });
const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
const tick = (page: Page, name: string) => tickBox(table(page).getByRole('checkbox', { name: `Select ${name}` }));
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

test('J2 on the harness workspace: Inbox, ranking, profile, Compare, all candidates', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, { email: AP });
  await expect(page).toHaveURL(/\/app$/);

  // Inbox: applications merged into one person each, in views; Youssef Aziz arrived and is not assessed.
  await page.goto('/app/inbox');
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
  const views = page.getByRole('radiogroup', { name: 'Views' });
  await expect(views.getByRole('radio', { name: /^Everyone \d+$/ })).toBeChecked();
  await expect(page.getByText('Youssef Aziz', { exact: true }).first()).toBeVisible();

  // The job's ranking.
  await page.goto('/app/jobs');
  const jobLink = page.getByRole('link', { name: 'Senior AI Engineer', exact: true });
  await expect(jobLink).toBeVisible();
  await jobLink.click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const jobId = new URL(page.url()).pathname.split('/')[3] ?? '';
  expect(jobId).toMatch(/^[0-9a-f-]{36}$/);

  // Ranking: Sara first, at her stored backed score and claim range (AIV-P1-073: read, never typed).
  const score = await seededScore('Sara Al Qahtani');
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(table(page).getByRole('checkbox', { name: /^Select / })).toHaveCount(9); // eight rows and Select all
  const first = table(page).getByRole('row').nth(1);
  await expect(first).toContainText('Sara Al Qahtani');
  await expect(first).toContainText(String(score.backed));
  await expect(first).toContainText(`up to ${score.upTo} if claims hold`);
  await expectAccessible(page);

  // A bulk evidence request opens its preview and Cancel sends nothing: no email is queued.
  // Another spec may have sent their requests; a sent one is not drafted again, so those are closed first.
  await inDemo((tx) =>
    tx.execute(sql`update evidence.request r set status = 'closed' from candidates.person p
      where p.id = r.candidate_id and p.display_name in ('Sara Al Qahtani', 'Daniel Novak')
        and r.job_id = ${jobId} and r.status <> 'draft'`),
  );
  const queued = await messages();
  for (const name of ['Sara Al Qahtani', 'Daniel Novak']) await tick(page, name);
  const preview = page.getByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
  await openPreview(bar(page).getByRole('button', { name: 'Request evidence' }), preview);
  await expect(preview.getByText('Not sent yet')).toBeVisible();
  await expectAccessible(page);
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

  // Compare three.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori']) await tick(page, name);
  await bar(page).getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Compare candidates' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Candidates compared competency by competency' })).toBeVisible();

  // All candidates: Sara once, with the same figures.
  await page.goto('/app/candidates');
  const sara = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Sara Al Qahtani', exact: true }) });
  await expect(sara).toHaveCount(1);
  await expect(sara).toContainText(String(score.backed));
  await expect(sara).toContainText(`up to ${score.upTo} if claims hold`);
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
    audit,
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
  const { jobId, mariaId, cost, rubricId } = await asCreator(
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
        skills: [
          {
            source: 'platform',
            skillKey: 'azure_openai',
            levelNeeded: 4,
            weightPercent: 100,
            type: 'mandatory',
            competencies: ['Python service engineering'],
          },
        ],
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
  const preview = page.getByRole('dialog', { name: 'Preview: evidence requests to 2 people' });
  // AIV-P1-553: the two drafted candidates are ticked in the list; nothing is asked until the preview is confirmed.
  const list = page.getByRole('list', { name: 'Evidence by candidate, biggest gap first' });
  // A click before the page hydrates is lost: tick until the bulk button shows the two.
  await expect(async () => {
    await list.getByRole('checkbox', { name: 'Select Priya Nair' }).check({ timeout: 1000 });
    await list.getByRole('checkbox', { name: 'Select Omar Al Suwaidi' }).check({ timeout: 1000 });
    await expect(page.getByRole('button', { name: 'Request evidence (2)' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  const open = () => openPreview(page.getByRole('button', { name: 'Request evidence (2)' }), preview);
  await open();
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Cancel' }).click();
  await expect(preview).toHaveCount(0);
  expect(await queued()).toBe(0);
  await open();
  await preview.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
  await preview.getByRole('button', { name: 'Send 2 requests' }).click();
  await expect(page.getByText('2 evidence requests sent. My desk will tell you if anyone goes quiet.')).toBeVisible();
  expect(await queued()).toBe(2);
  // The refresh after the send re-streams the page's metadata; axe needs the title back (every page has one, WCAG 2.4.2).
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent');

  // Maria's request is sent through the module; she opens its link and answers with a link to her work.
  const token = await asCreator(creatorUserId, workspaceId, async ({ evidence }, ctx) => {
    const draft = await evidence.createDraftRequest(ctx, { candidateId: mariaId, jobId });
    const sent = await evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi Maria, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    );
    return sent.portalToken;
  });
  const ranking = () => page.goto(`/app/jobs/${jobId}/candidates`);
  const maria = () => table(page).getByRole('row').filter({ hasText: 'Maria Santos' });
  await ranking();
  await expect(maria()).toBeVisible();
  // Her cost claim counts zero: 60 backed, up to 100 if it holds, third.
  await expect(maria()).toContainText(/^Select Maria Santos3MSMaria Santos.*60 of 100up to 100 if claims hold/s);

  const portal = await page.context().newPage();
  await portal.goto(portalPath(token));
  await portal
    .getByRole('textbox', { name: 'Link to the work' })
    .fill('https://work.credalent.example/maria/cost-dashboard');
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
  await asCreator(creatorUserId, workspaceId, async ({ evidence, audit }, ctx) => {
    await evidence.recordEvidence(ctx, recordFor(jobId, mariaId, cost, 'submitted'));
    const alias = recordFor(jobId, mariaId, cost, 'claim');
    await evidence.recordEvidence(ctx, {
      ...alias,
      items: alias.items.map((i) => ({ ...i, excerpt: 'AOAI', competencies: [] })),
    });
    const handler = createAssessmentHandlers({
      audit,
      ...createApprovedRubricReads(),
      evidenceForJob: readEvidenceForJobAsSystem,
      applications: {
        jobsForCandidate: async () => [jobId],
        candidatesForJob: async () => [mariaId],
        submittedToClient: async () => false,
      },
      identifiersOf: async () => null,
    }).find((h) => h.event.type === 'EvidenceMapped.v1');
    if (!handler) throw new Error('Missing assessment handler');
    const payload = { candidateId: mariaId, jobId, rubricVersionId: rubricId, mappingId: crypto.randomUUID() };
    await handleIn(handler, ctx.tx, payload, {
      id: crypto.randomUUID(),
      workspaceId,
      occurredAt: new Date().toISOString(),
      type: handler.event.type,
      payload,
      correlationId: null,
    });
  });

  // The ranking moved, and her profile shows the new evidence as sent by her.
  await ranking();
  // Her link is evidence of medium strength: 100 backed, no claim left, first.
  await expect(maria()).toContainText(/^Select Maria Santos1MSMaria Santos.*100 of 100/s);
  await expect(maria()).not.toContainText('up to');
  await maria().getByRole('link', { name: 'Maria Santos', exact: true }).click();
  const card = await openCard(page, 'Cost and reliability');
  await expect(card.getByText('Sent by the candidate').first()).toBeVisible();
  const skill = page.getByRole('region', { name: 'Skill score' });
  await expect(skill.getByRole('heading', { name: 'Azure OpenAI' })).toBeVisible();
  await expect(skill.getByRole('img')).toHaveAccessibleName('0 of 100 backed by evidence · up to 25 if claims hold');
  await expect(skill.getByText(/Claimed only.*Unverified/)).toBeVisible();
  await expectAccessible(page);
});

// AIV-P1-466 and AIV-P1-468, in a workspace of their own. Anjali Iyer's CV was read and its mapping linked nothing;
// Hala Saleh's CV could not be read; Omar Al Suwaidi has nothing on file. The harness runs no worker, so the CV states
// are the rows the parse and the mapping would store.
// shortcut: the CV states are written as rows, not produced by a parse; upgrade when e2e starts a worker.
test('J2 nothing on file: an unread CV says so, and a candidate with nothing on file is asked per competency', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const creator = `ap+j2-nothing-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `J2 nothing ${stamp}`);
  const { jobId, people } = await asCreator(
    creatorUserId,
    workspaceId,
    async ({ jobs, intake, evidence, assessment }, ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'VP of Product',
        jobType: 'ai_llm_engineering',
        description: 'VP of Product, synthetic e2e job for the nothing-on-file journey.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Grows a product organisation that ships.',
        competencies: [competency('Lead and grow product organization', 60), competency('Own product outcomes', 40)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const ids: Record<string, string> = {};
      for (const [i, name] of ['Anjali Iyer', 'Hala Saleh', 'Omar Al Suwaidi'].entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}9${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        ids[name] = personId;
        await ctx.tx.execute(
          sql`update candidates.person set emails = array[${`nothing${i + 1}.${stamp}@example.com`}] where id = ${personId}`,
        );
        // The CV source and its parse: Hala's gave no text; the others' were read.
        const [cv] = await ctx.tx.execute<{
          id: string;
        }>(sql`insert into evidence.source (id, workspace_id, candidate_id,
        kind, label, captured_at, synthetic, created_at) values (gen_random_uuid(), ${workspaceId}, ${personId}, 'cv',
        'CV', now(), true, now()) returning id`);
        await ctx.tx.execute(sql`insert into evidence.cv_parse (workspace_id, source_id, candidate_id, status)
        values (${workspaceId}, ${cv?.id}, ${personId}, ${name === 'Hala Saleh' ? 'unreadable' : 'parsed'})`);
        if (name === 'Hala Saleh') continue;
        // A mapping run that linked nothing, and the result it leads to: assessed, nothing cited.
        await ctx.tx
          .execute(sql`insert into evidence.mapping (id, workspace_id, candidate_id, job_id, rubric_version_id,
        prompt_version, model, changes, created_at) values (gen_random_uuid(), ${workspaceId}, ${personId}, ${job.id},
        ${rubric.id}, 'evidence.mapToCompetency@7', 'gpt-4.1-mini', '[]'::jsonb, now())`);
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
      }
      return { jobId: job.id, people: ids };
    },
  );
  await signIn(page, { email: creator });

  // AIV-P1-468: the ranking row says the CV was read and gave nothing, with Re-assess and Request evidence.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  const anjaliRow = table(page).getByRole('row').filter({ hasText: 'Anjali Iyer' });
  await expect(anjaliRow).toContainText('We read this CV but found nothing that speaks to this job’s competencies.');
  await expect(anjaliRow.getByRole('button', { name: 'Re-assess Anjali Iyer' })).toBeVisible();
  // AIV-P1-685: the next step is in the row's "More actions" menu.
  await anjaliRow.getByRole('button', { name: 'More actions for Anjali Iyer' }).click();
  await expect(page.getByRole('menuitem', { name: /^Request evidence/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // The job does not claim every CV was read.
  await page.goto(`/app/jobs/${jobId}/evidence`);
  await expect(page.getByText('2 of 3 CVs assessed')).toBeVisible();
  await expect(page.getByRole('button', { name: /^1 unreadable CV/ })).toBeVisible();
  // AIV-P1-466: every candidate with nothing on file offers "Request evidence" in the panel once chosen.
  const candidates = page.getByRole('list', { name: 'Evidence by candidate, biggest gap first' });
  for (const name of ['Anjali Iyer', 'Omar Al Suwaidi']) {
    await candidates.getByRole('button', { name: new RegExp(name) }).click();
    await expect(page.getByRole('button', { name: `Request evidence from ${name}` })).toBeVisible();
  }

  // Hala's profile: the CV could not be read, with Re-assess and Ask for another CV.
  await page.goto(`/app/candidates/${people['Hala Saleh']}?job=${jobId}`);
  await expect(page.getByText('This CV could not be read.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Re-assess Hala Saleh' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ask for another CV from Hala Saleh' })).toHaveAttribute(
    'href',
    new RegExp(`^/app/jobs/${jobId}/message\\?selected=`),
  );

  // AIV-P1-455: one competency's request, from its row on Omar's profile; Cancel sends nothing.
  await page.goto(`/app/candidates/${people['Omar Al Suwaidi']}?job=${jobId}`);
  const omarPreview = page.getByRole('dialog', { name: 'Preview: evidence request to Omar Al Suwaidi' });
  await openPreview(page.getByRole('button', { name: 'Request evidence for Own product outcomes' }), omarPreview);
  await expect(omarPreview.getByRole('region', { name: 'What it asks for' }).getByRole('listitem')).toHaveText([
    'Nothing is on file for Own product outcomes yet: Evidence of own product outcomes',
  ]);
  await omarPreview.getByRole('button', { name: 'Cancel' }).click();
  await expect(omarPreview).toHaveCount(0);

  // Anjali's profile: Request evidence drafts one ask per competency, by keyboard; nothing is sent until Send.
  await page.goto(`/app/candidates/${people['Anjali Iyer']}?job=${jobId}`);
  const preview = page.getByRole('dialog', { name: 'Preview: evidence request to Anjali Iyer' });
  const request = page.getByRole('button', { name: 'Request evidence', exact: true });
  await expect(async () => {
    if ((await preview.count()) === 0) {
      await request.focus({ timeout: 1000 });
      await page.keyboard.press('Enter');
    }
    await expect(preview).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(preview).toContainText('Not sent yet');
  await expect(preview.getByRole('region', { name: 'What it asks for' }).getByRole('listitem')).toHaveText([
    'Nothing is on file for Lead and grow product organization yet: Evidence of lead and grow product organization',
    'Nothing is on file for Own product outcomes yet: Evidence of own product outcomes',
  ]);
  await expect(preview).not.toContainText('Nothing rests on a claim');
  await expectAccessible(page);
  await preview.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Missing backlog evidence');
  await preview.getByRole('button', { name: 'Send request' }).click();
  await expect(
    page.getByText(
      'Evidence request sent to Anjali Iyer. Their assessment updates when they reply. Nothing else changed.',
    ),
  ).toBeVisible();
  const [audited] = await asCreator(creatorUserId, workspaceId, (_m, ctx) =>
    ctx.tx.execute<{ action: string; actor_id: string; job: string }>(sql`select e.action, e.actor_id, r.job_id as job
      from audit.entry e join evidence.request r on r.id = e.subject_id where r.candidate_id = ${people['Anjali Iyer']}
      order by e.occurred_at desc, e.seq desc limit 1`),
  );
  expect(audited).toEqual({ action: 'evidence_request.sent', actor_id: creatorUserId, job: jobId });

  // The profile shows the request is waiting.
  await page.reload();
  const today = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(
    new Date(),
  );
  await expect(page.getByText(`Evidence requested ${today}. Waiting for Anjali.`)).toBeVisible();
});
