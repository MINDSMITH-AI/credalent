import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, type Db } from '@credalent/db/client';
import { createConsumer, type Delivery, limiter } from '@credalent/db/consumer';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { IntakeContract } from '@credalent/intake';
import { createIntake, createSheetImportHandler } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import type { Page } from '@playwright/test';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P1-103, J2: import candidates from a synthetic CSV and confirm. This harness runs
// no worker, so the spec starts each import as the page's action would once the upload is clean, and plays the worker through its own consumer and handler with the file read and the
// CV fetch stubbed. The upload, the scan, the real CV fetch and its SSRF guard are proven against PostgreSQL, Azurite
// and msw in tests/integration/src/sheet-import.test.ts and cv-link-fetch.test.ts. Its own workspace and jobs, so no
// seeded job or count changes. People already on the job, unusable rows and the file limits are
// integration and component tests (sheet-import.test.ts, SheetImport.test.tsx). Synthetic cast (docs/00-product/personas.md) and @example.com only.

const NAMES = [
  'Sara Al Qahtani',
  'Arjun Menon',
  'Huda Al Mansoori',
  'Daniel Novak',
  'Priya Nair',
  'Omar Al Suwaidi',
  'Maria Santos',
  'Hessa Al Mazrouei',
  'Karim Nasser',
  'Rana Khoury',
  'Anjali Iyer',
  'Tarek Mansour',
];
const emailOf = (name: string) => `${name.toLowerCase().replaceAll(' ', '.')}@example.com`;
const linkOf = (name: string) => `https://${name.split(' ')[0]?.toLowerCase()}.credalent.example/cv.pdf`;
const csvOf = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(',')).join('\r\n'));
const HEADER = ['Full name', 'E-mail', 'Resume URL'];
const TWELVE = csvOf([HEADER, ...NAMES.map((n) => [n, emailOf(n), linkOf(n)])]);

let creator: string;
let creatorUserId: string;
let workspaceId: string;
let db: Db;
let workspaces: WorkspacesContract;
let jobs: ReturnType<typeof createJobs>;
let intake: IntakeContract;
/** The uploaded sheets by file id: the stand-in for the clean blob the worker reads. */
const sheets = new Map<string, Buffer>();

const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, fn);

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+sheet-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Sheet import ${stamp}`));
  db = createDb(databaseUrl, { max: 2 });
  const audit = createAudit(db);
  workspaces = createWorkspaces(db, audit);
  jobs = createJobs(workspaces, audit);
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
});
test.afterAll(async () => {
  await db?.$client.end();
});

const newJob = (title: string) =>
  as(
    async (ctx) =>
      (
        await jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic e2e job.`,
          synthetic: true,
        })
      ).id,
  );

/** What the page's action does once the upload is clean: the import starts, and the worker reads it next. */
const startImport = (jobId: string, sheet: Buffer) => {
  const fileId = crypto.randomUUID();
  sheets.set(fileId, sheet);
  return as(async (ctx) => (await intake.startSheetImport(ctx, { jobId, fileId })).sheetImportId);
};

/** The worker: every SheetImportRequested.v1 of this workspace through the consumer; one already handled is skipped. */
async function runWorker() {
  const handler = createSheetImportHandler({
    readCleanFile: async (_tx, _workspaceId, fileId) => {
      const data = sheets.get(fileId);
      return data ? { purpose: 'candidate_sheet', contentType: 'text/csv', data } : 'rejected';
    },
    // Every link is fetched and stored as a CV (its file id).
    fetchCv: async () => crypto.randomUUID(),
  });
  const consumer = createConsumer({
    slots: limiter(3),
    db,
    queue: 'pack-summary',
    handlers: [handler],
    now: () => new Date(),
  });
  const events = await withWorkspace(db, workspaceId, (tx) =>
    tx.execute<{ id: string; payload: unknown; occurred_at: string }>(
      sql`select id, payload, occurred_at::text from intake.outbox where type = 'SheetImportRequested.v1' order by id`,
    ),
  );
  for (const event of events) {
    const delivery: Delivery = {
      body: {
        id: event.id,
        type: 'SheetImportRequested.v1',
        workspaceId,
        payload: event.payload,
        occurredAt: new Date(event.occurred_at).toISOString(),
        correlationId: null,
      },
      deliveryCount: 1,
      complete: async () => undefined,
      abandon: async () => undefined,
      deadLetter: async () => undefined,
    };
    await consumer.handle(delivery);
  }
}

