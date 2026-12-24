import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import { applicationRecords, createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-208, J2 step 4: team notes on a candidate's evidence profile. A workspace of its own: Sara Al Qahtani
// (synthetic) applies to Senior AI Engineer, where one note is already left. The empty state, the length limit and who
// sees Delete are NotesPanel.test.tsx; who may read, add and delete is tests/integration/src/candidate-notes.test.ts.
let recruiter: string;
let sara: string;
let saeId: string;
const SEEDED = 'Referee confirmed the dates on the CV.';
const BODY = 'Phone screen: available from January.';

test.beforeAll(async () => {
  const stamp = Date.now();
  recruiter = `ayesha+notes-${stamp}@example.com`;
  const made = await approvedWorkspace(recruiter, `Notes ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const candidates = createCandidates(workspaces, undefined, {
      audit,
      applications: applicationRecords,
      evidence: createEvidenceRecords(),
      candidateJob: createCandidateJobResolver(jobs),
    });
    await workspaces.withWorkspace({ userId: made.creatorUserId }, made.workspaceId, async (ctx) => {
      const job = async (title: string) => {
        const created = await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic e2e job for team notes.`,
          synthetic: true,
        });
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId: created.id,
          person: {
            displayName: 'Sara Al Qahtani',
            identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        sara = personId;
        return created.id;
      };
      saeId = await job('Senior AI Engineer');
      await candidates.addNote(ctx, { candidateId: sara, jobId: saeId, body: SEEDED });
    });
  } finally {
    await db.$client.end();
  }
});

const notes = (page: Page) => page.getByRole('region', { name: 'Notes', exact: true });

test('Scenario: Adding and deleting a note', async ({ page }) => {
  await signIn(page, { email: recruiter, name: 'Ayesha Perera' });
  await page.goto(`/app/candidates/${sara}?job=${saeId}`);
  const panel = notes(page);
  const fit = page.getByRole('heading', { level: 2, name: /Fit for/ }).locator('..');
  const fitBefore = await fit.innerText();

  // Scenario: Adding a note shows it first, with its author and the time in the workspace time zone.
  const field = panel.getByLabel('Add a note for this job');
  await field.fill(BODY);
  await panel.getByRole('button', { name: 'Add note' }).click();
  const first = panel.getByRole('listitem').first();
  await expect(first).toContainText(BODY);
  await expect(first).toContainText(/^Ayesha Perera · \d{1,2} [A-Z][a-z]+ \d{4}, \d{2}:\d{2} \([^)]+\)/);
  // Scenario: A note is not evidence. The fit block reads as it did.
  expect(await fit.innerText()).toBe(fitBefore);
  await expectAccessible(page);

  // Scenario: Only the author deletes a note. Delete, confirm, gone; the seeded note stays.
  await first.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this note?' });
  await dialog.getByRole('button', { name: 'Delete note' }).click();
  await expect(dialog).toBeHidden();
  await expect(panel).not.toContainText(BODY);
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await expect(panel).toContainText(SEEDED);
});
