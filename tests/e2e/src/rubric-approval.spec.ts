import { expect, test, type Browser, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible, hydrated, pickJobTypeAndTitle } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { choose } from './choose.ts';

// The scoring guide's outcomes (AIV-P1-012 to 014, AIV-P1-560): the hiring owner approves or returns a version, an edit
// becomes a new version without overwriting another's, and pinned skill requirements are stored. Tariq (admin of
// "Approvals Co", seed.ts) adds a job owned by the Head of Engineering; drafting answers from ai-fixtures.json
// (senior-ai-engineer). What approval writes and the emails are tests/integration rubric-approval.test.ts and the
// notifications templates; a refused member is sendRubricForApproval.test.ts and RubricEditable.test.tsx.

const jobsRow = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('link', { name: title }) });
// The approval's row, not the job's card in "Your jobs", which names the job too.
const deskItem = (page: Page, title: string) =>
  page
    .getByRole('listitem')
    .filter({ hasText: title })
    .filter({ hasText: /^Scoring guide approv/ });
/** My desk, with "Moving on its own" opened: approvals with the hiring owner wait there, collapsed (AIV-P1-266). */
const openDesk = async (page: Page) => {
  await page.goto('/app');
  await page.getByText(/^Moving on its own \(\d+\)$/).click();
};
const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';

/** Adds a job as `email`, who picks the workspace's only hiring owner when `withOwner`. */
async function addJob(page: Page, title: string, email = 'tariq@example.com', withOwner = true) {
  await signIn(page, { email });
  await page.goto('/app/jobs/new');
  await hydrated(page.getByLabel('Job type'));
  await describeJob(page);
  await pickJobTypeAndTitle(page, title);
  await page.getByLabel('Job description').fill(DESCRIPTION);
  // The only hiring owner; their name is what the mocked sign-in gave them.
  if (withOwner) await choose(page.getByLabel('Hiring owner'), { index: 1 });
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByText('Weights total 100%')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Job saved\./ })).toBeFocused();
}

async function addJobAndSend(page: Page, title: string) {
  await addJob(page, title);

  // Scenario: Send version 1 for approval, from the scoring guide the save moved to (AIV-P1-481).
  await page.getByRole('button', { name: 'Send to the hiring owner' }).click();
  await expect(page.getByText(/^Sent to the hiring owner\./)).toHaveText(
    'Sent to the hiring owner. They can approve it or return it with a note. You can still approve it yourself.',
  );
  await page.goto('/app/jobs?filter=drafts');
  await expect(jobsRow(page, title)).toContainText('Draft');

  // My desk: waiting on the hiring owner.
  await openDesk(page);
  await expect(deskItem(page, title)).toContainText(
    `Scoring guide approval${title}, version 1. With the Head of Engineering.`,
  );
}

async function asOwner(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, { email: 'head.approvals@example.com', name: 'Head of Engineering' });
  return page;
}

test('Scenario: Approve; the recruiter sees it approved', async ({ page, browser, baseURL }) => {
  const title = `Approval AI Engineer ${Date.now()}`;
  await addJobAndSend(page, title);
  const rubricUrl = `${new URL(page.url()).origin}${await deskItem(page, title)
    .getByRole('link', { name: `Open the ${title} scoring guide` })
    .getAttribute('href')}`;

  // The Head of Engineering opens the scoring guide and sees the approval panel.
  const owner = await asOwner(browser, baseURL ?? '');
  await owner.goto(rubricUrl);
  await expect(owner.getByRole('heading', { name: 'Version 1 is waiting for your approval' })).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Edit scoring guide' })).toHaveCount(0);
  await expectAccessible(owner);

  await owner.getByRole('button', { name: 'Approve scoring guide' }).click();
  await owner.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Matches the job description');
  await owner.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(owner.getByRole('status').filter({ hasText: 'is approved' })).toHaveText(
    'Version 1 is approved. Assessment can now start for this job.',
  );
  await expect(owner.getByRole('listitem').filter({ hasText: /^Version 1/ })).toHaveText(
    /^Version 1, approved \d{1,2} \w+ \d{4} by .+$/,
  );
  await owner.context().close();

  // The recruiter sees Approved, and the desk item moves to done.
  await page.goto(rubricUrl);
  await expect(page.getByRole('link', { name: /^1\. Scoring guide/ })).toHaveAccessibleName('1. Scoring guide Done');
  await openDesk(page);
  await expect(deskItem(page, title)).toContainText(`Scoring guide approved${title}, version 1.`);
  await expect(deskItem(page, title)).toContainText('Done');
});

