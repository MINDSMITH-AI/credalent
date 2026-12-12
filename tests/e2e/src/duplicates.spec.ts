import { createAudit } from '@credalent/audit/composition';
import { createCandidates, createContactRecorder, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import type { Source } from '@credalent/intake';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { applicationRecords, createIntake } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import type { Locator } from '@playwright/test';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-018: the duplicate prompt, its merge preview and the undo preview on a job's ranking, by keyboard, in light and
// dark. Its own workspace and job (made through the contracts, as seed.ts does), so no seeded job, count or screenshot
// changes: "Omar Alsuwaidi" is a likely duplicate of "Omar Al Suwaidi" (same name, nothing else shared), and Sneha
// Iyer's second record merged into hers automatically when an arrival carried both records' identifiers.
// Nothing is confirmed here, so both themes see the same rows; confirming is proven in Ranking.test.tsx and against
// PostgreSQL in tests/integration/src/duplicates.test.ts. AIV-P1-474/475: Rana Khoury's CV on "Product Owner, Payments"
// carries the email and phone of her "VP of Product" record (written as the worker's CV parse writes them), so her row
// names that record and why; a second "QA Automation Engineer" job, of the Payments platform team, is told apart on
// All people.

let creator: string;
let jobId: string;
let seniorQaId: string;
let poId: string;

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+duplicates-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(creator, `Duplicates ${stamp}`);
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const candidates = createCandidates(workspaces, undefined, {
      audit,
      applications: applicationRecords,
      evidence: createEvidenceRecords(),
    });
    const intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit);
    const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
      workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, fn);
    const newJob = (title: string, team?: string) =>
      as(
        async (ctx) =>
          (
            await jobs.createJob(ctx, {
              title,
              jobType: 'ai_llm_engineering',
              description: `${title}, synthetic e2e job.`,
              synthetic: true,
              ...(team && { team }),
            })
          ).id,
      );
    const record = createContactRecorder();
    const rana = { emails: ['rana.khoury@example.com'], phones: ['+44 7700 900102'] };
    const ranaOn = async (job: string, n: number) => {
      const { personId } = await as((ctx) =>
        receiveConfirmed(intake, ctx, {
          jobId: job,
          person: { displayName: 'Rana Khoury', identifiers: cv(n), synthetic: true },
          source: 'email',
          fileIds: [crypto.randomUUID()],
        }),
      );
      await withWorkspace(db, workspaceId, (tx) => record(tx, workspaceId, personId, rana));
    };
    await ranaOn(await newJob('VP of Product'), 31);
    poId = await newJob('Product Owner, Payments');
    await ranaOn(poId, 32);
    const qaPayments = await newJob('QA Automation Engineer', 'Payments platform');
    await as((ctx) =>
      receiveConfirmed(intake, ctx, {
        jobId: qaPayments,
        person: { displayName: 'Noura Al Ketbi', identifiers: cv(33), synthetic: true },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      }),
    );
    jobId = await as(
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title: 'Staff Backend Engineer',
            jobType: 'ai_llm_engineering',
            description: 'Staff Backend Engineer, synthetic e2e job.',
            synthetic: true,
          })
        ).id,
    );
    const arrive = (displayName: string, source: Source, identifiers: { email?: string; cv?: number }) =>
      as((ctx) =>
        receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName,
            identifiers: [
              ...(identifiers.email ? [{ type: 'email' as const, value: identifiers.email }] : []),
              ...(identifiers.cv
                ? [{ type: 'cv_hash' as const, value: identifiers.cv.toString(16).padStart(64, '0') }]
                : []),
            ],
            synthetic: true,
          },
          source,
          fileIds: [crypto.randomUUID()],
        }),
      );
    await arrive('Omar Al Suwaidi', 'linkedin', { cv: 1 });
    await arrive('Omar Alsuwaidi', 'email', { cv: 2 });
    await arrive('Sneha Iyer', 'linkedin', { email: 'sneha.iyer@example.com' });
    await arrive('Sneha Iyer', 'email', { cv: 3 });
    await arrive('Sneha Iyer', 'email', { email: 'sneha.iyer@example.com', cv: 3 });
    // AIV-P1-284: Lukas, Hessa and Mark applied to QA Automation Engineer; one save of five CVs for Senior QA
    // Automation Engineer brings the three again (new files, same names) and Priya's CV twice (the same file).
    const qa = await as(
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title: 'QA Automation Engineer',
            jobType: 'ai_llm_engineering',
            description: 'QA Automation Engineer, synthetic e2e job.',
            synthetic: true,
          })
        ).id,
    );
    seniorQaId = await as(
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title: 'Senior QA Automation Engineer',
            jobType: 'ai_llm_engineering',
            description: 'Senior QA Automation Engineer, synthetic e2e job.',
            synthetic: true,
          })
        ).id,
    );
    for (const [name, n] of [
      ['Lukas Schmidt', 11],
      ['Hessa Al Mazrouei', 12],
      ['Mark Reyes', 13],
    ] as const)
      await as((ctx) =>
        receiveConfirmed(intake, ctx, {
          jobId: qa,
          person: { displayName: name, identifiers: cv(n), synthetic: true },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        }),
      );
    await as((ctx) =>
      intake.receiveBatch(ctx, {
        jobId: seniorQaId,
        rightToProcessConfirmed: true,
        wordingKey: 'import.rightToProcess.v1',
        arrivals: [
          ['Lukas Schmidt', 21],
          ['Hessa Al Mazrouei', 22],
          ['Mark Reyes', 23],
          ['Priya Nair', 24],
          ['Priya Nair', 24],
        ].map(([name, n]) => ({
          jobId: seniorQaId,
          person: { displayName: String(name), identifiers: cv(Number(n)), synthetic: true },
          source: 'email' as const,
          fileIds: [crypto.randomUUID()],
        })),
      }),
    );
  } finally {
    await db.$client.end();
  }
});

