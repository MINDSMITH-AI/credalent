import { pdf } from '@credalent/documents/fixtures';
import { expect, test } from './csp.ts';
import { signIn } from './auth.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { choose, nativeOf } from './choose.ts';

// AIV-P1-670, journey J1 steps 3 and 4 with a job description file: drop a synthetic PDF on Add a job, its text fills the
// box, Credalent reads the title, company, location and work mode (the fake model, tests/e2e/ai-fixtures.json), the
// competencies are drafted, the job is saved, and it shows as a draft card on Jobs. The file's own reader, its caps and
// every message are unit tests (packages/documents, readJobDescription.test.ts); the stored file and its row-level security
// are tests/integration/src/job-source-file.test.ts. Mira's workspace "Draft Studio" (seed.ts) is a recruiter's.

// The first two lines are what the fake model's extraction fixture reads; the rest is the Senior AI Engineer description
// the drafting fixture answers (job-draft.spec.ts). One sentence a line, so a quote never spans a line.
const LINES = [
  'Senior AI Engineer',
  'Meridian Digital is hiring in Dubai. This is an on-site role at our Dubai office.',
  'Department: Data Platform. One opening.',
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day.',
  'You will build the eval sets and retrieval metrics that decide what we ship.',
  'You will write production Python services, with tests, and deploy them yourself.',
  'You keep latency, cost per request and incidents in check.',
  'The assistant answers merchants in Arabic and English.',
];
const jobPdf = () =>
  Buffer.from(pdf([{ lines: LINES.map((line, i): [number, number, string] => [30, 800 - i * 20, line]) }]));

test('J1: drop a PDF job description, review what was read, draft, save, and find the draft card', async ({ page }) => {
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  const box = page.getByLabel('Job description');
  await hydrated(box);
  await expectAccessible(page);

  const chooser = page.locator('input[type=file]');

  // The PDF's text fills the box and stays editable; nothing of it is in the address.
  const address = page.url();
  await chooser.setInputFiles({ name: 'synthetic-job-description.pdf', mimeType: 'application/pdf', buffer: jobPdf() });
  await expect(box).toHaveValue(/Meridian Digital is hiring in Dubai\./);
  expect(page.url()).toBe(address);

  // "Draft competencies" reads the details and drafts: the job card shows what was read, editable.
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByRole('heading', { name: 'What Credalent took out' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Competencies', exact: true }).locator(':scope > li')).toHaveCount(4);
  await page.getByRole('button', { name: 'Edit job details' }).click();
  await expect(page.getByLabel('Job title')).toHaveValue('Senior AI Engineer');
  await expect(page.getByLabel('Location')).toHaveValue('Dubai');
  await expect(nativeOf(page.getByLabel('Work mode'))).toHaveValue('on_site');
  // AIV-P1-775: the field shows what it holds.
  await expect(page.getByLabel('Work mode')).toHaveText('On-site');
  // AIV-P1-687: the department and the openings are read too.
  await expect(page.getByLabel('Team')).toHaveValue('Data Platform');
  await expect(page.getByLabel('Openings')).toHaveValue('1');
  await expect(nativeOf(page.getByLabel('Job type'))).toHaveValue('ai_llm_engineering');
  // The title is made unique so this job is found in the list among the others.
  const title = `Senior AI Engineer ${Date.now()}`;
  await page.getByLabel('Job title').fill(title);
  await choose(page.getByLabel('Seniority track'), { label: 'Individual contributor' });
  await choose(page.getByLabel('Seniority', { exact: true }), { label: 'Senior' });

  // Save: the job exists as a draft (its scoring guide is not approved) and its card says so.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(/\/rubric(\?saved=1)?$/);
  await page.goto('/app/jobs?filter=drafts');
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: title }) });
  await expect(card).toContainText('Draft');
  await expect(card).toContainText('Dubai');
  await expect(card).toContainText('On-site');
  await expect(card).toContainText('Scoring guide saved, not approved yet.');
  await expect(card.getByRole('link', { name: 'Finish job' })).toBeVisible();
});