test('Scenario: Return with a note; the recruiter sees the note', async ({ page, browser, baseURL }) => {
  const title = `Returned AI Engineer ${Date.now()}`;
  await addJobAndSend(page, title);
  const href = await deskItem(page, title).getByRole('link').getAttribute('href');

  const owner = await asOwner(browser, baseURL ?? '');
  await owner.goto(href ?? '');
  await owner.getByRole('button', { name: 'Return with a note' }).click();
  await owner.getByRole('textbox', { name: 'Note for the recruiter' }).fill('Arabic NLP should be desirable');
  await owner.getByRole('button', { name: 'Return version 1' }).click();
  await expect(owner.getByRole('status').filter({ hasText: 'returned' })).toHaveText(
    'Version 1 was returned with your note. Nothing is assessed until a version is approved.',
  );
  await owner.context().close();

  await page.goto(href ?? '');
  await expect(page.getByRole('listitem').filter({ hasText: /^Version 1/ })).toContainText(
    'Returned with a note: “Arabic NLP should be desirable”',
  );
});

async function openSeededRubric(page: Page) {
  await page.goto('/app/jobs');
  for (const name of ['Applied AI Engineer', /^1\. Scoring guide/]) {
    const link = page.getByRole('link', { name });
    await hydrated(link);
    await link.click();
  }
  await expect(page).toHaveTitle('Scoring guide · Applied AI Engineer · Credalent');
}

async function edit(page: Page) {
  const button = page.getByRole('button', { name: 'Edit scoring guide' });
  await hydrated(button);
  await button.click();
}

const weight = (page: Page, name: string) => page.getByRole('spinbutton', { name: `Weight for ${name}` });
const send = (page: Page) => page.getByRole('button', { name: 'Send changes for approval' });
const history = (page: Page) => page.getByRole('listitem').filter({ hasText: /^Version \d/ });
const NOTE = 'Cost and reliability raised from 15% to 20%; Product judgement lowered from 15% to 10%.';

test('Scenarios: edit as version 3, send for approval, resume, concurrent edit', async ({ page, context }) => {
  // Several scenarios in one journey (it runs once per seeded workspace): on the private repository's 2-CPU runners it ran
  // past the 30 s test limit near its end (AIV-P5-030), so it gets the triple limit `slow()` gives.
  test.slow();
  await signIn(page);
  await openSeededRubric(page);
  await edit(page);
  // AIV-P1-508 "Editing an approved rubric creates a new version": said before saving.
  await expect(page.getByText('Editing a weight creates version 3')).toBeVisible();

  // Editing creates a draft version 3 with its change note.
  await weight(page, 'Product judgement').fill('10');
  await weight(page, 'Cost and reliability').fill('20');
  await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();
  await expect(history(page).first()).toHaveText(`Version 3, draft · ${NOTE}`);

  // Sending for approval keeps version 2 in force.
  await send(page).click();
  await expect(page.getByRole('status').filter({ hasText: 'Sent to Head of Engineering.' })).toHaveText(
    'Sent to Head of Engineering. The approved scoring guide still applies, and rankings do not change until the new ' +
      'version is approved.',
  );
  await expect(history(page)).toHaveText([
    `Version 3, awaiting approval · ${NOTE}`,
    'Version 2, approved 12 November 2026 by Head of Engineering',
    'Version 1, replaced by a newer version · Product judgement raised from 10% to 15%; Arabic NLP changed to desirable.',
  ]);
  // The list shows the version in force, still 15% for Cost and reliability, and says edits go into version 3.
  await expect(
    page
      .getByRole('list', { name: 'What the job needs' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('button', { name: 'Show details for Cost and reliability', exact: true }) }),
  ).toContainText('15%');
  await expect(page.getByText('Edits go into version 3, not yet approved')).toBeVisible();
  await expect(page.getByRole('link', { name: /^1\. Scoring guide/ })).toHaveAccessibleName('1. Scoring guide Done');

  // One open draft per job: editing again resumes version 3.
  await edit(page);
  await expect(weight(page, 'Cost and reliability')).toHaveValue('20');

  // Concurrent edit is detected: a second tab opened version 3 before this save.
  const other = await context.newPage();
  await openSeededRubric(other);
  await edit(other);
  await weight(page, 'Retrieval and evaluation').fill('15');
  await weight(page, 'LLM systems in production').fill('30');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();
  await weight(other, 'Python service engineering').fill('20');
  await weight(other, 'LLM systems in production').fill('20');
  await other.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(other.getByRole('alert').filter({ hasText: 'changed since' })).toHaveText(
    'This scoring guide changed since you opened it. Reload to see the latest.',
  );
  // Nothing was overwritten: version 3 holds the first tab's weights.
  await other.reload();
  await edit(other);
  await expect(weight(other, 'LLM systems in production')).toHaveValue('30');
});

