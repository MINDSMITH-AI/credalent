import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl, unconfiguredPort } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { AP, inDemo } from './demo.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P2-033, journey J4 (desk and insight), in a workspace of its own so the desk's cards are the ones set up here and
// no other spec's rows move; the assistant's ranking question runs read-only on the harness "Demo" workspace, where the
// recorded fixtures (ai-fixtures.json, "Sara is C1") match. Sara Al Qahtani is assessed at 55 with a held Round 1;
// Hala Saleh has a Round 1 with no time yet and an evidence request unanswered for 2 days.
//
// Where the app differs from the ticket's illustrative Gherkin:
//  - My desk reads "N things need you today" (Simple mode, AIV-P1-266), not "4 things waiting on you"; "queues and pace"
//    are now the "What needs you today" cards, and "step in on a quiet request" is the "waiting on evidence" card.
//  - "Find candidates for a job" (AIV-P2-153) is its own scenario below: the worker does not run here, so the match
//    result is assessed by the test, as the run would store it.
// Serial: the assistant's move changes Sara's interviews after the desk and invitation steps have read them.
test.describe.configure({ mode: 'serial' });

let recruiter: string;
let workspaceId: string;
let jobId: string;
let sara: string;

const competency = (name: string, weightPercent: number, levelNeeded: number): Competency => ({
  name,
  evidenceExpected: `Evidence of ${name.toLowerCase()}`,
  weightPercent,
  levelNeeded,
  type: 'mandatory',
  origin: 'from_description',
});

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `alex+j4-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `J4 ${stamp}`);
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
    const { approvedRubric } = createApprovedRubricReads();
    const interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the J4 journey.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('Retrieval and evaluation', 60, 3), competency('Cost and reliability', 40, 3)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      for (const [i, displayName] of ['Sara Al Qahtani', 'Hala Saleh'].entries()) {
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName,
            identifiers: [
              { type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}+${stamp}@example.com` },
              { type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') },
            ],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        const { interviewId } = await interviews.createInterview(ctx, {
          applicationId,
          round: 1,
          interviewerUserId: made.creatorUserId,
          competencyIds: rubric.competencies.map((c) => c.id),
        });
        if (displayName === 'Sara Al Qahtani') {
          sara = personId;
          await evidence.recordEvidence(ctx, {
            candidateId: personId,
            source: {
              kind: 'repository',
              label: 'rag-service',
              url: 'https://code.credalent.example/sara/rag-service',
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
                competencies: rubric.competencies.map((c) => ({ jobId: job.id, competencyId: c.id, level: 4 })),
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
          // Held, as record-decisions.spec.ts sets it up: the scorecard's own submit is not this journey's.
          await ctx.tx.execute(sql`update interviews.interview set status = 'completed' where id = ${interviewId}`);
        } else {
          // shortcut: raw SQL in a test, as desk.spec.ts does; replace when a contract records a sent request without the worker.
          // Her request went out 2 days ago, unanswered: hand-written, as desk.spec.ts writes its own (no contract
          // records a sent request without the email worker).
          await ctx.tx.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by,
              message, status, sent_at, created_at)
            values (${crypto.randomUUID()}, ${workspaceId}, ${personId}, ${job.id}, ${made.creatorUserId},
              'Synthetic evidence request.', 'sent', now() - interval '2 days', now() - interval '2 days')`);
        }
      }
    });
  } finally {
    await db.$client.end();
  }
});

/** Emails queued in this spec's workspace, by template: nothing is sent before a send action is confirmed. */
async function queued(template: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [row] = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from notifications.message where template = ${template}`),
    );
    return row?.n ?? 0;
  } finally {
    await db.$client.end();
  }
}

async function interviewRounds(candidateId: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return (
      await withWorkspace(db, workspaceId, (tx) =>
        tx.execute<{ round: number }>(
          sql`select round from interviews.interview where candidate_id = ${candidateId} order by round`,
        ),
      )
    ).map((r) => r.round);
  } finally {
    await db.$client.end();
  }
}

/** Opens the drawer from the top bar, once the page has hydrated (a click before that is lost). */
async function openDrawer(page: Page) {
  const drawer = page.getByRole('dialog', { name: 'Credalent assistant' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Ask Credalent' }).click();
    await expect(drawer).toBeVisible({ timeout: 1000 });
  }).toPass();
  return drawer;
}

