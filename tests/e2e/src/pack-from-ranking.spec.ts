import { createAiClient, fakeProvider, memoryTokenBudget, type AiClient } from '@credalent/ai';
import { createAssessment, readAssessmentAsSystem } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createConsumer, limiter } from '@credalent/db/consumer';
import { createPackSummaryHandlers, PACK_SUMMARY_QUEUE } from '@credalent/decisions/composition';
import { readSubmittedRecommendationsAsSystem } from '@credalent/interviews/composition';
import { createEvidence, readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { Competency } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expand, expectAccessible, expectNextStep, tickBox } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-010, a step of J3: the recruiter builds a decision pack from the ranking, after a preview, and opens it. This
// spec has a workspace of its own, so a pack changes nothing another spec reads: an agency's Senior AI Engineer job for
// its client Falcon Pay with an approved rubric, Sara Al Qahtani, Arjun Menon, Huda Al Mansoori and Daniel Novak
// assessed from real evidence at 55 each, and Maria Santos not yet scored. AIV-P2-011 adds each member's card text,
// written by the worker's summary job, which this spec runs itself (no worker runs here) with the fake model: a cited
// answer for Sara, Huda and Daniel, and for Arjun one citing a source he was never given, so his card is "Summary
// unavailable". AIV-P1-176 adds what the recruiter knows about Sara, seen in the preview. Who is refused, and what the
// preview never shows, are loadPack.test.ts, PackPreview.test.tsx, the job layout's test and
// tests/integration/src/decisions.test.ts; the ranking's selection is Ranking.test.tsx.
// Serial: the later tests open the pack the first one builds.
test.describe.configure({ mode: 'serial' });

let creator: string;
let workspaceId: string;
let packPath: string;
const ASSESSED = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori', 'Daniel Novak'];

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
  creator = `alex+pack-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Pack ${stamp}`);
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
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      await workspaces.setWorkspaceType(ctx, 'agency');
      const client = await workspaces.addClient(ctx, 'Falcon Pay');
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for building a decision pack.',
        clientId: client.id,
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          competency('Python service engineering', 55, 4),
          competency('Retrieval and evaluation', 20, 3),
          competency('Cost and reliability', 25, 3),
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      for (const [i, name] of [...ASSESSED, 'Maria Santos'].entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: job.id,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          // AIV-P1-317: Maria sent no CV file, so her row reads "no CV was added" and not "CV received".
          fileIds: name === 'Maria Santos' ? [] : [crypto.randomUUID()],
        });
        if (!ASSESSED.includes(name)) continue;
        for (const [competencyName, level, kind] of [
          ['Python service engineering', 5, 'repository'],
          ['Retrieval and evaluation', 4, 'cv'],
        ] as const)
          await evidence.recordEvidence(ctx, {
            candidateId: personId,
            source: {
              kind,
              label: kind === 'cv' ? 'CV' : 'rag-service',
              url: kind === 'cv' ? null : 'https://code.credalent.example/candidate/rag-service',
              blobFileId: null,
              capturedAt: new Date('2026-11-10T08:00:00.000Z'),
              checkedAt: kind === 'cv' ? null : new Date('2026-11-12T08:00:00.000Z'),
              checkMethod: kind === 'cv' ? null : 'Commit history',
            },
            items: [
              {
                excerpt: kind === 'cv' ? 'raised answer accuracy from 71% to 88%' : 'authored 301 of 340 commits',
                excerptSpan: null,
                provenance: kind === 'cv' ? 'claim' : 'corroborated',
                strength: kind === 'cv' ? 'supporting' : 'strong',
                limit: kind === 'cv' ? 'A claim until a second source supports it.' : 'Shows the code, not its use.',
                competencies: [{ jobId: job.id, competencyId: idOf(competencyName), level }],
              },
            ],
            synthetic: true,
          });
        const snapshot = await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId: job.id,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, job.id),
        });
        if (snapshot.backedScore !== 55)
          throw new Error(`Expected an evidence score of 55, got ${snapshot.backedScore}.`);
      }
    });
  } finally {
    await db.$client.end();
  }
});

