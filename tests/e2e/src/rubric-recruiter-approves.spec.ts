import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.ts';
import { describeJob, expectAccessible, pickJobTypeAndTitle } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';
import { choose } from './choose.ts';

// AIV-P1-083 (ADR-014): the recruiter on a job approves its scoring guide. A recruiter alone in a fresh workspace with no
// hiring owner adds a job and approves its draft rubric themselves, from the keyboard, with no
// "Return with a note" and no one contacted. Drafting answers from tests/e2e/ai-fixtures.json (senior-ai-engineer).
// What approval writes (RubricApproved.v1, the audit as `recruiter`) is in tests/integration rubric-approval.test.ts.

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';

async function addJob(page: Page, title: string, withOwner = false) {
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await pickJobTypeAndTitle(page, title);
  await page.getByLabel('Job description').fill(DESCRIPTION);
  // The workspace's only hiring owner, when it has one.
  if (withOwner) await choose(page.getByLabel('Hiring owner'), { index: 1 });
  await page.getByRole('button', { name: 'Draft competencies' }).click();
  await expect(page.getByText('Weights total 100%')).toBeVisible();
  await page.getByRole('button', { name: 'Save job and scoring guide' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Job saved\./ })).toBeFocused();
  await expect(
    page.getByText('Next: approve the scoring guide on this page. Candidates are assessed only after that.'),
  ).toBeVisible();
  // A job with no approved rubric links straight to its scoring guide page (jobsList.ts jobHref).
  await page.goto('/app/jobs?filter=drafts');
  return (await page.getByRole('link', { name: title }).getAttribute('href')) ?? '';
}

test('Scenario: A solo recruiter approves their own draft rubric, from the keyboard', async ({ page }) => {
  // A solo workspace of its own: Nadia's must stay empty for jobs-list.spec.ts "Empty workspace".
  const solo = `solo.rubric.${Date.now()}@example.com`;
  await approvedWorkspace(solo, `Solo ${Date.now()}`);
  await signIn(page, { email: solo });
  await page.waitForURL(/\/app/);
  const title = `Solo AI Engineer ${Date.now()}`;
  await page.goto(await addJob(page, title));

  await expect(page.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
  // Her own draft: approve it, nothing to return it to, and no "on behalf of the hiring owner" note.
  await expect(page.getByRole('button', { name: 'Return with a note' })).toHaveCount(0);
  await expect(page.getByText(/on their behalf/)).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'What the job needs' }).getByRole('listitem')).toHaveCount(4);
  // SAFETY: mutation check: hid the panel for 'recruiter' approvers (RubricEditable review = rubric.review only) -> this
  // test failed (no "ready for you to approve" heading)
  // AIV-P1-165 "Approving is confirmed and audited": the shared preview-confirm card, from the keyboard.
  const approve = page.getByRole('button', { name: 'Approve scoring guide' });
  await approve.focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: 'Preview: approve scoring guide version 1' });
  // AIV-P1-289: one item per saved competency, the four drafted ones.
  await expect(card.getByRole('listitem')).toHaveCount(4);
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // AIV-P1-290: the reason starts from an editable default naming the action.
  const reason = card.getByRole('textbox', { name: 'Reason, recorded in the audit log' });
  await expect(reason).toHaveValue(`Approved scoring guide version 1 for ${title}`);
  await expectAccessible(page);
  // Cancel: the scoring guide stays a draft (what cancelling writes, nothing, is the controller's unit test).
  await page.keyboard.press('Enter');
  await expect(card).toBeHidden();
  await expect(approve).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^1\. Scoring guide/ })).toHaveAccessibleName('1. Scoring guide Now');

  // Confirm with the default reason (AIV-P1-290), from the keyboard.
  await approve.focus();
  await page.keyboard.press('Enter');
  await reason.focus();
  await expect(reason).toHaveValue(`Approved scoring guide version 1 for ${title}`);
  await card.getByRole('button', { name: 'Confirm approval' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('status').filter({ hasText: 'Version 1 is approved. Assessment can now start for this job.' }),
  ).toBeVisible();
  await expect(card).toBeHidden();
  await expect(approve).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^1\. Scoring guide/ })).toHaveAccessibleName('1. Scoring guide Done');
  // AIV-P1-279 "The stepper follows the job": approved with no candidates, adding them is the job's current step.
  await expect(
    page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('link', { name: /^2\. Add CVs/ }),
  ).toHaveAccessibleName('2. Add CVs Now');
});