test('Scenario: J4 desk and insight', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, { email: recruiter });
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible({
    timeout: 15_000,
  });

  // My desk: the lead counts the cards under "What needs you today", one for each thing waiting.
  const cards = page.getByRole('region', { name: 'What needs you today' }).getByRole('listitem');
  const lead = page.getByText(/^\w+day \d{1,2} \w+\. \d+ things? need(s)? you today\./);
  await expect(lead).toBeVisible();
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  await expect(lead).toContainText(`${count} thing${count === 1 ? ' needs' : 's need'} you today`);
  // The quiet request: Hala's, asked 2 days ago.
  const quiet = cards.filter({ hasText: 'Waiting on evidence' });
  await expect(quiet).toContainText('Requested 2 days ago');
  await expectAccessible(page);

  // Step in on it: "Review N evidence requests" opens the job's Evidence page, where the request is followed up.
  // Nothing is sent.
  await quiet.getByRole('link', { name: /^Review \d+ evidence requests?: Senior AI Engineer$/ }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${jobId}/evidence$`));
  await expect(page).toHaveTitle('Evidence · Senior AI Engineer · Credalent', { timeout: 15_000 });
  expect(await queued('evidence-request')).toBe(0);

  // Invite Hala Saleh: scheduling her Round 1 drafts the invitation as a preview, "Not sent yet", before anything is queued.
  await page.goto('/app/interviews?show=list');
  const schedule = page.getByRole('button', { name: 'Schedule Hala Saleh' });
  await expect(() => schedule.click({ timeout: 1000 })).toPass();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
  await dialog.getByLabel('Time (Gulf time)').fill('11:00');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  const invitation = dialog.getByRole('region', { name: 'Preview: invitation to Hala Saleh' });
  await expect(invitation).toContainText('Not sent yet');
  // SAFETY: mutation check: clicked "Send invitation" before this count -> the "queued is 0" check failed (1)
  expect(await queued('interview-invitation')).toBe(0);
  await invitation.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText('Sent.', { exact: true })).toBeVisible();
  expect(await queued('interview-invitation')).toBe(1);

  // The value dashboard: no hire has completed, so interviews per completed hire is not yet available.
  await page.goto('/app/value');
  await expect(page.getByRole('heading', { level: 1, name: 'Value dashboard' })).toBeVisible();
  const northStar = page.getByRole('region', { name: /Interviews per hire/ });
  await expect(northStar.getByText('Not yet available').first()).toBeVisible();

  // Ask the assistant for a move: a preview first, then the round is planned and nobody is contacted.
  expect(await interviewRounds(sara)).toEqual([1]);
  await page.goto(`/app/candidates/${sara}?job=${jobId}`);
  await openDrawer(page);
  const drawer = page.getByRole('dialog', { name: 'Credalent assistant' });
  await drawer.getByLabel('Ask about what is on this page').fill('Move Sara to Round 2');
  await drawer.getByRole('button', { name: 'Ask', exact: true }).click();
  const move = drawer.getByRole('region', { name: 'Preview: move Sara Al Qahtani to Round 2' });
  await expect(move.getByText('Round 1 complete')).toBeVisible();
  expect(await interviewRounds(sara)).toEqual([1]);
  const before = await queued('interview-invitation');
  await move.getByRole('button', { name: 'Confirm move' }).click();
  await expect(drawer.getByText('Sara Al Qahtani is planned for Round 2. Nobody was contacted.')).toBeVisible();
  expect(await interviewRounds(sara)).toEqual([1, 2]);
  expect(await queued('interview-invitation')).toBe(before);
});

test('Scenario: Ask the assistant on the ranking, answered from the recorded fixtures, each citation a link', async ({
  page,
}) => {
  const { job, sara: demoSara } = await inDemo(async (tx) => {
    const [row] = await tx.execute<{ job: string; sara: string }>(sql`select i.job_id as job, p.id as sara
      from interviews.interview i join candidates.person p on p.id = i.candidate_id
      where p.display_name = 'Sara Al Qahtani' and i.round = 1 limit 1`);
    if (!row) throw new Error('seed.ts has no Senior AI Engineer Round 1 for Sara Al Qahtani');
    return row;
  });
  await signIn(page, { email: AP });
  await page.goto(`/app/jobs/${job}/candidates`);
  const drawer = await openDrawer(page);
  await drawer.getByRole('button', { name: 'Why is the first candidate ranked above the second?' }).click();
  await expect(drawer.getByText('Sara Al Qahtani authored 412 of 460 commits in an eval harness.')).toBeVisible();
  await expect(drawer.getByRole('link', { name: /^Sara Al Qahtani · / })).toHaveAttribute(
    'href',
    new RegExp(`^/app/candidates/${demoSara}\\?job=${job}#evidence-[0-9a-f-]{36}$`),
  );
});

