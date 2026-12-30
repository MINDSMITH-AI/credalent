import { readFile } from 'node:fs/promises';
import { createDb } from '@credalent/db/client';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn, signInOperator } from './auth.ts';
import { describeJob, expectAccessible } from './gallery.ts';
import { choose } from './choose.ts';
import { secondPersonAgrees } from './workspaces.ts';

// AIV-P2-200 (ADR-029 point 8): publishing master data needs a second person, so each of Pia's saves below is live
// only once Theo Platform agreed to it on the console home (`agreed`).
// AIV-P2-136 J0: a master data save is live at once: Pia Platform adds, edits and deletes, Mira's Add a job follows,
// and each save is a version in the history. Every save is permanent and recruiter specs read these lists, so this is
// its own project (playwright.config.ts): after the gallery locally; in CI in the publish-unconfigured shard, whose
// database has no gallery run. Locally it saves only with E2E_PUBLISH_CATALOGUE=1. The save rules (stale, fairness,
// soft delete) are tests/integration catalogue-live.test.ts. Synthetic people and catalogue text only.

test.skip(!process.env['CI'] && !process.env['E2E_PUBLISH_CATALOGUE'], 'saves permanent master data versions');

const LEDGER = 'Ledger and double-entry accounting';
const IDEMPOTENT = 'Idempotent payment APIs and retries';

/** Files a pending skill proposal as the assistant does, straight in the review queue's table (the draft step that makes one needs a model). */
const propose = async (name: string, excerpt: string) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await db.execute(sql`insert into jobs.skill_proposal (id, name, normalised_name, category_guess, source, excerpt, nearest, status, proposed_at)
      values (gen_random_uuid(), ${name}, ${name.toLowerCase()}, 'method', 'job_description', ${excerpt}, '[]'::jsonb, 'pending', now())`);
  } finally {
    await db.$client.end();
  }
};

const row = (page: Page, name: string) =>
  page.locator('main tbody tr').filter({ has: page.locator('td:first-child').getByText(name, { exact: true }) });
/** A list shows ten rows a page (AIV-P1-683): search for the row first. */
const find = async (page: Page, text: string) => {
  await page.getByRole('main').getByRole('searchbox', { name: 'Search' }).fill(text);
  return row(page, text);
};
/** Theo agrees to the master data save Pia just asked for; her page then shows it live. */
const agreed = async (browser: Browser, baseURL: string | undefined, page: Page) => {
  await secondPersonAgrees(browser, baseURL ?? '', /Publish master data/);
  await page.reload();
};