const applicationsOn = async (jobId: string) =>
  Number(
    (
      await withWorkspace(db, workspaceId, (tx) =>
        tx.execute<{ n: string }>(sql`select count(*) as n from intake.application where job_id = ${jobId}`),
      )
    )[0]?.n,
  );

async function openImport(page: Page, jobId: string, sheetImportId?: string) {
  await page.goto(`/app/jobs/${jobId}/import/sheet${sheetImportId ? `?import=${sheetImportId}` : ''}`);
  await expect(page.getByRole('heading', { name: 'Import from a CSV or Excel file' })).toBeVisible();
}

const selected = (page: Page, label: string) => page.getByLabel(label, { exact: true });

test('Scenario: A CSV chosen in the Add CVs dialog starts the import and opens its page', async ({ page }) => {
  const jobId = await newJob('Platform Engineer');
  await signIn(page, { email: creator });
  await page.goto(`/app/jobs/${jobId}/candidates`);
  await page.getByRole('button', { name: 'Add CVs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add CVs' });
  await dialog.getByRole('radio', { name: 'CSV / Excel' }).check();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'browse files' }).click();
  await (await chooser).setFiles({ name: 'candidates.csv', mimeType: 'text/csv', buffer: TWELVE });
  await expect(page).toHaveURL(new RegExp(`/app/jobs/${jobId}/import/sheet\\?import=[0-9a-f-]{36}$`), {
    timeout: 20_000,
  });
  await expect(dialog).toBeHidden();
});

test('Scenario: Map the columns and import: 12 people from the spreadsheet, added on confirm', async ({ page }) => {
  const jobId = await newJob(`Senior AI Engineer`);
  const sheetImportId = await startImport(jobId, TWELVE);
  await runWorker();
  await signIn(page, { email: creator });
  await openImport(page, jobId, sheetImportId);

  // The proposed mapping, from the header row.
  await expect(page.getByRole('heading', { name: 'Match the columns' })).toBeVisible();
  await expect(selected(page, 'Name')).toHaveText('Full name');
  await expect(selected(page, 'Email')).toHaveText('E-mail');
  await expect(selected(page, 'CV link')).toHaveText('Resume URL');
  await expect(selected(page, 'Phone')).toHaveText('Not in this file');
  await expectAccessible(page);

  // Confirmed; the worker then checks the rows and fetches the CVs, and the page reloads itself.
  await page.getByRole('button', { name: 'Use these columns' }).click();
  await expect(page.getByText('Checking each row and reading the CV links…')).toBeVisible();
  await runWorker();
  const table = page.getByRole('table', { name: '12 people to add' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(13);
  for (const name of NAMES) {
    await expect(table.getByRole('row').filter({ hasText: name })).toContainText('Spreadsheet');
  }
  await expect(table.getByRole('row').filter({ hasText: 'Sara Al Qahtani' })).toContainText('CV attached');

  // Nobody is added until "Add 12 people to this job", which waits for the confirmation tick.
  const add = page.getByRole('button', { name: 'Add 12 people to this job' });
  await expect(add).toBeDisabled();
  expect(await applicationsOn(jobId)).toBe(0);

  const tick = page.getByRole('checkbox', {
    name: `I am responsible for having the right to process these CVs for Senior AI Engineer.`,
  });
  await tick.check();
  await add.click();
  await expect(page.getByText(`12 people added to Senior AI Engineer.`)).toBeVisible();
  expect(await applicationsOn(jobId)).toBe(12);
});