// The answer the fake model gives for each member: every figure quoted, the strength citing the repository (S2), a risk
// for each open gap (the CV claim, S3; Cost and reliability, the facts S1), and the recommendation the facts (S1).
const ANSWER = {
  strengths: [
    {
      text: 'The candidate authored 301 of 340 commits in rag-service.',
      citations: [{ sourceId: 'S2', quote: 'authored 301 of 340 commits' }],
    },
  ],
  risks: [
    {
      text: 'Retrieval and evaluation rests on a claim with nothing to inspect.',
      citations: [{ sourceId: 'S3', quote: 'raised answer accuracy from 71% to 88%' }],
    },
    {
      text: 'Cost and reliability has no evidence yet.',
      citations: [{ sourceId: 'S1', quote: 'Cost and reliability, mandatory, 25% of the weight' }],
    },
  ],
  round1: null,
  // The model says "advance"; the stored action is decided in code (AIV-P1-270): "hold", as Retrieval and evaluation and
  // Cost and reliability are mandatory and short of the need. The focus names one of them, or the answer is refused.
  recommendation: {
    action: 'advance',
    focus: 'Cost and reliability',
    citations: [{ sourceId: 'S1', quote: 'Work meets the need on competencies holding 55% of the weight' }],
  },
};

/** A fake model that gives `answer` to every request. */
const model = (answer: object) =>
  createAiClient({
    provider: fakeProvider({ completion: JSON.stringify(answer) }),
    budget: memoryTokenBudget(),
    sleep: async () => undefined,
  });

/**
 * Runs the worker's summary job (AIV-P2-011) on this workspace's pack events, as apps/backend/worker wires it, with the
 * fake model. The second member asked about (Arjun) gets an answer citing S9, a source he was never given.
 */
async function summarisePacks() {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const valid = model(ANSWER);
    const invalid = model({
      ...ANSWER,
      strengths: [{ ...ANSWER.strengths[0], citations: [{ sourceId: 'S9', quote: 'authored 301 of 340 commits' }] }],
    });
    let asked = 0;
    const ai: Pick<AiClient, 'generateStructured'> = {
      generateStructured: (request) => (asked++ === 1 ? invalid : valid).generateStructured(request),
    };
    const consumer = createConsumer({
      slots: limiter(3),
      db,
      queue: PACK_SUMMARY_QUEUE,
      now: () => new Date(),
      handlers: createPackSummaryHandlers({
        ai,
        ...createApprovedRubricReads(),
        snapshot: readAssessmentAsSystem,
        evidence: readEvidenceForJobAsSystem,
        recommendations: (tx, workspace, candidateId, job) =>
          readSubmittedRecommendationsAsSystem(tx, workspace, candidateId, job, new Date()),
        identifiersOf: async (tx, workspace, candidateId) => {
          const person = await readPersonAsSystem(tx, workspace, candidateId);
          return person && { names: [person.displayName], emails: person.emails, phones: person.phones };
        },
        scheduler: { schedule: async () => '1', cancel: async () => undefined },
      }),
    });
    const events = await withWorkspace(db, workspaceId, (tx) =>
      tx.execute<{ id: string; type: string; payload: unknown; occurred_at: Date }>(
        sql`select id, type, payload, occurred_at from decisions.outbox
          where type in ('PackReady.v1', 'PackMembersAdded.v1') order by occurred_at, id`,
      ),
    );
    for (const e of events) {
      const settled: string[] = [];
      await consumer.handle({
        body: {
          id: e.id,
          type: e.type,
          workspaceId,
          payload: e.payload,
          occurredAt: new Date(e.occurred_at).toISOString(),
          correlationId: null,
        },
        deliveryCount: 1,
        complete: async () => void settled.push('complete'),
        abandon: async () => void settled.push('abandon'),
        deadLetter: async (reason) => void settled.push(reason),
      });
      expect(settled).toEqual(['complete']);
    }
  } finally {
    await db.$client.end();
  }
}