/** Change state… sits in the row's ⋯ menu (AIV-P1-683). */
const changeState = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `More actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Change state…' }).click();
};

/** Ends the running eval run as the worker would (no worker runs in e2e; it is tested in tests/integration). */
const finish = async () => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await db.execute(sql`update jobs.catalogue_eval_run set status = 'passed', finished_at = now(), tokens = 1200,
      result = '{"uncovered":[],"tasks":[]}'::jsonb where status = 'running'`);
  } finally {
    await db.$client.end();
  }
};

test('Scenarios: add, edit and delete are live at once, and recruiters follow', async ({ page, browser, baseURL }) => {
  // One journey through an operator and a recruiter, in one test so a retry never splits it: longer than the default.
  // At the end of an hour-long run it passed 120 s with half its saves made (run 52656941704).
  test.setTimeout(240_000);
  await signInOperator(page, 'pia.platform@example.com');

  // A key of its own per attempt, so a retry does not meet the first attempt's pack.
  const id = Date.now().toString(36);
  const added = `Insurance ${id}`;
  await page.goto('/ops/master-data/industry-packs');
  await page.getByRole('link', { name: 'Add industry kit' }).click();
  await page.getByLabel('Key').fill(`insurance_${id}`);
  await page.getByLabel('Name').fill(added);
  await page.getByLabel('Reason for this version').fill('A new kit for insurance jobs');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/industry-packs$/);
  // Not live yet: every master data page says a change waits for a second person.
  await expect(
    page.getByRole('status').filter({ hasText: 'sent to a second person. Nothing is live until they agree.' }),
  ).toBeVisible();
  await agreed(browser, baseURL, page);
  await expect(await find(page, added)).toContainText('Live');

  // AIV-P1-568: a record is a page form: its key is fixed once saved; the reason goes with the version.
  await page.getByRole('link', { name: `Edit ${added}` }).click();
  await expect(page.getByLabel('Key')).toHaveJSProperty('readOnly', true);
  await page.getByLabel('Name').fill(`${added} and insurtech`);
  await page.getByLabel('Reason for this version').fill('The kit covers insurtech too');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/industry-packs$/);
  await agreed(browser, baseURL, page);
  await expect(await find(page, `${added} and insurtech`)).toBeVisible();

  // AIV-P1-568, one journey step: edit a competency, see "Unsaved changes", be asked before leaving, then publish.
  await page.goto('/ops/master-data/industry-packs/payments_fintech');
  await find(page, IDEMPOTENT);
  await page.getByRole('link', { name: `Edit ${IDEMPOTENT}` }).click();
  const meaning = page.getByLabel('What it means');
  await meaning.fill(`${await meaning.inputValue()} (${id})`);
  await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  const leave = page.getByRole('dialog', { name: 'Leave without saving?' });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: 'Keep editing' }).click();
  await page.getByLabel('Reason for this version').fill('A clearer meaning after review');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/industry-packs\/payments_fintech$/);
  await agreed(browser, baseURL, page);

  // AIV-P1-555: a definition moves through its lifecycle with a reason. Deprecated stays offered, with a warning.
  await page.goto('/ops/master-data/industry-packs/payments_fintech');
  await expect(await find(page, IDEMPOTENT)).toBeVisible();
  // Only the first attempt finds it published.
  if (!(await row(page, IDEMPOTENT).textContent())?.includes('Deprecated')) {
    await changeState(page, IDEMPOTENT);
    const state = page.getByRole('dialog', { name: `Change state of ${IDEMPOTENT}` });
    await state.getByRole('radio', { name: /Deprecated/ }).check();
    await state.getByLabel('Reason').fill('Replaced by a clearer definition');
    await state.getByRole('button', { name: 'Ask a second person to change the state' }).click();
    await expect(state).toBeHidden();
    await agreed(browser, baseURL, page);
    await find(page, IDEMPOTENT);
  }
  await expect(row(page, IDEMPOTENT)).toContainText('Deprecated');

  // Archiving is soft and a state change (AIV-P1-568): Archive on the record asks for its reason in the state dialog;
  // the row stays, marked "Archived", with Restore as its only action (AIV-P2-244).
  await expect(await find(page, LEDGER)).toBeVisible();
  const edit = row(page, LEDGER).getByRole('link', { name: `Edit ${LEDGER}` });
  // Only the first attempt finds it live.
  if (await edit.count()) {
    await edit.click();
    await page.getByRole('button', { name: 'Archive' }).click();
    const archive = page.getByRole('dialog', { name: `Change state of ${LEDGER}` });
    await archive.getByLabel('Reason').fill('Replaced by a clearer definition');
    await archive.getByRole('button', { name: 'Ask a second person to change the state' }).click();
    await expect(page).toHaveURL(/\/ops\/master-data\/industry-packs\/payments_fintech$/);
    await agreed(browser, baseURL, page);
  }
  await expect(await find(page, LEDGER)).toContainText('Archived');
  await expect(row(page, LEDGER).getByRole('button')).toHaveText(['Restore']);
  await expect(row(page, LEDGER).getByRole('link')).toHaveCount(0);

  // The eval is a check on the live version; it blocks nothing.
  await page.goto('/ops/master-data/evaluations');
  await page.getByRole('button', { name: 'Run the eval' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Eval running…' })).toBeVisible();
  await finish();
  await expect(page.getByRole('status').filter({ hasText: 'Eval passed' })).toBeVisible({ timeout: 15_000 });
  const runs = page.getByRole('table', { name: 'Past eval runs' }).locator('tbody tr');
  await expect(runs.first()).toContainText('pia.platform');

  // Each save is a version in the history.
  await page.goto('/ops/master-data/versions');
  const versions = page.getByRole('table', { name: 'Published master data versions' });
  // AIV-P1-568: a version carries the reason typed on its form; the newest one is the archive, an older one the publish.
  await expect(versions.getByRole('row').nth(1)).toContainText('pia.platform');
  await expect(versions).toContainText('A clearer meaning after review');

  // Mira's Add a job offers the new pack on her next request.
  await page.context().clearCookies();
  await signIn(page, { email: 'mira@example.com' });
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await choose(page.getByLabel('Job type'), { label: 'Software engineering' });
  await page.getByLabel('Job title').fill(`Studio Tools Engineer ${id}`);
  await page.getByLabel('Location').fill('Al Quoz studio');
  await page
    .getByLabel('Job description')
    .fill('You will build the internal tools our studio team uses to plan their week.');
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await page.getByText('Add industry competencies').click();
  // The industries are one radio group (AIV-P1-694).
  const packs = page.getByRole('radiogroup', { name: 'Industries' });
  await expect(packs.getByRole('radio', { name: `${added} and insurtech` })).toHaveCount(1);

  // AIV-P1-555: the archived competency is no longer offered, the deprecated one still is, with its warning.
  await packs.getByRole('radio', { name: 'Payments and fintech' }).check();
  await page.getByRole('button', { name: /^Credalent suggests/ }).click();
  await expect(page.getByText(IDEMPOTENT)).toBeVisible();
  await expect(page.getByText('Deprecated: choose its replacement')).toBeVisible();
  await expect(page.getByText(LEDGER)).toHaveCount(0);
});

// AIV-P1-558: the skills catalogue. A skill the assistant proposed from a job description waits in the review queue; an
// operator approves it with a reason, and it appears in the Skills library as a live skill. Nothing proposed is a skill before.
test('Scenario: An operator approves a proposed skill and sees it in the library', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const id = Date.now().toString(36);
  const name = `Reranker fine-tuning ${id}`;
  await propose(name, 'You will fine-tune rerankers on our own relevance data.');
  await signInOperator(page, 'pia.platform@example.com');

  // Not in the library yet, and the queue holds it with its excerpt.
  await page.goto('/ops/master-data/skills');
  await expect(await find(page, name)).toHaveCount(0);
  await page.getByRole('link', { name: /Review proposed \(\d+\)/ }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/skills\/review$/);
  // The queue is a table, oldest first and 10 a page (AIV-P1-727): a new proposal is on its last page.
  const queue = page.getByRole('table', { name: 'Proposed skills waiting for a decision' });
  await expect(queue).toBeVisible();
  const proposed = queue.getByRole('row').filter({ hasText: name });
  const next = page.getByRole('button', { name: 'Next page' });
  while (!(await proposed.isVisible()) && (await next.isEnabled())) await next.click();
  await expect(proposed).toContainText('You will fine-tune rerankers on our own relevance data.');

  // Approve opens the Add skill form on the proposal: five levels are needed, so a page, not a dialog.
  await proposed.getByRole('link', { name: `Approve ${name}` }).click();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(name);
  await page.getByRole('textbox', { name: 'Description' }).fill('Adjusting a reranking model to a document set.');
  for (const [level, word] of [
    [1, 'Foundation (1 of 5)'],
    [2, 'Developing (2 of 5)'],
    [3, 'Proficient (3 of 5)'],
    [4, 'Advanced (4 of 5)'],
    [5, 'Expert (5 of 5)'],
  ] as const)
    await page.getByRole('textbox', { name: word }).fill(`What level ${level} looks like for this skill.`);
  await page.getByRole('button', { name: 'Add alias' }).click();
  await page.getByRole('textbox', { name: 'New alias' }).fill(`Reranker tuning ${id}`);
  await page.getByRole('textbox', { name: 'New alias' }).press('Enter');
  await page.getByLabel('Reason for this version').fill('Stated in many search jobs');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  // The queue is empty of it, and the library lists it live with its alias.
  await expect(page).toHaveURL(/\/ops\/master-data\/skills\/review$/);
  await agreed(browser, baseURL, page);
  await expect(page.getByText(name)).toHaveCount(0);
  await page.goto('/ops/master-data/skills');
  // The search finds it by its alias too.
  await page.getByRole('main').getByRole('searchbox', { name: 'Search' }).fill(`Reranker tuning ${id}`);
  await expect(row(page, name)).toContainText('Live');
});

// AIV-P1-683: a competency is defined once with its five levels, then a job type takes it as a default competency with
// weights that total 100, and both are live at once. Keys of their own per attempt, so a retry meets nothing of the first.
test('Scenario: An operator creates a competency and a job type that takes it', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const id = Date.now().toString(36);
  const competency = `Claims automation ${id}`;
  await signInOperator(page, 'pia.platform@example.com');

  await page.goto('/ops/master-data/competencies');
  await page.getByRole('link', { name: 'Add competency' }).click();
  await page.getByLabel('Name').fill(competency);
  await expect(page.getByLabel('Key')).toHaveValue(`claims_automation_${id}`);
  await page.getByLabel('Description').fill('Automates claim handling end to end.');
  await page.getByLabel('Evidence expected').fill('Claims workflows in production, their tests and metrics');
  for (const word of [
    'Foundation (1 of 5)',
    'Developing (2 of 5)',
    'Proficient (3 of 5)',
    'Advanced (4 of 5)',
    'Expert (5 of 5)',
  ])
    await page.getByRole('textbox', { name: word }).fill(`What ${word} looks like in claims automation.`);
  await page.getByRole('searchbox', { name: 'Search skills' }).fill('Prompt design');
  await page.getByRole('button', { name: 'Link Prompt design' }).click();
  await expect(page.getByRole('table', { name: 'Linked skills' })).toContainText('Prompt design');
  await page.getByLabel('Reason for this version').fill('A competency for claims jobs');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/competencies$/);
  await agreed(browser, baseURL, page);
  await expect(await find(page, competency)).toContainText('Live');

  await page.goto('/ops/master-data/job-types/new');
  await page.getByLabel('Name').fill(`Claims engineering ${id}`);
  await expect(page.getByLabel('Key')).toHaveValue(`claims_engineering_${id}`);
  await page.getByLabel('Evidence that counts').fill('Claims systems shipped and their incident record');
  await page.getByRole('button', { name: 'Add competency' }).click();
  const picker = page.getByRole('dialog', { name: 'Add a default competency' });
  await picker.getByRole('searchbox', { name: 'Search competencies' }).fill(competency);
  await picker.getByRole('button', { name: competency }).click();
  const table = page.getByRole('table', { name: 'Default competencies' });
  await expect(table.getByRole('link', { name: competency })).toBeVisible();
  await expect(table.locator('tfoot')).toContainText('100%');
  await page.getByLabel('Reason for this version').fill('A job type for claims work');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/ops\/master-data\/job-types$/);
  await agreed(browser, baseURL, page);
  await expect(await find(page, `Claims engineering ${id}`)).toContainText('Live');

  // The competency page now names the job type that uses it.
  await page.goto(`/ops/master-data/competencies/claims_automation_${id}/edit`);
  await expect(page.getByRole('heading', { name: 'Used by 1 job type' })).toBeVisible();
  await expect(page.getByRole('link', { name: `Claims engineering ${id}` })).toBeVisible();
});

// AIV-P1-567: export, then import the same file with one definition added. Needs the browser (a download and a file
// upload), the server and the database together (axe on the preview is ImportClient.test.tsx: this spec has its one); the rules of an import (all or nothing, nothing saved by a preview,
// operators only) are tests/integration catalogue-import.test.ts and the action tests. A key of its own per attempt.
test('Scenario: An operator exports the catalogue, imports the file with one change and confirms', async ({
  page,
  browser,
  baseURL,
}) => {
  const id = Date.now().toString(36);
  await signInOperator(page, 'pia.platform@example.com');
  await page.goto('/ops/master-data');
  await page.getByRole('link', { name: 'Import and export' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Job families' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^credalent-catalogue-v\d+-families\.json$/);
  const file = JSON.parse(await readFile(await download.path(), 'utf8')) as {
    version: number;
    families: { key: string; label: string; state: string }[];
  };
  const label = `Synced family ${id}`;
  file.families.push({ key: `synced_family_${id}`, label, state: 'published' });

  await page.locator('input[type="file"]').setInputFiles({
    name: 'catalogue.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(page.getByText(`Against version ${file.version}: 1 added, 0 changed, 0 archived.`)).toBeVisible();
  await expect(page.getByText(label)).toBeVisible();

  await page.getByLabel('Reason for this version').fill('Sync from test');
  await page.getByRole('button', { name: 'Ask a second person to import' }).click();
  // Nothing is imported until a second person agrees (AIV-P2-200).
  await expect(page.getByText(/^Waiting for a second person\. Nothing is imported/)).toBeVisible();
  await secondPersonAgrees(browser, baseURL ?? '', 'Publish master data: an imported file');
  // Stored: the family is in the new version, published (the audit entry is the integration test's).
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [family] = await db.execute<{ state: string }>(sql`select state from jobs.catalogue_family
      where key = ${`synced_family_${id}`} and version = ${file.version + 1}`);
    expect(family?.state).toBe('published');
  } finally {
    await db.$client.end();
  }
});
