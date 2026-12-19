import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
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
import { expectAccessible, tickBox } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-165 §9, §10 and §17: the ranking and the comparison as a pilot recruiter reads them, in this spec's own
// workspace, an agency: Ayesha Perera (admin) and a Senior AI Engineer job for its client Falcon Pay, with an approved
// scoring guide, no hiring owner and no decision pack. Seven applicants. Sara Al Qahtani is scored on a checked repository (60), Arjun Menon on a submitted document
// (45: level 3 of the 4 needed), and Maria Santos on one CV line alone, a claim stored Supporting (0, up to 40). Priya Nair and three synthetic
// applicants are not scored yet: their CVs are being read or assessed, so the ranking refreshes itself. The model is
// stubbed at the port: ai-fixtures.json answers the trade-offs prompt for Sara and Maria.
// Serial: the pack the "primary action" test makes exists for the tests after it.
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1280, height: 800 } });

let creator: string;
let jobId: string;
const people: Record<string, string> = {};
const UNSCORED = ['Priya Nair', 'Synthetic applicant 05', 'Synthetic applicant 06', 'Synthetic applicant 07'];
const CV_LINE = 'Designed the evaluation set and its grading rubric for a retrieval assistant.';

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
  creator = `ayesha+trust-${stamp}@example.com`;
  const made = await approvedWorkspace(creator, `Trust ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      // AIV-P1-265: the client Compare's "Send shortlist to Falcon Pay" names.
      await workspaces.setWorkspaceType(ctx, 'agency');
      const falcon = await workspaces.addClient(ctx, 'Falcon Pay');
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        clientId: falcon.id,
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the ranking and the comparison.',
        synthetic: true,
      });
      jobId = job.id;
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [competency('LLM systems in production', 60, 4), competency('Evaluation design', 40, 3)],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, made.workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const idOf = (name: string) => rubric.competencies.find((c) => c.name === name)?.id ?? '';
      const capturedAt = new Date('2026-11-10T08:00:00.000Z');
      const scored = {
        'Sara Al Qahtani': {
          source: {
            kind: 'repository' as const,
            label: 'ranking-service',
            url: 'https://code.credalent.example/candidate/ranking-service',
            checkedAt: new Date('2026-11-12T08:00:00.000Z'),
            checkMethod: 'Commit history',
          },
          item: {
            excerpt: 'authored 512 of 540 commits',
            provenance: 'corroborated' as const,
            strength: 'strong' as const,
          },
          link: { competencyId: idOf('LLM systems in production'), level: 5 },
        },
        'Arjun Menon': {
          source: { kind: 'document' as const, label: 'Design note', url: null, checkedAt: null, checkMethod: null },
          item: {
            excerpt: 'Describes the fallback path of a support assistant.',
            provenance: 'submitted' as const,
            strength: 'medium' as const,
          },
          link: { competencyId: idOf('LLM systems in production'), level: 3 },
        },
        'Maria Santos': {
          source: { kind: 'cv' as const, label: 'CV', url: null, checkedAt: null, checkMethod: null },
          item: { excerpt: CV_LINE, provenance: 'claim' as const, strength: 'supporting' as const },
          link: { competencyId: idOf('Evaluation design'), level: 4 },
        },
      };
      for (const [i, name] of [...Object.keys(scored), ...UNSCORED].entries()) {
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
        people[name] = personId;
        const work = scored[name as keyof typeof scored];
        if (!work) {
          // A CV the worker is still reading (the last one) or has read and is assessing: no worker runs here.
          const fileId = crypto.randomUUID();
          await ctx.tx.execute(sql`insert into files.file (id, workspace_id, purpose, content_type, file_name,
            size_bytes, status, blob_path, uploaded_by, created_at) values (${fileId}, ${made.workspaceId}, 'cv',
            'application/pdf', ${`cv-${i}.pdf`}, 2048, 'clean', ${`cvs/w/${made.workspaceId}/${fileId}`},
            ${ctx.userId}, now())`);
          const { sourceId } = await evidence.requestCvParse(ctx, { candidateId: personId, fileId, synthetic: true });
          await ctx.tx.execute(sql`update evidence.cv_parse set status = ${name.endsWith('07') ? 'pending' : 'parsed'}
            where source_id = ${sourceId}`);
          continue;
        }
        await evidence.recordEvidence(ctx, {
          candidateId: personId,
          source: { ...work.source, blobFileId: null, capturedAt },
          items: [
            {
              ...work.item,
              excerptSpan: work.source.kind === 'cv' ? 'page 1' : null,
              limit: 'Shows the work, not its use.',
              competencies: [{ jobId: job.id, ...work.link }],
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
      }
    });
  } finally {
    await db.$client.end();
  }
});

const table = (page: Page) => page.getByRole('table', { name: 'Ranked candidates' });
const row = (page: Page, name: string) => table(page).getByRole('row').filter({ hasText: name });
const box = (page: Page, name: string) => table(page).getByRole('checkbox', { name: `Select ${name}` });
const bar = (page: Page) => page.getByRole('region', { name: 'Bulk actions' });
const grid = (page: Page) => page.getByRole('table', { name: 'Candidates compared competency by competency' });
const tradeoffs = (page: Page) => page.getByRole('region', { name: 'How they differ' });
const tick = (page: Page, name: string) => tickBox(box(page, name));

async function openRanking(page: Page) {
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent', { timeout: 15_000 });
  // AIV-P1-322: the table holds the three assessed; the four not assessed yet are named under it.
  await expect(table(page).getByRole('checkbox', { name: /^Select / })).toHaveCount(4);
}
/** Opens a row's details from its arrow (AIV-P1-692); a press before the page hydrates is lost. */
async function openDetails(page: Page, name: string) {
  await expect(async () => {
    const arrow = page.getByRole('button', { name: `Details for ${name}` });
    if ((await arrow.getAttribute('aria-expanded')) !== 'true') await arrow.click({ timeout: 1000 });
    await expect(arrow).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass();
}
const waiting = (page: Page) => page.getByRole('list', { name: 'Not assessed yet' });

/** Opens the comparison of the three highest ranked: Sara, Arjun and Maria. */
async function compareTop(page: Page) {
  await openRanking(page);
  await page.getByRole('link', { name: 'Compare top 3' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Compare candidates' })).toBeVisible();
}

test('Scenarios: Each row gives a one-line cited reason; Before scoring, one line, and the default columns', async ({
  page,
}) => {
  await openRanking(page);
  await expectAccessible(page);
  // Everyone stays on the page (AGENTS.md 1.5): the three assessed in the table, Maria's band (20 wide on this
  // 2-competency guide) adding its header row (AIV-P1-244), and the four others under it.
  await expect(table(page).getByRole('row')).toHaveCount(4);
  await expect(waiting(page).getByRole('listitem')).toHaveCount(4);
  await expect(table(page).getByText(/^Claims only/)).toHaveCount(0);
  // Not scored yet: named under the table with where the CV is, and no "Not yet available" pill (AIV-P1-322).
  const item = (name: string) => waiting(page).getByRole('listitem').filter({ hasText: name });
  // Each name follows its avatar's initials (first and last word).
  await expect(item('Priya Nair')).toHaveText('PNPriya NairAssessing the evidence…Run first pass');
  await expect(item('Synthetic applicant 07')).toHaveText('S0Synthetic applicant 07Reading the CV…');
  // AIV-P1-685: the cited reason and words sit at the top of the row's details (one open at a time), not in the row.
  await expect(row(page, 'Sara Al Qahtani')).not.toContainText('Strongest evidence');
  await openDetails(page, 'Sara Al Qahtani');
  // Work behind the rank (AIV-P1-518): the cited words under the highlight, linking to the item on the profile.
  const panel = table(page);
  await expect(panel).toContainText('Strongest evidence');
  await expect(panel.locator('mark')).toHaveCount(1);
  await expect(panel.getByText('Claim, not yet shown in work')).toHaveCount(0);
  await expect(panel.getByRole('link', { name: /cited evidence/ })).toHaveAttribute(
    'href',
    new RegExp(`^/app/candidates/${people['Sara Al Qahtani']}\\?job=${jobId}#evidence-[0-9a-f-]{36}$`),
  );
  // A claim in the line is labelled a claim, and said to count 0 (AGENTS.md 1.6). AIV-P1-256: nothing was inspected
  // (alone in the highest claims-only band), so the line does not repeat it; her next step, first in her row's menu,
  // asks for evidence.
  await openDetails(page, 'Maria Santos');
  await expect(panel.locator('mark')).toHaveCount(0);
  await expect(panel).toContainText(
    'Largest claim: Evaluation design, claimed at Advanced (4 of 5). A claim counts 0.',
  );
  await page.getByRole('button', { name: 'More actions for Maria Santos' }).click();
  await expect(page.getByRole('menuitem').first()).toHaveAccessibleName(/^Request evidence/);
  await page.keyboard.press('Escape');

  // The cited item opens on the profile.
  await panel.getByRole('link', { name: 'Evaluation design' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Maria Santos' })).toBeVisible();
  expect(new URL(page.url()).hash).toMatch(/^#evidence-[0-9a-f-]{36}$/);
  await expect(page.locator(new URL(page.url()).hash)).toContainText(CV_LINE);
});

test('Scenario: The ranking keeps fast ticks', async ({ page }) => {
  await openRanking(page);
  // Hydrated once a tick shows; then start from nothing ticked.
  await tick(page, 'Maria Santos');
  await box(page, 'Maria Santos').uncheck();
  await expect(bar(page)).toHaveCount(0);
  // Two ticks within 300 ms both stay.
  const started = Date.now();
  await box(page, 'Sara Al Qahtani').click();
  await box(page, 'Arjun Menon').click();
  expect(Date.now() - started).toBeLessThan(300);
  await expect(bar(page).getByRole('status')).toHaveText('2 selected');

  // And a tick made while the page is refreshing itself (a CV is being read, so it does every 5 s) stays too: the
  // refresh's answer is held back until the tick is in, then let through.
  const held = Promise.withResolvers<void>();
  const inFlight = Promise.withResolvers<void>();
  await page.route(
    (url) => url.pathname.endsWith('/candidates'),
    async (route) => {
      if (route.request().headers()['rsc'] === undefined) return route.continue();
      inFlight.resolve();
      await held.promise;
      await route.continue();
    },
  );
  await inFlight.promise;
  await box(page, 'Maria Santos').click();
  await expect(bar(page).getByRole('status')).toHaveText('3 selected');
  const answered = page.waitForResponse((response) => response.request().headers()['rsc'] !== undefined);
  held.resolve();
  await answered;
  await page.unrouteAll({ behavior: 'wait' });
  // Still all three once the refresh has landed and the URL has caught up.
  await page.waitForTimeout(1000);
  for (const name of ['Sara Al Qahtani', 'Arjun Menon', 'Maria Santos']) await expect(box(page, name)).toBeChecked();
  await expect(bar(page).getByRole('status')).toHaveText('3 selected');
  expect(new URL(page.url()).searchParams.get('selected')?.split(',')).toHaveLength(3);
});

// AIV-P1-265 "Compare candidates in Simple mode": Maria's Evaluation design rests on one CV line, a claim at level 4 that
// counts 0, while Sara's and Arjun's are 0: nobody holds its ★.
// SAFETY: mutation check: strongestPerSkill (ranking/domain/simple.ts) read `claimed` for `proven` -> this test failed
// (Maria's claim won the ★)
test('Scenario: A claim never wins a ★', async ({ page }) => {
  await compareTop(page);
  await expect(grid(page).getByRole('columnheader')).toHaveText([
    'CompetencyBacked by evidenceRests on a claimUnknown',
    '60backedSara Al QahtaniMeets 1 of 2Maybe',
    '45backedArjun MenonMeets 0 of 2Needs evidence',
    '0backedMaria SantosMeets 0 of 2Needs evidence',
  ]);
  // Maria's score is her backed score, 0, with the claim range in words (AGENTS.md 1.6, AIV-P1-328).
  await expect(
    grid(page).getByRole('img', { name: '0 of 100 backed by evidence · up to 40 if claims hold' }),
  ).toBeVisible();
  const evaluation = grid(page).getByRole('row', { name: /^Evaluation design/ });
  await expect(
    evaluation
      .getByRole('cell')
      .nth(2)
      .getByRole('img', { name: /^Evaluation design: 0 backed, up to 4/ }),
  ).toBeVisible();
  await expect(evaluation.getByRole('img', { name: 'Strongest' })).toHaveCount(0);
  // Sara alone has LLM systems in production proven above Arjun: hers is the only ★.
  await expect(grid(page).getByRole('img', { name: 'Strongest' })).toHaveCount(1);
  // Each candidate's card (AIV-P1-513) counts the competencies they alone lead.
  await expect(page.getByRole('region', { name: 'What the figures say' }).getByRole('article')).toContainText([
    /Strongest on 1 competency/,
    /Strongest on 0 competencies/,
    /Strongest on 0 competencies/,
  ]);
});

test('Scenario: Trade-offs for whoever is scored', async ({ page }) => {
  // Priya is not assessed, so not in the table (AIV-P1-322): the comparison opens on its address, as Compare builds it.
  await signIn(page, { email: creator });
  await page.goto(
    `/app/jobs/${jobId}/compare?ids=${['Sara Al Qahtani', 'Maria Santos', 'Priya Nair'].map((name) => people[name]).join(',')}`,
  );
  await expect(page.getByRole('heading', { level: 2, name: 'Compare candidates' })).toBeVisible();
  await expect(grid(page).getByRole('columnheader').last()).toHaveText('Not yet scoredNot yet availablePriya Nair');
  // 2 of the 3 are scored: the trade-offs are offered for them, and the third is named.
  await expect(tradeoffs(page).getByText('Priya Nair is not scored yet.')).toBeVisible();
  await tradeoffs(page).getByRole('button', { name: 'Show how they differ' }).click();
  const sara = tradeoffs(page).getByRole('list', { name: 'Sara Al Qahtani' }).getByRole('listitem');
  await expect(sara).toHaveText([
    'Sara Al Qahtani is the only one compared with verified work on LLM systems in production. Source: Sara Al Qahtani’s assessment',
    /^Cited evidence for Sara Al Qahtani:.*authored 512 of 540 commitsSource: ranking-service/,
  ]);
  // Each statement cites evidence: the snapshot on the profile, or the cited item there.
  await expect(sara.first().getByRole('link', { name: 'Sara Al Qahtani', exact: true })).toHaveAttribute(
    'href',
    `/app/candidates/${people['Sara Al Qahtani']}?job=${jobId}`,
  );
  await expect(sara.nth(1).getByRole('link')).toHaveAttribute('href', /#evidence-[0-9a-f-]{36}$/);
  await expect(tradeoffs(page).getByRole('list', { name: 'Maria Santos' }).getByRole('listitem')).toHaveText([
    'Maria Santos still rests on claims for Evaluation design. Source: Maria Santos’s assessment',
  ]);
  await expect(tradeoffs(page).getByRole('list', { name: 'Priya Nair' })).toHaveCount(0);
  await expect(tradeoffs(page).getByText('Priya Nair is not scored yet.')).toBeVisible();
  await expect(tradeoffs(page)).toContainText('60 points separate the 2 scored candidates.');
});

// Last: it makes the job's first decision pack.
test('Scenario: Sending opens the shortlist flow and sends nothing until a person confirms, by keyboard', async ({
  page,
}) => {
  await compareTop(page);
  const send = page.getByRole('button', { name: 'Send shortlist to Falcon Pay' });
  // shortcut: until the send-shortlist page lands (AIV-P1-268), "Send shortlist…" opens the add-to-pack preview.
  const preview = page.getByRole('dialog', { name: /^Preview: / });
  await expect(async () => {
    await send.focus();
    await page.keyboard.press('Enter');
    await expect(preview).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(preview.getByRole('heading')).toHaveText('Preview: add 3 candidates to a decision pack');
  await expect(preview.getByRole('listitem')).toHaveCount(3);
  await preview.getByLabel('Pack name').fill('Shortlist');
  await preview.getByRole('button', { name: 'Add 3 to the pack' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('3 candidates added to Shortlist.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the pack' })).toHaveAttribute(
    'href',
    new RegExp(`^/app/jobs/${jobId}/packs/[0-9a-f-]{36}$`),
  );
  await expectAccessible(page);
});
