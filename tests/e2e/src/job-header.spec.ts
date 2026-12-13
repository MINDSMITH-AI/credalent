import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { withWorkspace } from '@credalent/db/with-workspace';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible, themes } from './gallery.ts';
import { expectSharedHeader } from './pageHeader.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P1-011, AIV-P1-100: AP's workspace "Demo" (seed.ts). Senior AI Engineer has version 2 approved; Senior Product
// Designer has a draft. Other specs on this database add, assess and interview people, so counts take any number.
const AP = 'ap@example.com';

/** Opens a job from the Jobs list and returns its id. */
async function openJob(page: Page, title: string) {
  // Senior Product Designer has only a draft scoring guide, so its card is under Drafts.
  await page.goto(title === 'Senior Product Designer' ? '/app/jobs?filter=drafts' : '/app/jobs');
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expectSharedHeader(page, title, 'Jobs');
  return /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
}

const stages = (page: Page) => page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('link');

test("Scenario: Senior AI Engineer's stages", async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/candidates`);
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveText('Jobs/Senior AI Engineer/Ranking');
  // The count is assessment's (AIV-P1-099); other specs on this database may have assessed candidates, so any number.
  // The hiring owner's "Change" button sits inline after the name (AIV-P1-337), so it is part of the line's text.
  await expect(page.getByRole('main')).toContainText(
    /Engineering · DIFC, Dubai · Hiring owner: Head of Engineering\s*Change\s*· \d+ candidates? assessed/,
  );
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  // One line per step (AIV-P1-255): a short label, its count, and its state in words for a screen reader ("Done",
  // AIV-P1-172). Other specs on this database may add applicants, assess them, submit scorecards or build packs, so
  // those steps take any count.
  await expect(stages(page)).toHaveText([
    '1. Scoring guide Done',
    /^2\. Add CVs( · \d+)? (Now|Done)$/,
    /^3\. Evidence( · \d+ assessed)? (Now|Done|In progress|Not started)$/,
    // Every step carries its number and its state word; Ranking is a view, so it is never Done (AIV-P1-479).
    /^4\. Ranking( · \d+ ranked)? (Now|In progress|Not started)$/,
    // Sara's Round 1 scorecard is in and Daniel's and Priya's are to come (seed.ts): the step names the latest round.
    // Calibrate is optional (AIV-P2-071): "Optional" until a view is recorded, then "N of 6 agreed".
    /^5\. Calibrate (Optional|\d of \d agreed)$/,
    /^6\. Interviews · Round \d (Now|Done|Not started)$/,
    /^7\. Decision (Not started|Now|Done)$/,
  ]);
  // AIV-P1-479 "Exactly one tab is Now": at most one tab, and the word "Current" is on none.
  expect(
    await stages(page)
      .filter({ hasText: /\bNow$/ })
      .count(),
  ).toBeLessThanOrEqual(1);
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).not.toContainText('Current');
  // The scoring guide's version is not a line in the step bar: the header's chip says its state.
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).not.toContainText(/version/i);
  await expect(stages(page).nth(3)).toHaveAttribute('aria-current', 'page');
  await expect(stages(page).and(page.locator('[aria-current]'))).toHaveCount(1);
});

test('Scenario Outline: Each stage opens its page', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  for (const [stage, segment] of [
    ['Scoring guide', 'rubric'],
    ['Add CVs', 'import'],
    ['Evidence', 'evidence'],
    ['Ranking', 'candidates'],
    ['Calibrate', 'calibrate'],
    // AIV-P1-337: the Interviews step keeps its name; the latest round is a count after it.
    ['Interviews', 'interviews'],
    ['Decision', 'pack'],
  ] as const) {
    await stages(page)
      .filter({ hasText: new RegExp(`^\\d\\. ${stage}`) })
      .click();
    // The URL changes when the page's render arrives; a `next dev` rebuild mid-run outlasts 5 s on a CI runner.
    await expect(page).toHaveURL(`/app/jobs/${id}/${segment}`, { timeout: 30_000 });
    await expect(stages(page).and(page.locator('[aria-current="page"]'))).toHaveText(new RegExp(`^\\d\\. ${stage}`));
    // One name per step (AIV-P1-337): the step bar, the tab title, the page heading and the breadcrumb agree.
    await expect(page).toHaveTitle(new RegExp(`^${stage} · .* · Credalent$`));
    await expect(page.getByRole('heading', { level: 2, name: stage, exact: true }).first()).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(stage);
  }
});

test('Scenario: The job description sits under the first stage', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/rubric`);
  // The job description is no longer a stage; the rubric page links to it, under that stage.
  await stages(page).first().click();
  await page.getByRole('link', { name: 'Job description', exact: true }).click();
  await expect(page).toHaveURL(`/app/jobs/${id}/description`);
  await expect(page).toHaveTitle('Job description · Senior AI Engineer · Credalent');
  // AIV-P1-337: an H2 and an Edit button, and no step marked current.
  await expect(page.getByRole('heading', { level: 2, name: 'Job description' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await expect(stages(page).and(page.locator('[aria-current]'))).toHaveCount(0);
});

test('Scenario: A job waiting for approval', async ({ page }) => {
  await signIn(page, { email: AP });
  await openJob(page, 'Senior Product Designer');
  await expect(page.getByText('Draft, needs approval', { exact: true }).first()).toBeVisible();
  // People can be brought in before approval (AIV-P1-101); seed.ts gives this job none.
  // AIV-P1-255: the first step has no "Draft, version 1" line; a later step says why it waits in its accessible name,
  // and draws an empty ring (no tick, no number).
  // AIV-P1-479: Evidence, Ranking, Calibrate and Decision are locked with a lock icon and the reason; Add CVs and
  // Interviews are open.
  await expect(stages(page).nth(0)).toHaveAccessibleName('1. Scoring guide Now');
  await expect(stages(page).nth(1)).toHaveAccessibleName('2. Add CVs Open before approval');
  await expect(stages(page).nth(2)).toHaveAccessibleName('3. Evidence Locked');
  await expect(stages(page).nth(3)).toHaveAccessibleName('4. Ranking Locked');
  await expect(stages(page).nth(4)).toHaveAccessibleName('5. Calibrate Locked');
  await expect(stages(page).nth(5)).toHaveAccessibleName('6. Interviews Open before approval');
  await expect(stages(page).nth(6)).toHaveAccessibleName('7. Decision Locked');
  await expect(stages(page).nth(2)).toHaveAttribute('title', 'Starts once the scoring guide is approved.');
  await expect(stages(page).nth(2).locator('svg')).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Stages of this job' })).not.toContainText(/version/i);
  // A stage not reached stays reachable and says why it is empty.
  await stages(page).nth(3).click();
  await expect(page).toHaveURL(/\/candidates$/);
  await expect(page.getByText('No approved scoring guide yet.', { exact: false })).toBeVisible();
  // AIV-P1-479: the page says why, once, and never spins on "Loading the ranking…".
  await expect(page.getByText('Starts once the scoring guide is approved.', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('Loading the ranking…')).toHaveCount(0);
});

// AIV-P1-479 "aria-current marks only the tab I view", "No tab label is clipped at 1200 px" and locked tabs' axe check.
// mutation check: aria-current set on the job's Now tab as well as the viewed one -> the one-link count failed.
test('Scenario: The viewed tab alone is aria-current, and no label is clipped at 1200 px, in light and dark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior Product Designer');
  await page.goto(`/app/jobs/${id}/candidates`);
  // The locked Ranking page says why instead of spinning.
  await expect(page.getByText('Starts once the scoring guide is approved.', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('Loading the ranking…')).toHaveCount(0);
  await expect(stages(page).and(page.locator('[aria-current]'))).toHaveCount(1);
  await expect(stages(page).nth(3)).toHaveAttribute('aria-current', 'page');
  // The first tab is fully inside the bar's left edge, or the bar scrolls to it: its left edge is never cut off.
  const first = stages(page).nth(0);
  const bar = page.getByRole('navigation', { name: 'Stages of this job' }).locator('ol');
  const [tab, box] = await Promise.all([first.boundingBox(), bar.boundingBox()]);
  expect(tab && box && tab.x >= box.x - 1).toBe(true);
  await expectAccessibleInBothThemes(page);
});

// mutation check: aria-current set on every stage link -> this test failed (6 current links)
test('Scenario: The current stage is marked, and the stages are keyboard reachable', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior Product Designer');
  await expect(page).toHaveURL(`/app/jobs/${id}/rubric`);
  await expect(page.getByRole('link', { name: /^1\. Scoring guide/ })).toHaveAttribute('aria-current', 'page');
  await expect(stages(page).and(page.locator('[aria-current]'))).toHaveCount(1);
  await stages(page).first().focus();
  await page.keyboard.press('Tab');
  await expect(stages(page).nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(stages(page).nth(2)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/app/jobs/${id}/candidates`);
  await expect(page.getByRole('link', { name: /^4\. Ranking/ })).toHaveAttribute('aria-current', 'page');
});

test('Scenario: Unknown or other-workspace job', async ({ page, context }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await context.clearCookies({ name: '__Host-credalent-session' });
  // Alex runs "Demo Hiring Co", another workspace.
  await signIn(page, { email: 'alex@example.com' });
  const response = await page.goto(`/app/jobs/${id}/rubric`);
  expect(response?.status()).toBe(404);
  await expect(page.getByText('This job does not exist or you do not have access.')).toBeVisible();
  expect((await page.goto('/app/jobs/not-a-job/rubric'))?.status()).toBe(404);
  // An interviewer, who sees only granted jobs, is refused instead.
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'rami@example.com' });
  expect((await page.goto(`/app/jobs/${id}/rubric`))?.status()).toBe(403);
});

for (const theme of themes) {
  test(`axe passes on the job header (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openJob(page, 'Senior AI Engineer');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The title streams in after the heading; axe reads it (document-title), as in add-applicants.spec.ts.
    await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
    await expectAccessible(page);
  });
}

// AIV-P1-097: AP is the admin of "Demo". Confirming would change the shared seed, so this opens, checks and cancels;
// the change itself is proven against PostgreSQL in jobs.test.ts.
for (const theme of themes) {
  test(`Scenario: An admin opens "Change hiring owner" and nothing changes until they confirm (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: AP });
    await openJob(page, 'Senior AI Engineer');
    await page.getByRole('button', { name: 'Change hiring owner' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change hiring owner' });
    await expect(dialog.getByRole('button', { name: 'Confirm change' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Change hiring owner' })).toBeFocused();
  });
}

// AIV-P1-165 Scenario: Assigning a hiring owner does not nag a solo recruiter. A fresh workspace of its own, so the
// seed's stay as they are; the job is added through the contract (no drafting needed for the header). That assigning
// sends no email is apps/web/src/server/notifications.test.ts and rubricEmails.test.ts.
test('Scenario: Assigning a hiring owner does not nag a solo recruiter', async ({ page }) => {
  const solo = `solo.owner.${Date.now()}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(solo, `Solo owner ${Date.now()}`);
  const db = createDb(databaseUrl, { max: 1 });
  let jobId = '';
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const job = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) =>
      createJobs(workspaces, createAudit(db)).createJob(ctx, {
        title: 'Solo AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Solo AI Engineer, synthetic demo job.',
        hiringOwnerUserId: null,
        synthetic: true,
      }),
    );
    jobId = job.id;
    await signIn(page, { email: solo });
    await page.goto(`/app/jobs/${jobId}/description`);
    await expect(page.getByText(/Hiring owner: not assigned/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assign one' })).toHaveCount(0);

    const owner = await syntheticUser(db, `owner.${Date.now()}@example.com`);
    await withWorkspace(db, workspaceId, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${workspaceId}, ${owner}, 'hiring_owner', 'active')`),
    );
  } finally {
    await db.$client.end();
  }
  await page.reload();
  const assign = page.getByRole('button', { name: 'Assign one' });
  await expect(assign).toBeVisible();
  // An inline link under the meta line, not a full-width button.
  const header = await page.getByRole('heading', { level: 1, name: 'Solo AI Engineer' }).locator('..').boundingBox();
  expect((await assign.boundingBox())?.width ?? 0).toBeLessThan((header?.width ?? 0) / 2);
  await expectAccessible(page);
});

// AIV-P1-172 "Done steps are ticked" and "The current step looks the same on every job page" (its "Six cards share one
// height and alignment" became AIV-P1-255's one line per step, below). The tick is drawn by the circle and announced by the "Done" the link's text ends with.
test('Scenario: Done steps are ticked, announced as done', async ({ page }) => {
  await signIn(page, { email: AP });
  await openJob(page, 'Senior AI Engineer');
  const guide = stages(page).nth(0);
  await expect(guide).toHaveAccessibleName('1. Scoring guide Done');
  await expect(guide.locator('svg')).toHaveCount(1);
});

// AIV-P1-279 "A hiring owner sees the same stepper on a granted job": Head of Engineering owns Senior AI Engineer and
// is not granted Senior Product Manager, Payments (seed.ts).
// SAFETY: mutation check: setJobScope always 'all' and authorize() allowing every action -> this test failed (job title on the page)
test('Scenario: A hiring owner sees the same stepper on a granted job', async ({ page, context }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  // The states, not the counts, which other specs on this database may move between the two reads.
  const names = () =>
    stages(page)
      .locator('[data-state]')
      .evaluateAll((marks) => marks.map((m) => m.getAttribute('data-state')));
  const recruiterSees = await names();
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior Product Manager, Payments' }).click();
  await expect(page).toHaveURL(/\/app\/jobs\/[0-9a-f-]+\//);
  const ungranted = /\/app\/jobs\/([0-9a-f-]+)\//.exec(page.url())?.[1] ?? '';
  await context.clearCookies({ name: '__Host-credalent-session' });
  await signIn(page, { email: 'head.engineering@example.com', name: 'Head of Engineering' });
  await page.goto(`/app/jobs/${id}/candidates`);
  await expect(stages(page)).toHaveCount(7);
  expect(await names()).toEqual(recruiterSees);
  // AIV-P1-346: the 403 page never names the job she is not granted, in the page or the tab.
  const refused = await page.goto(`/app/jobs/${ungranted}/rubric`);
  expect(await page.locator('body').innerText()).not.toContain('Senior Product Manager');
  expect(await page.title()).not.toContain('Senior Product Manager');
  expect(refused?.status()).toBe(403);
  await expect(page.getByText('403', { exact: true })).toBeVisible();
});

// AIV-P1-255 / AIV-P1-337: the step bar keeps every step whole on one row and scrolls sideways inside itself, so a
// phone or 200% zoom never wraps it or widens the page. This job's counts grow with the other specs.
test('Scenario: Every step is one line, 48 px tall, and the bar scrolls at 200% zoom without overlap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/candidates`);
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  const rects = (target = stages(page)) =>
    target.evaluateAll((els) =>
      els.map((el) => {
        const { left, right, top, bottom, height } = el.getBoundingClientRect();
        // One line: the step's text is not broken, and nothing is cut off inside it.
        const whole = getComputedStyle(el).whiteSpace === 'nowrap' && el.scrollWidth <= el.clientWidth;
        return { left, right, top, bottom, height, whole };
      }),
    );
  const checkSteps = async () => {
    const steps = await rects();
    expect(steps).toHaveLength(7);
    for (const step of steps) expect(step).toMatchObject({ height: 48, whole: true });
    // No step overlaps another step or a button (the header's "Add CVs", "Edit job details", "Close job"…).
    // Within main: `next dev` floats its own badge over the page's corner.
    const others = (await rects(page.getByRole('main').getByRole('button'))).filter((b) => b.height > 0);
    for (const [i, a] of steps.entries())
      for (const b of [...steps.slice(i + 1), ...others])
        expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
    return new Set(steps.map((step) => step.top)).size;
  };
  expect(await checkSteps()).toBe(1);
  // 200% zoom of 1280 by 800: the same CSS pixels as a 640 by 400 window. Still one row; the bar itself scrolls.
  await page.setViewportSize({ width: 640, height: 400 });
  expect(await checkSteps()).toBe(1);
  const bar = page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('list');
  expect(await bar.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  // Nothing is cut off, and the page does not scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Scenario: The current step looks the same on every job page', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/candidates`);
  await expect(page.getByRole('button', { name: 'Add CVs' })).toBeVisible();
  // Every step carries its number (AIV-P1-337); the job description is no step.
  const pages: [string, RegExp][] = [
    ['rubric', /^1\. Scoring guide/],
    ['import', /^2\. Add CVs/],
    ['evidence', /^3\. Evidence/],
    ['candidates', /^4\. Ranking/],
    ['calibrate', /^5\. Calibrate/],
    ['interviews', /^6\. Interviews/],
    ['pack', /^7\. Decision/],
  ];
  const outline = async () =>
    stages(page)
      .and(page.locator('[aria-current="page"]'))
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return [style.borderTopColor, style.backgroundColor].join(' ');
      });
  let look = '';
  for (const [segment, name] of pages) {
    await page.goto(`/app/jobs/${id}/${segment}`);
    await expect(stages(page).and(page.locator('[aria-current="page"]'))).toHaveCount(1);
    await expect(stages(page).and(page.locator('[aria-current="page"]'))).toHaveText(name);
    look ||= await outline();
    expect(await outline()).toBe(look);
  }
  // A pack's own page is record-decisions.spec.ts, which has a pack of its own.
  // The keyboard reaches the steps in order.
  await stages(page).first().focus();
  for (let i = 1; i < 6; i++) {
    await page.keyboard.press('Tab');
    await expect(stages(page).nth(i)).toBeFocused();
  }
});