// AIV-P1-560: skill requirements on the scoring guide. A solo recruiter adds a job with no skills ("Skill score: Not
// assessed, no skill requirements set"), adds two skills, sees the weights refused until they total 100, saves, and
// approves: the approval preview lists the skills it pins, and the approved page shows them under their competency with
// the pin. The snapshot and the upgrade, which need a second catalogue version, are tests/integration rubric-skills.test.ts.
test('Scenario: Skill requirements are added, weighted and pinned on approval, axe clean', async ({ page }) => {
  const solo = `solo.skills.${Date.now()}@example.com`;
  await approvedWorkspace(solo, `Solo skills ${Date.now()}`);
  await signIn(page, { email: solo });
  await page.waitForURL(/\/app/);
  await page.goto(await addJob(page, `Skills AI Engineer ${Date.now()}`));
  await expect(page.getByText('Skill score: Not assessed, no skill requirements set')).toBeVisible();

  await page.getByRole('button', { name: 'Edit scoring guide' }).click();
  const picker = page.getByLabel('Add a skill');
  await choose(picker, { label: 'Vector search' });
  await choose(picker, { label: 'Prompt design' });
  const vector = page.getByRole('group', { name: 'Vector search' });
  await choose(vector.getByLabel('Level the job needs'), { label: 'Advanced (4 of 5)' });
  await choose(vector.getByLabel('Type'), { label: 'Mandatory' });
  // Skill weights are their own scale: 60 and 30 are refused, and never change a competency weight.
  await vector.getByLabel('Skill weight (optional)').fill('60');
  await page.getByRole('group', { name: 'Prompt design' }).getByLabel('Skill weight (optional)').fill('30');
  await expect(page.getByText('Skill weights must total 100')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  await page.getByRole('group', { name: 'Prompt design' }).getByLabel('Skill weight (optional)').fill('40');
  await expect(page.getByText('Weights total 100%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible();
  // Leaving edit mode brings the approval back: one primary button per view.
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Approved: the preview lists what is pinned, and nothing is approved until Confirm.
  await page.getByRole('button', { name: 'Approve scoring guide' }).click();
  const card = page.getByRole('dialog', { name: /^Preview: approve scoring guide version/ });
  await expect(card.getByText('Skills pinned as they are today')).toBeVisible();
  await expect(card.getByText('Vector search')).toBeVisible();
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
  await expectAccessible(page);
});

// Scenario: the hiring owner is contacted only when the recruiter chooses. Tariq (admin of "Approvals Co", whose hiring
// owner is the Head of Engineering) sends a draft from its scoring guide page; the email itself is rubricEmails.test.ts.
test('Scenario: The recruiter chooses to send a draft to the hiring owner', async ({ page }) => {
  await signIn(page, { email: 'tariq@example.com' });
  await page.waitForURL(/\/app/);
  await page.goto(await addJob(page, `Owner-checked AI Engineer ${Date.now()}`, true));
  await expect(page.getByRole('heading', { name: 'Version 1 is ready for you to approve' })).toBeVisible();
  await page.getByRole('button', { name: 'Send to the hiring owner' }).click();
  await expect(
    page.getByRole('status').filter({
      hasText:
        'Sent to the hiring owner. They can approve it or return it with a note. You can still approve it yourself.',
    }),
  ).toBeVisible();
  // Sent, it waits for the hiring owner; the recruiter may still approve it but never returns it to themselves.
  await expect(page.getByRole('heading', { name: 'Version 1 is with the hiring owner' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve scoring guide' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Return with a note' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send to the hiring owner' })).toHaveCount(0);
});