// AIV-P2-153 and AIV-P2-156: from a new job's Ranking to the matches, one added after the preview, then ranked. By
// keyboard. Its two jobs are its own, so nothing the other scenarios read moves.
test('Scenario: J4 find candidates for a job', async ({ page, context }) => {
  test.setTimeout(180_000);
  const owner = `hana+find-${Date.now()}@example.com`;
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
    const userId = await syntheticUser(db, recruiter);
    // Before the transaction: the pool holds one connection.
    const hiringOwner = await syntheticUser(db, owner);
    await workspaces.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const approved = async (title: string) => {
        const job = await jobs.createJob(ctx, {
          title,
          jobType: 'qa_test_automation',
          description: `${title}, synthetic e2e job for the J4 journey.`,
          synthetic: true,
        });
        const saved = await jobs.saveRubric(ctx, job.id, {
          successStatement: 'Ships reliable releases.',
          competencies: [competency('Test automation', 60, 3), competency('Test strategy', 40, 3)],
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
      await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${hiringOwner}, 'hiring_owner', 'active')`);
      await workspaces.grantJobAccess(ctx, { userId: hiringOwner, jobId: qa });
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
  await expectAccessible(page);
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
  await expectAccessible(page);
  await message.getByRole('button', { name: 'Create link' }).press('Enter');
  const copy = page.getByRole('dialog', { name: 'Copy the invitation' });
  const link = await copy.getByRole('textbox', { name: 'Link' }).inputValue();

  await context.clearCookies();
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('QA Automation Engineer');
  await expectAccessible(page);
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

  // A hiring owner of the job: no way in, and the address is refused.
  await context.clearCookies();
  await signIn(page, { email: owner });
  await expect(page).toHaveURL(/\/app(\/|$)/);
  await page.goto(`/app/jobs/${qa}/candidates`);
  await expect(page.getByRole('link', { name: 'Add from your candidates' })).toHaveCount(0);
  // The page streams under its loading state, so the refusal is what it says, not the status.
  // SAFETY: mutation check: removed the authorize call in assessment's matchRun.ts -> matchRun.test.ts "refuses before
  // reading anything" failed; this page reads nothing but through it.
  await page.goto(`/app/jobs/${qa}/add-from-candidates`);
  await expect(page.getByText('Ask your workspace admin.', { exact: true })).toBeVisible();
  await expect(page.getByText('Noura Al Ketbi')).toHaveCount(0);
});

// AIV-P2-133, the pilot gate's evidence (#148): last, so the pack and its decision change nothing the journey reads.
// Deviation from the ticket: the job header has no actions menu, so the export is a button beside "Close job".
test("Scenario: Export the job's audit trail as CSV; everyone else is refused and nothing is audited", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const tag = recruiter.slice(recruiter.indexOf('+') + 1);
  const zaid = `zaid+${tag}`;
  const hassan = `hassan+${tag}`;
  const rami = `rami+${tag}`;
  const outsider = `outsider+${tag}`;
  await approvedWorkspace(outsider, `J4 other ${Date.now()}`);
  const reason = 'Strongest evidence on evaluation, "shown" in Round 1';
  const db = createDb(databaseUrl, { max: 1 });
  const exported = async () => [
    ...(await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`select actor_id, subject_id, after from audit.entry where action = 'audit_trail.exported'`),
    )),
  ];
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, createCandidateJobResolver(jobs));
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    const adminId = await syntheticUser(db, recruiter);
    const zaidId = await syntheticUser(db, zaid);
    const hassanId = await syntheticUser(db, hassan);
    const ramiId = await syntheticUser(db, rami);
    await workspaces.withWorkspace({ userId: adminId }, workspaceId, async (ctx) => {
      await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
        (${workspaceId}, ${zaidId}, 'recruiter', 'active'),
        (${workspaceId}, ${hassanId}, 'hiring_owner', 'active'),
        (${workspaceId}, ${ramiId}, 'interviewer', 'active')`);
      for (const userId of [hassanId, ramiId]) await workspaces.grantJobAccess(ctx, { userId, jobId });
    });
    await workspaces.withWorkspace({ userId: zaidId }, workspaceId, async (ctx) => {
      const { packId } = await decisions.createPack(ctx, {
        reason: 'Synthetic shortlist',
        jobId,
        name: 'Round 2 shortlist',
        members: [{ candidateId: sara }],
      });
      // AIV-P1-476: the share is in the job's trail too.
      await decisions.sharePack(ctx, {
        reason: 'Client review',
        packId,
        recipients: [
          {
            name: 'Gulf Retail Group (synthetic)',
            email: 'cpo@example.com',
            view: { members: [{ candidateId: sara }] },
          },
        ],
      });
      await decisions.recordDecisions(ctx, {
        packId,
        decisions: [{ candidateId: sara, decision: 'advance', note: reason }],
      });
    });

    await signIn(page, { email: zaid });
    await expect(page).toHaveURL(/\/app$/);
    await page.goto(`/app/jobs/${jobId}/candidates`);
    // AIV-P2-133: the job header has no export button (owner, 18 Dec 2026, AIV-P1-670); the pilot gate's evidence is
    // fetched by the export's address, which the audit log records as before.
    await expect(page.getByRole('link', { name: 'Export audit trail (CSV)' })).toHaveCount(0);
    const path = `/app/jobs/${jobId}/audit/export`;
    const download = await page.request.get(path);
    expect(download.status()).toBe(200);
    expect(download.headers()['content-disposition']).toMatch(
      new RegExp(`filename="?audit-${jobId}-\\d{4}-\\d{2}-\\d{2}\\.csv"?`),
    );
    const file = await download.text();
    const [header, intro, ...rows] = file.trimEnd().split('\r\n');
    expect(header).toBe(
      '﻿"Time (UTC)","Time (Gulf time)","Action","Made by","Actor type","Kind","About","Reason","Change","Entry id"',
    );
    const zaidName = zaid.slice(0, zaid.indexOf('@'));
    expect(intro).toContain(`Audit trail for job ${jobId}, exported `);
    expect(intro).toContain(` (Gulf time) by ${zaidName}.`);
    expect(rows.filter((r) => r.includes('"Decision recorded"'))).toEqual([
      expect.stringContaining(
        `,"Decision recorded","${zaidName}","user","","Sara Al Qahtani","${reason.replaceAll('"', '""')}","Advance",`,
      ),
    ]);
    for (const action of [
      'Scoring guide approved',
      'Score changed',
      'Added to decision pack',
      'Shortlist shared with client',
    ])
      expect(rows.filter((r) => r.includes(`"${action}"`))).toHaveLength(1);
    // AIV-P1-517: the share's row carries the person's reason, not "No reason recorded".
    expect(rows.find((r) => r.includes('"Shortlist shared with client"'))).toContain('"Client review"');
    expect(file).not.toContain('@');
    const audited = [{ actor_id: zaidId, subject_id: jobId, after: { rows: rows.length } }];
    expect(await exported()).toEqual(audited);

    const signOut = () => context.clearCookies({ name: '__Host-credalent-session' });
    for (const email of [hassan, rami]) {
      await signOut();
      await signIn(page, { email });
      await expect(page).toHaveURL(/\/app(\/|$)/);
      await page.goto(`/app/jobs/${jobId}/candidates`);
      await expect(page.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeVisible();
      // SAFETY: mutation check: removed the authorize call from exportAuditTrail -> this check failed (the file downloaded)
      expect((await page.goto(path))?.status()).toBe(403);
      await expect(page.getByText('Ask your workspace admin.', { exact: true })).toBeVisible();
    }
    await signOut();
    await signIn(page, { email: outsider });
    await expect(page).toHaveURL(/\/app$/);
    expect((await page.request.get(path)).status()).toBe(404);
    await signOut();
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in\?/);
    expect(await exported()).toEqual(audited);
  } finally {
    await db.$client.end();
  }
});