// AIV-P1-337 "Step bar on a phone": one row that scrolls sideways, the current step in view.
test('Scenario: Step bar on a phone scrolls on one row with the current step in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  await page.goto(`/app/jobs/${id}/pack`);
  const tops = await stages(page).evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await expect(stages(page).and(page.locator('[aria-current="page"]'))).toBeInViewport();
});

// AIV-P1-337 "Header actions stay put": "Add CVs" is the same size, style and height on every job page that has it.
test('Scenario: Add CVs is the same button on each job page', async ({ page }) => {
  await signIn(page, { email: AP });
  const id = await openJob(page, 'Senior AI Engineer');
  const seen: { w: number; h: number; y: number; bg: string }[] = [];
  for (const step of ['rubric', 'evidence', 'candidates', 'interviews', 'pack']) {
    await page.goto(`/app/jobs/${id}/${step}`);
    const add = page.getByRole('main').getByRole('button', { name: 'Add CVs' }).first();
    await expect(add).toBeVisible();
    const box = await add.boundingBox();
    const bg = await add.evaluate((el) => getComputedStyle(el).backgroundColor);
    seen.push({ w: box?.width ?? 0, h: box?.height ?? 0, y: box?.y ?? 0, bg });
  }
  expect(new Set(seen.map((s) => JSON.stringify(s))).size).toBe(1);
  // AIV-P1-453: an icon button, its words in a tooltip on keyboard focus; the Decision step names itself once.
  await page.getByRole('main').getByRole('button', { name: 'Add CVs' }).first().focus();
  await expect(page.getByRole('tooltip', { name: 'Add CVs' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Decision' })).toHaveCount(1);
});

// AIV-P1-358 / AIV-P1-337 "Step bar on a phone": one scrolling row, the current step in view, no animation.
for (const theme of themes) {
  test(`Scenario: The step bar is one scrolling row on a phone (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await signIn(page, { email: AP });
    const id = await openJob(page, 'Senior AI Engineer');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/app/jobs/${id}/pack`);
    const bar = page.getByRole('navigation', { name: 'Stages of this job' }).getByRole('list');
    const current = stages(page).and(page.locator('[aria-current]'));
    await expect(current).toHaveCount(1);
    // One row: every step shares the first step's top.
    const tops = await stages(page).evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    expect(await bar.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    // The last step is current on the Decision page, so the bar has moved along to it, instantly, once React has
    // hydrated (the server's HTML is visible before).
    await expect.poll(() => bar.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await expect(current).toBeInViewport({ ratio: 0.99 });
    await expect(current).toContainText('Decision');
    // 200 percent zoom (a 195 px wide window): nothing is cut off the page sideways.
    await page.setViewportSize({ width: 195, height: 400 });
    // Names what sticks out, so a failure says which element is too wide.
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        // Skip only what sits inside a scroll container (the step bar scrolls sideways on purpose); anything else that
        // sticks out widens the page, and is named here so a failure says which element.
        .filter((el) => {
          for (let p = el.parentElement; p; p = p.parentElement) {
            if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return false;
          }
          return el.getBoundingClientRect().right > window.innerWidth + 1;
        })
        .slice(0, 5)
        .map(
          (el) =>
            `${el.tagName} "${(el.textContent ?? '').slice(0, 40)}" right=${Math.round(el.getBoundingClientRect().right)}`,
        ),
    );
    expect(wide).toEqual([]);
    // The page itself does not scroll sideways; on failure, every element past the window's edge by any fraction of a
    // pixel, outside a scroll container, so the cause is named.
    const page200 = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      past: [...document.querySelectorAll('body *')]
        .filter((el) => {
          for (let p = el.parentElement; p; p = p.parentElement) {
            if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return false;
          }
          return el.getBoundingClientRect().right > window.innerWidth;
        })
        .slice(0, 10)
        .map(
          (el) =>
            `${el.tagName} .${String(el.className).slice(0, 50)} right=${el.getBoundingClientRect().right.toFixed(2)}`,
        ),
    }));
    expect(page200.overflow, page200.past.join('\n')).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });
}
