import { expect, type Locator, type Page } from '@playwright/test';
import { choose, nativeOf } from '../src/choose.ts';

// AIV-P1-123: the steps the test stage and the nightly journey share, driven by role and label as the local specs do
// (rubric-approval.spec.ts, add-cvs-check.spec.ts). Every CV is synthetic: the persona names (docs/00-product/personas.md)
// with invented work lines, as PDFs built here, so no file and no real person is committed.
// shortcut: these locators have not met a deployed environment yet; fix them here on the first run if a label differs.

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';

const PEOPLE = [
  ['Maria Santos', 'built the evaluation harness for the support assistant'],
  ['Priya Nair', 'shipped a retrieval service in Python that answers merchants in Arabic and English'],
  ['Daniel Novak', 'cut the cost per request of an LLM assistant and kept latency in check'],
  ['Paolo Garcia', 'wrote the eval set and the regression tests for a document reader'],
  ['Kristine Dela Cruz', 'deployed and ran a queue-based indexing service with tests and alerts'],
] as const;

const shown = (locator: Locator) =>
  locator.waitFor({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );

/**
 * Leaves the workspace `name` open, choosing it in the top bar's switcher if another is; false if the account lacks it.
 * The local workspace-switcher.spec.ts runs it too, so a change to the menu fails in CI and not at release (#1755).
 */
export async function openWorkspace(page: Page, name: string): Promise<boolean> {
  await page.getByRole('main').waitFor(); // the shell is drawn, so a missing switcher means one workspace
  const switcher = page.getByRole('button', { name: /^Switch workspace: / });
  if (!(await switcher.isVisible())) return shown(page.getByText(name, { exact: true }).first());
  const menu = page.getByRole('menu', { name: /^Switch workspace: / });
  // Retried until React has hydrated the button.
  await expect(async () => {
    if (!(await menu.isVisible())) await switcher.click();
    await expect(menu).toBeVisible({ timeout: 500 });
  }).toPass();
  // The shared Menu (AIV-P1-694): a menuitem "<name> · <role>". Choosing the open one only closes the menu.
  const item = menu.getByRole('menuitem', { name: new RegExp(`^${name} · `) });
  if (!(await shown(item))) {
    await page.keyboard.press('Escape');
    return false;
  }
  await item.click();
  await expect(page.getByRole('button', { name: `Switch workspace: ${name}` })).toBeVisible();
  return true;
}

/** A one-page PDF whose text lines are readable: no library, a few bytes of PDF 1.4. */
function pdf(lines: string[]) {
  const text = lines.map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj T*`).join(' ');
  const stream = `BT /F1 12 Tf 14 TL 56 780 Td ${text} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

/** `count` synthetic CVs (at most 5), each a PDF for one persona. */
export function syntheticCvs(count: number) {
  return PEOPLE.slice(0, count).map(([name, work], i) => ({
    name: `${name.toLowerCase().replaceAll(' ', '-')}-cv.pdf`,
    mimeType: 'application/pdf',
    buffer: pdf([
      name,
      'Senior AI Engineer, synthetic CV for an automated test',
      // Not the cast's firstname.lastname@example.com (tools/seed/src/cast.ts), which intake would merge into a seeded person.
      `e2e.cv${i + 1}@example.com`,
      `Experience: I ${work}.`,
      'Skills: Python, LLM evaluation, retrieval, deployment.',
    ]),
  }));
}

/** A job link from the jobs list ends in the page jobHref picks (/candidates, or /rubric before approval): the job's own path. */
export const jobBase = (href: string) => href.replace(/\/(rubric|candidates)$/, '');

/** Adds a job from its description, saves its drafted scoring guide and approves it as the recruiter; returns the job's path. */
export async function addJobWithApprovedRubric(page: Page, title: string) {
  await page.goto('/app/jobs/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Add a job' })).toBeVisible();
  // AIV-P1-670: Add a job opens on the description alone; the first draft reads its details and opens the job card.
  const draft = page.getByRole('button', { name: 'Draft competencies' });
  // A click before hydration does nothing, so fill and click again until the card shows; the wait is the model's.
  await expect(async () => {
    if (!(await page.getByLabel('Job type').isVisible())) {
      await page.getByLabel('Job description').fill(DESCRIPTION);
      if (await draft.isEnabled()) await draft.click();
    }
    await expect(page.getByLabel('Job type')).toBeVisible({ timeout: 30_000 });
  }).toPass({ timeout: 120_000 });
  await expect(async () => {
    await choose(page.getByLabel('Job type'), { label: 'AI and LLM engineering' });
    await page.getByLabel('Job title').fill(title);
    await expect(nativeOf(page.getByLabel('Job type'))).not.toHaveValue('', { timeout: 500 });
  }).toPass();
  await draft.click();
  // The model answers here, so the wait is the AI call's.
  await expect(page.getByText('Weights total 100%')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByText(/^Job saved\./)).toBeVisible();
  await page.goto('/app/jobs?filter=drafts');
  const href = (await page.getByRole('link', { name: title, exact: true }).getAttribute('href')) ?? '';
  expect(href, `no job link named ${title}`).toMatch(/^\/app\/jobs\/[0-9a-f-]{36}/);
  await page.goto(href);
  await expect(page.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
  const reason = page.getByRole('textbox', { name: 'Reason, recorded in the audit log' });
  // A click before the page is hydrated opens nothing, so click again until the preview shows.
  await expect(async () => {
    if (!(await reason.isVisible())) await page.getByRole('button', { name: 'Approve scoring guide' }).click();
    await expect(reason).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await reason.fill('Matches the job description');
  await page.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Version 1 is approved. Assessment can now start for this job.' }),
  ).toBeVisible();
  return jobBase(href);
}

/** Adds `count` synthetic CVs through the Add CVs page, waits until they are read, then "Assess all" on the ranking. */
export async function importCvsAndWait(page: Page, jobPath: string, count: number, waitMs: number) {
  await page.goto(`${jobPath}/import`);
  const dialog = page.getByRole('dialog', { name: 'Add CVs' });
  // A pick before the page is hydrated is dropped without opening the dialog, so choose again until it opens.
  await expect(async () => {
    // Not again once the dialog is open (even a slow one), so the files are never added twice.
    if (!(await dialog.isVisible()))
      await page.locator('input[type="file"]').first().setInputFiles(syntheticCvs(count));
    await expect(dialog).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await dialog.getByRole('radio', { name: 'Email' }).check();
  await dialog.getByRole('checkbox').check();
  await expect(dialog.getByText(`${count} of ${count} ready`)).toBeVisible({ timeout: 120_000 });
  await dialog.getByRole('button', { name: `Add ${count} CVs` }).click();
  // The save's own confirmation: leaving before it opened the page with no CV on it yet (AIV-P1-579).
  await expect(dialog.getByText(new RegExp(`^${count} people added to `))).toBeVisible({ timeout: 60_000 });
  await page.goto(`${jobPath}/import`);
  await expect(page.getByText(`${count} CVs are in. Not assessed yet.`)).toBeVisible({ timeout: waitMs });
  // AIV-P2-161: nobody is assessed until a person picks them.
  await page.goto(`${jobPath}/candidates`);
  await page.getByRole('button', { name: `Assess all ${count}` }).click();
  const preview = page.getByRole('dialog', { name: new RegExp(`^Assess ${count} people fully`) });
  await preview.getByRole('button', { name: 'Assess fully' }).click();
  await expect(page.getByText(`${count} people moved to full assessment.`)).toBeVisible();
  // The ranking refreshes itself while they are assessed; the heading counts everyone scored.
  await expect(page.getByRole('heading', { name: new RegExp(`^${count} assessed for this job`) })).toBeVisible({
    timeout: waitMs,
  });
}

/** The ranking lists `count` candidates, each with its backed score and its claim range in words. */
export async function expectRanked(page: Page, jobPath: string, count: number) {
  await page.goto(`${jobPath}/candidates`);
  const table = page.getByRole('table', { name: 'Ranked candidates' });
  const boxes = { name: /^Select [A-Z]/ };
  await expect(table.getByRole('checkbox', boxes)).toHaveCount(count);
  // A match's accessible name states the claim range too (ScoreCell), and a visible "up to N if claims hold" follows it.
  // Candidate rows only: the header row has a checkbox too ("Select all N shown").
  const rows = table.getByRole('row').filter({ has: page.getByRole('checkbox', boxes) });
  for (const row of await rows.all()) {
    await expect(row.locator('[aria-label*="backed by evidence"]').first()).toBeVisible();
    await expect(row.getByText(/if claims hold/)).toBeVisible();
  }
}