const cv = (n: number) => [{ type: 'cv_hash' as const, value: n.toString(16).padStart(64, '0') }];
// A table row, or, while not assessed, its line under the table (AIV-P1-322): the duplicate notes are on both.
const row = (table: Locator, text: string) => table.page().locator('tbody tr, li').filter({ hasText: text });

for (const theme of themes) {
  test(`Scenario: A likely duplicate needs a person: "Merge?" previews by keyboard, nothing merges (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto(`/app/jobs/${jobId}/candidates`);
    await expect(page).toHaveTitle('Ranking · Staff Backend Engineer · Credalent');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const table = page.getByRole('table', { name: 'Ranked candidates' });
    const omar = row(table, 'Omar Alsuwaidi');
    await expect(omar).toContainText('Possible duplicate of Omar Al Suwaidi: same name.');
    // The earlier record would stay, so only the newer one asks.
    await expect(page.getByText(/^Possible duplicate of/)).toHaveCount(1);

    const merge = omar.getByRole('button', { name: 'Merge?' });
    await merge.focus();
    await page.keyboard.press('Enter');
    const card = page.getByRole('dialog', { name: 'Preview: merge Omar Alsuwaidi into Omar Al Suwaidi' });
    await expect(card).toContainText('Same name');
    await expect(card).toContainText('Omar Al Suwaidi (stays)NameOmar Al SuwaidiEmailNone on filePhoneNone on file');
    await expect(card).toContainText('Staff Backend EngineerStage: NewLinkedIn');
    // Both applied to this job: one application remains, at the survivor's stage.
    await expect(card).toContainText(
      'Staff Backend EngineerStage: New. Both applied to this job: the applications combine ' +
        'at the stage of the one that stays, New.Email',
    );
    await expect(card).toContainText('Nothing is deleted.');
    await expect(card.getByRole('button', { name: 'Merge', exact: true })).toBeDisabled();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(merge).toBeFocused();
    await expect(omar).toContainText('Possible duplicate of Omar Al Suwaidi: same name.');
  });

  test(`Scenario: Undo a merge: an admin previews "Undo merge" by keyboard, nothing changes (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto(`/app/jobs/${jobId}/candidates`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const sneha = row(page.getByRole('table', { name: 'Ranked candidates' }), 'Sneha Iyer');
    await expect(sneha).toHaveCount(1);
    await expect(sneha).toContainText('1 duplicate merged');

    const undo = sneha.getByRole('button', { name: 'Undo merge' });
    await undo.focus();
    await page.keyboard.press('Enter');
    const card = page.getByRole('dialog', { name: 'Preview: undo the merge of Sneha Iyer' });
    await expect(card).toContainText('Sneha Iyer becomes a separate candidate again');
    await expect(card.getByRole('button', { name: 'Undo merge' })).toBeDisabled();
    // The reason is the next stop after the card's text; typing one enables the undo.
    await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).focus();
    await page.keyboard.type('Two different people');
    await expect(card.getByRole('button', { name: 'Undo merge' })).toBeEnabled();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(undo).toBeFocused();
    await expect(sneha).toContainText('1 duplicate merged');
  });

  test(`Scenario: The summary names possible matches in the workspace; the results page says where each is from (AIV-P1-284, ${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto(`/app/jobs/${seniorQaId}/import`);
    await expect(page).toHaveTitle('Add CVs · Senior QA Automation Engineer · Credalent');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByText('4 people · 1 merged in this batch · 3 possible duplicates to check')).toBeVisible();
    await expectAccessible(page);
    // By keyboard: the link is a real link to the job's results.
    await page.getByRole('link', { name: '3 possible duplicates to check' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveTitle('Ranking · Senior QA Automation Engineer · Credalent');
    const table = page.getByRole('table', { name: 'Ranked candidates' });
    const lukas = row(table, 'Lukas Schmidt');
    await expect(lukas).toContainText('Possible duplicate of Lukas Schmidt from “QA Automation Engineer”: same name.');
    await expect(page.getByText(/^Possible duplicate of/)).toHaveCount(3);
    // Scenario: Nothing merges without a person.
    await lukas.getByRole('button', { name: 'Merge?' }).click();
    const card = page.getByRole('dialog', { name: 'Preview: merge Lukas Schmidt into Lukas Schmidt' });
    await expect(card.getByRole('button', { name: 'Merge', exact: true })).toBeDisabled();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(page.getByText(/^Possible duplicate of/)).toHaveCount(3);
  });

  test(`Scenario: Same email and phone on another job: the flag says why, the preview shows both records, Cancel merges nothing (AIV-P1-474, AIV-P1-475, ${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    // Her CV was added to this job alone: the Add CVs summary counts her once, to check.
    await page.goto(`/app/jobs/${poId}/import`);
    await expect(page.getByText('1 person · 1 possible duplicate to check')).toBeVisible();
    await page.goto(`/app/jobs/${poId}/candidates`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const rana = row(page.getByRole('table', { name: 'Ranked candidates' }), 'Rana Khoury');
    await expect(rana).toContainText('Possible duplicate of Rana Khoury from “VP of Product”: same email and phone.');
    const merge = rana.getByRole('button', { name: 'Merge?' });
    const card = page.getByRole('dialog', { name: 'Preview: merge Rana Khoury into Rana Khoury' });
    // An Enter before the page hydrates does nothing: press again until the preview opens.
    await expect(async () => {
      await merge.focus();
      await page.keyboard.press('Enter');
      await expect(card).toBeVisible({ timeout: 1500 });
    }).toPass();
    await expect(card).toContainText('Same email, same phone, same name');
    await expect(card).toContainText(
      'Rana Khoury (stays)NameRana KhouryEmailrana.khoury@example.comPhone+447700900102',
    );
    await expect(card).toContainText(
      'Rana Khoury (merged in)NameRana KhouryEmailrana.khoury@example.comPhone+447700900102',
    );
    await expect(card).toContainText('VP of Product');
    await expect(card).toContainText('Product Owner, Payments');
    await expect(card.getByText('Different')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Merge', exact: true })).toBeDisabled();
    await expectAccessible(page);
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toBeHidden();
    await expect(rana).toContainText('Possible duplicate of Rana Khoury from “VP of Product”');
    // Nothing in the address bar names her.
    expect(page.url()).not.toMatch(/rana|7700/i);
  });

  test(`Scenario: Search All people; same-titled jobs are told apart (AIV-P1-475, ${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    await page.goto('/app/candidates?view=all');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const search = page.getByLabel('Search by name or email');
    await hydrated(search);
    await search.focus();
    await page.keyboard.type('Rana');
    const people = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Rana Khoury', exact: true }) });
    await expect(people).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Lukas Schmidt', exact: true })).toHaveCount(0);
    expect(page.url()).not.toContain('Rana');
    await search.fill('Noura');
    await expect(page.getByRole('row').filter({ hasText: 'Noura Al Ketbi' })).toContainText(
      'QA Automation Engineer · Payments platform',
    );
    await search.fill('Hessa');
    // The other "QA Automation Engineer" has no team, so its creation date tells it apart.
    await expect(page.getByRole('row').filter({ hasText: 'Hessa Al Mazrouei' })).toHaveCount(2);
    await expect(page.getByText(/^QA Automation Engineer · created \d{1,2} \w+ \d{4}/)).toBeVisible();
    expect(page.url()).not.toContain('Hessa');
    await expectAccessible(page);
  });
}
