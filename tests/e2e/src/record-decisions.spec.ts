import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expand, expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';
import { auditNote } from './demo.ts';
import { nativeOf } from './choose.ts';

// AIV-P2-012, AIV-P1-174 and AIV-P1-217, the J3 step "record decisions": a recruiter saves a note and what she knows
// about one candidate, then records a decision for each of the three people in "Round 2 shortlist: Senior AI Engineer"
// with a reason each. Its own workspace, so nothing another spec reads changes. What each role sees and may do is
// PackClient.test.tsx and DecisionPack.test.tsx; refusals and the worker's stage change are
// tests/integration/src/record-decisions.test.ts.
// Serial: the recording test comes after the one that needs the pack undecided.
test.describe.configure({ mode: 'serial' });

const NAMES = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'];
// AIV-P1-272: each candidate has their own reason; the starting reason fills only the ones still empty.
const WHY = 'Round 1 scorecard and evidence reviewed';
const ARJUN_WHY = 'Retrieval evidence is short of the level the job needs';
const HUDA_WHY = 'Mandatory product judgement evidence requested first';
let recruiter: string;
let zaid: string;
let owner: string;
let workspaceId: string;
let packPath: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `alex+decide-${stamp}@example.com`;
  zaid = `zaid+decide-${stamp}@example.com`;
  owner = `hassan+decide-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Decide ${stamp}`);
  workspaceId = made.workspaceId;
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const zaidId = await syntheticUser(db, zaid);
    const ownerId = await syntheticUser(db, owner);
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    const decisions = createDecisions(workspaces, jobs, assessment, audit);
    const interviews = createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      await ctx.tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values
          (${made.workspaceId}, ${zaidId}, 'recruiter', 'active'),
          (${made.workspaceId}, ${ownerId}, 'hiring_owner', 'active')`,
      );
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for recording decisions.',
        synthetic: true,
        hiringOwnerUserId: ownerId,
      });
      await workspaces.grantJobAccess(ctx, { userId: ownerId, jobId: job.id });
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
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const members: { candidateId: string }[] = [];
      for (const [i, name] of NAMES.entries()) {
        const { personId, applicationId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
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
        members.push({ candidateId: personId });
        // AIV-P1-287: Sara's Round 1 interview is held, so "Advance" names Round 2 and her card shows the scorecard.
        if (i === 0) {
          const competency = rubric.competencies[0];
          if (!competency) throw new Error('The rubric has no competency to interview on.');
          const { interviewId } = await interviews.createInterview(ctx, {
            applicationId,
            round: 1,
            interviewerUserId: made.creatorUserId,
            competencyIds: [competency.id],
          });
          // Set up as held: the scorecard's own submit is submit-scorecard.spec.ts.
          await ctx.tx.execute(sql`update interviews.interview set status = 'completed' where id = ${interviewId}`);
        }
      }
      const { packId } = await decisions.createPack(ctx, {
        reason: 'Shortlist for the hiring decision',
        jobId: job.id,
        name: 'Round 2 shortlist',
        members,
      });
      packPath = `/app/jobs/${job.id}/packs/${packId}`;
    });
  } finally {
    await db.$client.end();
  }
});

/** Each recorded decision's audit note, sorted (AIV-P1-272: each candidate's own reason). */
async function auditedReasons() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) =>
      (
        await tx.execute<{ note: string }>(
          sql`select ${auditNote} from audit.entry where action = 'decision.recorded' order by 1`,
        )
      ).map((row) => row.note),
    );
  } finally {
    await db.$client.end();
  }
}

/** What the decisions wrote, and anything that could reach a candidate, in this spec's workspace. */
async function stored() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => {
      const n = async (query: ReturnType<typeof sql>) => Number((await tx.execute<{ n: number }>(query))[0]?.n);
      return {
        decisions: await n(sql`select count(*)::int as n from decisions.decision`),
        audited: await n(sql`select count(*)::int as n from audit.entry where action = 'decision.recorded'`),
        messages: await n(sql`select count(*)::int as n from notifications.message`),
        emails: await n(sql`select count(*)::int as n from notifications.outbox`),
      };
    });
  } finally {
    await db.$client.end();
  }
}

/** What is stored about Sara in this spec's workspace (AIV-P1-174). */
async function knownAboutSara() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => {
      const [row] = await tx.execute(sql`select f.salary_min_minor, f.salary_max_minor, f.salary_currency, f.location
        from decisions.member_facts f join decisions.pack_member m using (workspace_id, pack_id, candidate_id)
        where m.position = 0`);
      return row;
    });
  } finally {
    await db.$client.end();
  }
}

async function openPack(page: Page, email: string) {
  await signIn(page, { email });
  await page.goto(packPath);
  await expect(page.getByRole('heading', { level: 2, name: 'Round 2 shortlist: Senior AI Engineer' })).toBeVisible();
}
const group = (page: Page, name: string) => page.getByRole('radiogroup', { name: `Your decision for ${name}` });
const record = (page: Page) => page.getByRole('button', { name: 'Record decisions' });

// AIV-P1-174: the recruiter's note for the hiring owner and what she knows about Sara, before anyone decides.
test('Scenarios: The recruiter saves a note and records what she knows about one candidate; reloaded, both stay', async ({
  page,
}) => {
  await openPack(page, recruiter);
  // AIV-P1-551: the note's editor and "what you know" sit behind "Edit note" and "Why".
  await expand(page, 'Edit note');
  await expand(page, 'Show why for Sara Al Qahtani');
  const note = page.getByRole('textbox', { name: 'Note for the hiring owner' });
  // Typed before hydration, the note is reset to empty and "Save note" stores that.
  await hydrated(note);
  await note.fill('Sara and Arjun are both free next week. Huda needs a Sunday slot.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByText('Note saved.')).toBeVisible();

  const dialog = page.getByRole('dialog', { name: 'What you know about Sara Al Qahtani' });
  await page.getByRole('button', { name: 'Add what you know about Sara Al Qahtani' }).click();
  await expect(dialog.getByText('Shown to the hiring owner as not checked by Credalent.')).toBeVisible();
  // Field by field, in the dialog's order: notice, salary, currency (AED), location, languages, availability.
  await dialog.getByRole('textbox', { name: 'Notice period, in days' }).fill('30');
  await page.keyboard.press('Tab');
  await page.keyboard.type('35000');
  await page.keyboard.press('Tab');
  await expect(nativeOf(dialog.getByRole('combobox', { name: 'Currency' }))).toHaveValue('AED');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Dubai');
  await page.keyboard.press('Tab');
  await page.keyboard.type('English, Arabic');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Weekdays after 4 pm');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(await knownAboutSara()).toEqual({
    salary_min_minor: 3_500_000,
    salary_max_minor: 3_500_000,
    salary_currency: 'AED',
    location: 'Dubai',
  });

  await page.reload();
  await expand(page, 'Edit note');
  await expand(page, 'Show why for Sara Al Qahtani');
  await expect(note).toHaveValue('Sara and Arjun are both free next week. Huda needs a Sunday slot.');
  const edit = page.getByRole('button', { name: 'Edit what you know about Sara Al Qahtani' });
  await hydrated(edit); // a click before React has hydrated the button is lost
  await edit.click();
  await expect(dialog.getByRole('textbox', { name: 'Location' })).toHaveValue('Dubai');
  await expect(dialog.getByRole('textbox', { name: 'Languages' })).toHaveValue('English, Arabic');
  // The values stay in the database: none is in the address bar or the browser's storage.
  expect(page.url()).not.toMatch(/Dubai|AED|Weekdays/);
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(storage).not.toMatch(/Dubai|AED|Weekdays|Sunday/);
});

test('Scenarios: Record decisions, each with its own reason; no candidate is contacted', async ({ page }) => {
  const before = await stored();
  expect(before.decisions).toBe(0);
  await openPack(page, zaid);
  // The radios are drawn hidden, so Space chooses the focused one. Hydration clears an earlier choice.
  await hydrated(group(page, 'Sara Al Qahtani').getByRole('radio', { name: 'Advance to Round 2' }));
  for (const name of NAMES) {
    const advance = group(page, name).getByRole('radio', { name: 'Advance to Round 2' });
    await expect(async () => {
      await advance.focus();
      await page.keyboard.press('Space');
      await expect(advance).toBeChecked({ timeout: 250 });
    }).toPass();
  }
  await record(page).click();
  const preview = page.getByRole('region', { name: 'Preview: record 3 decisions' });
  await expect(preview.getByText('Advance to Round 2. The stage becomes Round 2 shortlist.')).toHaveCount(3);
  for (const [name, why] of [
    ['Sara Al Qahtani', WHY],
    ['Arjun Menon', ARJUN_WHY],
    ['Huda Al Mansoori', HUDA_WHY],
  ])
    await preview.getByRole('textbox', { name: `Reason for ${name}` }).fill(why ?? '');
  await expectAccessible(page);
  await preview.getByRole('button', { name: 'Record 3 decisions' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Decisions recorded by you' })).toHaveText(
    /^Decisions recorded by you on \d{1,2} [A-Z][a-z]+ \d{4} and added to the audit trail\. 3 decision emails are ready\. Review and send them Schedule Round 2 interviews$/,
  );
  await expect(page.getByRole('link', { name: 'Schedule Round 2 interviews' })).toBeVisible();
  // AIV-P2-073: the decision emails wait on Message candidates; recording sent none.
  await expect(page.getByRole('link', { name: 'Review and send them' })).toHaveAttribute(
    'href',
    /^\/app\/jobs\/[0-9a-f-]+\/message\?pack=[0-9a-f-]+$/,
  );
  // Three decisions, each audited; no email or message to any candidate.
  expect(await stored()).toEqual({ ...before, decisions: 3, audited: 3 });
  // Scenario: Each decision is audited with its own reason.
  expect(await auditedReasons()).toEqual([WHY, ARJUN_WHY, HUDA_WHY].toSorted());
  // Scenario: Reasons never leave the audit trail: none in the URL, the browser's storage or the page read again.
  expect(page.url()).not.toContain('reason');
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(
    /evidence|reason/i,
  );
  await page.reload();
  for (const why of [WHY, ARJUN_WHY, HUDA_WHY]) await expect(page.getByText(why)).toHaveCount(0);
});