// AIV-P1-560: skill requirements on the scoring guide. A solo recruiter adds a job with no skills ("Skill score: Not
// assessed, no skill requirements set"), adds two weighted skills, saves, and
// approves: the approval preview lists the skills it pins, and the approved page shows them under their competency with
// the pin. The snapshot and the upgrade, which need a second catalogue version, are tests/integration rubric-skills.test.ts.
test('Scenario: Skill requirements are added, weighted and pinned on approval', async ({ page }) => {
  const solo = `solo.skills.${Date.now()}@example.com`;
  await approvedWorkspace(solo, `Solo skills ${Date.now()}`);
  const title = `Skills AI Engineer ${Date.now()}`;
  await addJob(page, title, solo, false);
  await expect(page.getByText('Skill score: Not assessed, no skill requirements set')).toBeVisible();

  await page.getByRole('button', { name: 'Edit scoring guide' }).click();
  const picker = page.getByLabel('Add a skill');
  await choose(picker, { label: 'Vector search' });
  await choose(picker, { label: 'Prompt design' });
  const vector = page.getByRole('group', { name: 'Vector search' });
  await choose(vector.getByLabel('Level the job needs'), { label: 'Advanced (4 of 5)' });
  await choose(vector.getByLabel('Type'), { label: 'Mandatory' });
  // Skill weights are their own scale and never change a competency weight.
  await vector.getByLabel('Skill weight (optional)').fill('60');
  await page.getByRole('group', { name: 'Prompt design' }).getByLabel('Skill weight (optional)').fill('40');
  await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();
  // Leaving edit mode brings the approval back: one primary button per view.
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Approved: the preview lists what is pinned, and nothing is approved until Confirm.
  await page.getByRole('button', { name: 'Approve scoring guide' }).click();
  const card = page.getByRole('dialog', { name: /^Preview: approve scoring guide version/ });
  await expect(card.getByText('Skills pinned as they are today')).toBeVisible();
  await expect(card.getByText('Vector search')).toBeVisible();
  await card.getByRole('textbox', { name: 'Reason, recorded in the audit log' }).fill('Skills agreed with the team');
  await card.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Version \d is approved\./ })).toBeVisible();

  // The approved page: the skill under its competency, with its level word, and what it is pinned to.
  const first = page.getByRole('list', { name: 'What the job needs' }).getByRole('listitem').first();
  await first.getByRole('button', { name: /^Show details for/ }).click();
  const skill = first.getByRole('listitem').filter({ hasText: 'Vector search' });
  await expect(skill).toContainText('Advanced (4 of 5)');
  await expect(skill).toContainText('Mandatory');
  await expect(page.getByText('2 skills required')).toBeVisible();
  await expect(page.getByText(/^Pinned to catalogue version \d+/)).toBeVisible();
});