async function openRanking(page: Page) {
  await signIn(page, { email: creator });
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  // The ranking's first server render after sign-in took over 5 s on a CI runner with two workers (run 45877523565,
  // passed on retry); its title comes with that render.
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent', { timeout: 15_000 });
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  // The rows have streamed in, so focus stays where it is put: four assessed rows and Select all.
  await expect(table.getByRole('checkbox', { name: /^Select / })).toHaveCount(5);
  return table;
}
const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
const preview = (page: Page) => page.getByRole('dialog', { name: /^Preview: / });
const row = (page: Page, name: string) =>
  page.getByRole('table', { name: 'Ranked candidates' }).getByRole('row').filter({ hasText: name });
const tick = (page: Page, name: string) =>
  tickBox(page.getByRole('table', { name: 'Ranked candidates' }).getByRole('checkbox', { name: `Select ${name}` }));

// SAFETY: mutation check: dropped clearSelection() from usePackController's onConfirm -> this test failed (3 rows stayed checked)
test('Scenario: Preview, then add; then add to the existing pack', async ({ page }) => {
  const table = await openRanking(page);
  for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori']) await tick(page, name);
  await bar(page).getByRole('button', { name: 'Add to decision pack' }).click();

  await expect(preview(page).getByRole('heading')).toHaveText('Preview: add 3 candidates to a decision pack');
  await expect(
    preview(page).getByRole('img', { name: /^55 of 100 backed by evidence · up to \d+ if claims hold$/ }),
  ).toHaveCount(3);
  // The open dialog hides the page from the accessibility tree: look behind it.
  await expect(
    page
      .getByRole('table', { name: 'Ranked candidates', includeHidden: true })
      .getByRole('row', { includeHidden: true })
      .filter({ hasText: 'Sara Al Qahtani' }),
  ).not.toContainText('Open decision pack');
  // AIV-P1-290: a new pack is named "{job title} decision pack" until edited.
  const packName = preview(page).getByRole('textbox', { name: 'Pack name' });
  await preview(page).getByRole('radio', { name: 'New pack' }).check();
  await expect(packName).toHaveValue('Senior AI Engineer decision pack');
  await packName.fill('Round 2 shortlist');
  // AIV-P1-801: the reason is the person's own, so it starts empty.
  const reason = preview(page).getByRole('textbox', { name: 'Reason, recorded in the audit log' });
  await expect(reason).toHaveValue('');
  await reason.fill('Three for the hiring decision');
  await preview(page).getByRole('button', { name: 'Add 3 to the pack' }).click();

  await expect(page.getByText('3 candidates added to Round 2 shortlist.')).toBeVisible();
  // The rows say so once the server refresh after Confirm has arrived.
  for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'])
    // AIV-P1-332: their next step is the pack, where the decision is recorded.
    await expectNextStep(row(page, name), name, /^Open decision pack/);
  // AIV-P1-149 Scenario: A confirmed bulk action clears the selection for good, the refresh included.
  await expect(table.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => !url.searchParams.has('selected'));
  // Candidates outside the pack stay visible, unchanged: Daniel at 55, Maria not yet scored, named under the table.
  await expectNextStep(row(page, 'Daniel Novak'), 'Daniel Novak', /^Open decision pack/, false);
  await expect(
    row(page, 'Daniel Novak').getByRole('img', { name: /^55 of 100 backed by evidence · up to \d+ if claims hold$/ }),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Not assessed yet' })).toContainText(
    /Maria Santos.*Not started: no CV was added/,
  );

  // Add to an existing pack: Daniel joins the undecided one, offered first. The new bulk action starts from him alone
  // ("Add 1"), never from the three just added (AGENTS.md 1.5).
  await tick(page, 'Daniel Novak');
  await expect(bar(page).getByRole('status')).toHaveText('1 selected');
  await bar(page).getByRole('button', { name: 'Add to decision pack' }).click();
  await expect(preview(page).getByRole('radio', { name: 'Round 2 shortlist (3 candidates)' })).toBeChecked();
  await preview(page).getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('A fourth to compare');
  await preview(page).getByRole('button', { name: 'Add 1 to the pack' }).click();
  await expect(page.getByText('1 candidate added to Round 2 shortlist.')).toBeVisible();
  // AIV-P1-287 "One link to the pack": "Open the pack", to the pack's own page, and no second link.
  await expect(page.getByRole('link', { name: /^Open (the|decision) pack$/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Open the pack' })).toHaveAttribute('href', /\/packs\/[0-9a-f-]+$/);

  await page.getByRole('link', { name: 'Open the pack' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Round 2 shortlist: Senior AI Engineer' })).toBeVisible();
  await expectAccessible(page);
  packPath = new URL(page.url()).pathname;
  await expect(
    page.getByText(/^Decision pack · prepared \d{1,2} [A-Z][a-z]+ \d{4} · scoring guide version 1$/),
  ).toBeVisible();
  // AIV-P1-165: an agency's pack names the job's client.
  await expect(page.getByText('Prepared for Falcon Pay', { exact: true })).toBeVisible();
  for (const name of ASSESSED) await expect(page.getByRole('link', { name })).toHaveCount(1);
  // AIV-P1-139: who added each member and when, the three from the new pack and Daniel alike.
  const addedBy = `Added by ${creator.slice(0, creator.indexOf('@'))} on `;
  await expect(page.getByText(addedBy)).toHaveCount(4);
  await expect(page.getByText(/^Added by .+ on \d{1,2} [A-Z][a-z]+ \d{4}$/)).toHaveCount(4);
  await expect(
    page.getByText('1 other candidate stays in the ranking and can be added to a later pack.'),
  ).toBeVisible();
  // AIV-P2-011 Scenario: Loading: until the worker has written them, each card says so, its score already shown.
  for (const name of ASSESSED) {
    const card = page.getByRole('region', { name });
    await expand(page, `Show why for ${name}`);
    await expect(card.getByRole('status')).toHaveText('Preparing summary');
    await expect(
      card.getByRole('img', { name: /^55 of 100 backed by evidence · up to \d+ if claims hold$/ }),
    ).toBeVisible();
  }
  // The Decision stage is current on the pack's page, and its tab lists the pack. Scoped to the job's stages: the
  // sidebar has a "Decision packs" link too (AIV-P1-188).
  const decision = page
    .getByRole('navigation', { name: 'Stages of this job' })
    .getByRole('link', { name: /^6\. Decision/ });
  await expect(decision).toHaveAttribute('aria-current', 'page');
  // AIV-P1-279: a pack waiting for decisions makes Decision the job's current step (no longer "Done" before any
  // decision is recorded).
  await expect(decision).toHaveAccessibleName('6. Decision Now');
  await decision.click();
  await page.getByRole('link', { name: 'Round 2 shortlist' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Round 2 shortlist: Senior AI Engineer' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to ranking' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
});

// SAFETY: mutation check: DecisionPack passed hrefFor={undefined} -> this test failed (no "Source: rag-service" link)
test('AIV-P2-011 Scenarios: the role and its weights, a card citing its evidence, the recommendation, and a rejected answer not shown', async ({
  page,
}) => {
  await summarisePacks();
  await signIn(page, { email: creator });
  await page.goto(packPath);
  // The role and its weights, from the pack's rubric version, under the collapsed "Scoring guide" (AIV-P1-551).
  await expand(page, 'Show the scoring guide');
  await expect(page.getByRole('heading', { name: 'What the job needs' })).toBeVisible();
  await expect(page.getByText('Ships reliable AI features.')).toBeVisible();
  await expect(
    page.getByText('Python service engineering 55% · Retrieval and evaluation 20% · Cost and reliability 25%'),
  ).toBeVisible();
  const sara = page.getByRole('region', { name: 'Sara Al Qahtani' });
  await expect(
    sara.getByRole('img', { name: /^55 of 100 backed by evidence · up to \d+ if claims hold$/ }),
  ).toBeVisible();
  // AIV-P1-551: "Why" is collapsed at first.
  await expand(page, 'Show why for Sara Al Qahtani');
  await expand(page, 'Show why for Arjun Menon');
  await expect(sara.getByRole('list', { name: 'Strengths shown by evidence' })).toContainText(
    'The candidate authored 301 of 340 commits in rag-service.',
  );
  await expect(sara.getByRole('list', { name: 'Outstanding risks' })).toContainText(
    'Retrieval and evaluation rests on a claim with nothing to inspect.',
  );
  // AIV-P1-165: an empty "Round 1 finding" is left out.
  await expect(sara.getByText('Round 1 finding', { exact: true })).toHaveCount(0);
  // Her CV's words are a claim: labelled so, never highlighted as cited evidence (AGENTS.md 1.6).
  const claim = sara.getByText('raised answer accuracy from 71% to 88%');
  await expect(claim).toBeVisible();
  await expect(sara.locator('mark').filter({ hasText: 'raised answer accuracy' })).toHaveCount(0);
  await expect(claim.locator('xpath=..')).toContainText('Claim, not yet shown in work');
  // AIV-P1-165: each sentence names its source by number, and each section lists its numbered sources.
  await expect(sara.getByRole('list', { name: 'Strengths shown by evidence' })).toContainText('rag-service. [1]');
  await expect(sara.getByRole('list', { name: 'Sources' })).toHaveText([
    '[1]Source: rag-service',
    /^\[1\]Claim, not yet shown in work ?Source: CV\[2\]Source: the assessment$/,
    '[1]Source: the assessment',
  ]);
  // AIV-P1-471: the AI summary is Credalent's suggestion, never "Your recommendation", and a person decides.
  // AIV-P1-270: work meets the need on 55% of the weight, but two mandatory competencies are short of it, so the card
  // recommends holding and names the mandatory evidence to look into: what would lift it, never a rejection.
  await expect(sara.locator('p', { hasText: 'Credalent suggests' })).toHaveText(
    'Credalent suggests hold, and look into Cost and reliability next [1]',
  );
  await expect(sara.getByText('Prepared with Credalent · A person decides.')).toBeVisible();
  await expect(sara).not.toContainText('Your recommendation');
  // AIV-P1-551: the top summary left the recruiter's page (the candidate list says the same); the hiring owner's
  // preview keeps it, checked below.
  // No decision is chosen: the recommendation decides nothing, and the choices are the hiring owner's (AIV-P2-012).
  await expect(page.locator('[aria-pressed="true"], [aria-checked="true"], input:checked')).toHaveCount(0);
  // The answer citing a source outside Arjun's snapshot is not shown: the assessment's own strengths are.
  const arjun = page.getByRole('region', { name: 'Arjun Menon' });
  await expect(arjun.getByText('Summary unavailable')).toBeVisible();
  await expect(arjun.getByRole('list', { name: 'Strengths shown by evidence' }).getByRole('listitem')).toHaveText([
    /^Python service engineering/,
  ]);
  await expect(arjun.locator('p', { hasText: 'Credalent suggests' })).toHaveCount(0);
  // Each sentence links to the evidence item it rests on, on Sara's profile.
  const source = sara.getByRole('link', { name: 'Source: rag-service' });
  await source.click();
  // The profile's first render through a client-side navigation: `next dev` compiled it for over 5 s on a CI runner
  // (runs 45884971232 and 45887025808), and the URL changes only when that render arrives. Its heading comes with it.
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(
    (url) => url.pathname.startsWith('/app/candidates/') && url.hash.startsWith('#evidence-'),
  );
});

// AIV-P1-116: the pack as the hiring owner will see it, in the workspace's branding, inside Credalent only.
const shortlist = (page: Page) => page.getByRole('article', { name: 'Round 2 shortlist: Senior AI Engineer' });

async function openPreview(page: Page) {
  await signIn(page, { email: creator });
  await page.goto(packPath);
  await page.getByRole('link', { name: 'Preview the client view' }).click();
  await expect(shortlist(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`${packPath}/preview`);
}

/** Opens a person's details in the preview: "Review", repeated until the page has hydrated (AIV-P1-551). */
async function review(page: Page, name: string) {
  const details = shortlist(page).getByRole('region', { name });
  await expect(async () => {
    const button = shortlist(page).getByRole('button', { name: `Review ${name}` });
    if (await button.count()) await button.click();
    await expect(details).toBeVisible({ timeout: 250 });
  }).toPass();
  return details;
}

// AIV-P1-176: the candidate cards on this spec's pack: all four at 55, so one leads and the others are level; what the
// recruiter knows about Sara, typed on the pack page; no questions asked for yet.
const SARA_KNOWN = [
  'Notice period 30 days',
  'Salary expectation AED 35,000 a month',
  'Location Dubai',
  'Languages English, Arabic',
  'Free for interview Weekdays after 4 pm',
];
async function knowSara(page: Page) {
  await signIn(page, { email: creator });
  await page.goto(packPath);
  await expand(page, 'Show why for Sara Al Qahtani');
  const dialog = page.getByRole('dialog', { name: 'What you know about Sara Al Qahtani' });
  await expect(async () => {
    await page.getByRole('button', { name: /^(Add|Edit) what you know about Sara Al Qahtani$/ }).click();
    await expect(dialog).toBeVisible({ timeout: 500 });
  }).toPass();
  await dialog.getByRole('textbox', { name: 'Notice period, in days' }).fill('30');
  await dialog.getByRole('textbox', { name: 'Minimum amount' }).fill('35000');
  await dialog.getByRole('textbox', { name: 'Location' }).fill('Dubai');
  await dialog.getByRole('textbox', { name: 'Languages' }).fill('English, Arabic');
  await dialog.getByRole('textbox', { name: 'Free for interview' }).fill('Weekdays after 4 pm');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
test('AIV-P1-176 Scenarios: rows with cited evidence and the recruiter box', async ({ page }) => {
  await knowSara(page);
  await openPreview(page);
  const view = shortlist(page);
  await expect(view.getByRole('button', { name: /^Review / })).toHaveCount(4);
  const sara = await review(page, 'Sara Al Qahtani');
  // Proven: the repository's excerpt highlighted; their word: the CV's quote plain under the Claim tag.
  await expect(sara.getByRole('list', { name: 'Backed by their work' })).toContainText(/\[1\]$/);
  await expect(sara.locator('mark').filter({ hasText: 'authored 301 of 340 commits' })).toBeVisible();
  const word = sara
    .getByRole('list', { name: 'Not shown at the needed level yet: ask in the interview' })
    .locator('..');
  await expect(word.locator('mark')).toHaveCount(0);
  await expect(word.getByText('Claim, not yet shown in work').first()).toBeVisible();
  await expect(sara.getByText('Questions worth asking')).toBeVisible();
  await expect(sara.getByText(/^(No questions suggested yet\.|Nothing here needs testing live\.)$/)).toBeVisible();
  // What the recruiter knows, as typed, and nothing for the others; none of it reaches a row's score.
  const known = sara.getByText('From the recruiter · not checked by Credalent').locator('..');
  await expect(known.locator('dl > div')).toHaveText(SARA_KNOWN);
  await expect(await review(page, 'Arjun Menon')).toContainText('Nothing added by the recruiter yet.');
});
