import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import type { Browser, Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P2-055, a step of J3: during a live Round 1 the interviewer reveals the guide's task, the candidate answers it on
// the signed link with no account, and the interviewer sees the answer and the time under the competency it probes.
// A workspace of its own: a Senior Product Manager, Payments job and Round 1 interviews in progress. Synthetic cast
// (personas.md).

const NAMES = ['Rana Khoury', 'Huda Al Mansoori', 'Sara Al Qahtani'] as const;
type Name = (typeof NAMES)[number];
const SCENARIO =
  'Declines rose 4 points last week on one issuer. With made-up numbers, say what you would check first.';
const ANSWER = "select decline_code, count(*) from auths where issuer = 'synthetic' group by 1";
const LINK = /\/t\/[A-Za-z0-9_-]{43}$/;

let creator: string;
let creatorUserId: string;
let workspaceId: string;
const interviewIds = new Map<Name, string>();
const id = (name: Name) => interviewIds.get(name) ?? '';

/** Runs `query` in the spec's workspace, as the app role (row-level security applies). */
async function rows<R extends Record<string, unknown>>(query: SQL) {
  const pool = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(pool, createAudit(pool));
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async ({ tx }) => [
      ...(await tx.execute<R>(query)),
    ]);
  } finally {
    await pool.$client.end();
  }
}
const attempts = (name: Name) =>
  rows<{ status: string; ai_policy: string; answer: string }>(
    sql`select status, ai_policy, answer from interviews.live_task_attempt where interview_id = ${id(name)}`,
  );

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+live-task-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Live task ${stamp}`));
  let jobId: string | undefined;
  for (const candidate of NAMES) {
    const made = await jobWithInterview(
      { workspaceId, creatorUserId },
      { title: 'Senior Product Manager, Payments', candidate, jobId },
    );
    jobId = made.jobId;
    interviewIds.set(candidate, made.interviewId);
  }
  // Each Round 1 tests Debugging, is in progress, and its guide holds a live task on it (as the worker stores it).
  for (const name of NAMES)
    await rows(sql`with debugging as (
        select c.id from jobs.competency c join jobs.rubric_version v on v.id = c.rubric_version_id
        join interviews.interview i on i.rubric_version_id = v.id where i.id = ${id(name)} and c.name = 'Debugging')
      update interviews.interview set status = 'in_progress', competency_ids = array[(select id from debugging)]
      where id = ${id(name)}`);
  for (const name of NAMES)
    await rows(sql`insert into interviews.guides (interview_id, workspace_id, status, gaps, prompt_version, created_at)
      select i.id, i.workspace_id, 'ready', jsonb_build_array(jsonb_build_object(
        'competencyId', i.competency_ids[1], 'description', 'How you find a fault.', 'questions', '[]'::jsonb,
        'liveTask', jsonb_build_object('scenario', ${SCENARIO}::text, 'minutes', 10, 'aiPolicy', 'allowed_with_disclosure',
          'citations', jsonb_build_array(jsonb_build_object('itemId', null, 'quote', 'Fixed the retry storm'))),
        'probe', null)), 'interviews.generateGuide@e2e', now()
      from interviews.interview i where i.id = ${id(name)}`);
});

// The panel asks every 5 seconds and the page saves every 15: each scenario waits on both.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

/** Opens the scorecard, previews the guide's task, and reveals it with `policy`: the link the panel shows. */
async function reveal(page: Page, name: Name, policy: string) {
  await page.goto(`/app/interviews/${id(name)}`);
  const panel = page.getByRole('region', { name: 'Live task' });
  const button = panel.getByRole('button', { name: /^Reveal task\s?: Debugging$/ });
  await hydrated(button);
  // Keyboard: the button takes Enter.
  await button.focus();
  await page.keyboard.press('Enter');
  const card = panel.getByRole('region', { name: 'What the candidate will see' });
  await expect(card).toContainText(SCENARIO);
  await expect(card.getByText('Nothing is sent until you choose Reveal and copy link.')).toBeVisible();
  // The preview stores nothing.
  expect(await attempts(name)).toEqual([]);
  await card.getByLabel('Task title').fill('Fix the decline mix');
  // Keyboard: a radio of the segmented group takes Space.
  const choice = card.getByRole('radio', { name: policy });
  await choice.focus();
  await page.keyboard.press('Space');
  await expect(choice).toBeChecked();
  await card.getByRole('button', { name: 'Reveal and copy link' }).focus();
  await page.keyboard.press('Enter');
  const field = panel.getByLabel('Task link to paste into the call’s chat');
  await expect(field).toHaveValue(LINK);
  const path = new URL(await field.inputValue()).pathname;
  // The link carries a token and nothing else.
  for (const part of [id(name), workspaceId, 'rana', 'khoury']) expect(path.toLowerCase()).not.toContain(part);
  return { panel, path };
}

/** The candidate, with no session, from the pasted link. */
async function candidatePage(browser: Browser, baseURL: string | undefined, theme: string) {
  const context = await browser.newContext({ ...(baseURL && { baseURL }) });
  await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
  const page = await context.newPage();
  // Nothing is asked of the camera, microphone or screen.
  await page.addInitScript(() => {
    const asked: string[] = [];
    (window as unknown as { asked: string[] }).asked = asked;
    const media = navigator.mediaDevices;
    if (media)
      for (const method of ['getUserMedia', 'getDisplayMedia'] as const) {
        const original = media[method]?.bind(media);
        if (original) media[method] = (...args: Parameters<typeof original>) => (asked.push(method), original(...args));
      }
  });
  return { context, page };
}

for (const [i, theme] of themes.entries())
  test(`Scenario: Reveal, answer on the signed link, and the interviewer sees the answer and the time (${theme})`, async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    const name: Name = i === 0 ? 'Rana Khoury' : 'Huda Al Mansoori';
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signIn(page, { email: creator });
    const { panel, path } = await reveal(page, name, 'AI use: not allowed for this task.');
    await expect(panel.getByText('Link copied. Paste it into the call’s chat.')).toBeVisible();
    expect(await attempts(name)).toEqual([{ status: 'revealed', ai_policy: 'not_allowed', answer: '' }]);
    await expect(panel.getByText('Not opened yet')).toBeVisible();
    await expectAccessible(page);

    const theirs = await candidatePage(browser, baseURL, theme);
    try {
      const task = theirs.page;
      const response = await task.goto(path);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['cache-control'] ?? '').toMatch(/no-store|no-cache|private/);
      // The server's page holds no scenario: the task shows once the page's script has started its clock.
      expect(await response?.text()).not.toContain(SCENARIO.slice(0, 30));
      await expect(task.getByRole('heading', { level: 1, name: 'Fix the decline mix' })).toBeVisible();
      await expect(task.getByText(SCENARIO)).toBeVisible();
      await expect(task.getByText('AI use: not allowed for this task.')).toBeVisible();
      await expect(task.getByText('Suggested time: 10 minutes')).toBeVisible();
      // Not asked to sign in, and nobody is named; no AI-use question on a not-allowed task.
      await expect(task.locator('body')).not.toContainText(/Rana|Khoury|Huda|Sign in/);
      await expect(task.getByLabel('Which AI did you use, and for what?')).toHaveCount(0);
      await expect(task.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(task.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
      await expectAccessible(task);
      const box = task.getByLabel('Your answer');
      await hydrated(box);
      // The panel follows: opened by the page's script.
      await expect(panel.getByText(/^Open · \d+ min in/)).toBeVisible({ timeout: 15_000 });

      // Switching tabs, leaving the window or pasting sends nothing of it: every request the page makes carries the
      // answer fields only (the 15-second save may land meanwhile, so the bodies are checked, not their count).
      const bodies: string[] = [];
      task.on('request', (request) => request.method() === 'POST' && bodies.push(request.postData() ?? ''));
      await task.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await box.focus();
      await task.keyboard.insertText('pasted words');
      await box.dispatchEvent('paste');
      await task.waitForTimeout(2_000);
      for (const body of bodies)
        expect(body).not.toMatch(/"(?:focus|blur|visib|hidden|paste|clipboard|keystroke|key|tab)\w*"\s*:/i);

      // Keyboard: the format is a radio group; arrows choose "Code", Tab reaches the box, then Submit.
      const text = task.getByRole('radio', { name: 'Text' });
      await text.focus();
      await task.keyboard.press('ArrowRight');
      await expect(task.getByRole('radio', { name: 'Code' })).toBeChecked();
      await box.fill(ANSWER);
      await task.getByRole('button', { name: 'Submit answer' }).focus();
      await task.keyboard.press('Enter');
      await expect(task.getByText('Your answer has been sent to your interviewer.')).toBeVisible();
      expect(await task.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual([]);
      expect(await attempts(name)).toEqual([{ status: 'submitted', ai_policy: 'not_allowed', answer: ANSWER }]);

      // The link no longer opens: the same page as any closed link.
      const again = await task.goto(path);
      expect(again?.status()).toBe(404);
      await expect(
        task.getByText('This task link is no longer open. Ask your interviewer for a new one.'),
      ).toBeVisible();
      await expect(task.locator('body')).not.toContainText(/Fix the decline mix|Payments/);
      await expectAccessible(task);
    } finally {
      await theirs.context.close();
    }

    // The interviewer's panel, which asks every 5 seconds: the answer and the time, under the competency it probes.
    await expect(panel.getByText(/^Answered in \d+ min \d+ s$/)).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText(ANSWER)).toBeVisible();
    await expect(panel.getByText('Rate it under Debugging. The answer changes no score by itself.')).toBeVisible();
    // No AI-detector verdict, and nothing scored.
    await expect(page.locator('body')).not.toContainText(/AI-generated|AI detect|likely AI/i);
    expect(await rows(sql`select 1 from assessment.result`)).toEqual([]);
    await expectAccessible(page);
  });

test('Scenario: Extra time on request', async ({ page, browser, baseURL }) => {
  const name: Name = 'Sara Al Qahtani';
  await signIn(page, { email: creator });
  const { panel, path } = await reveal(page, name, 'AI use: allowed. Tell us what you used it for.');
  const theirs = await candidatePage(browser, baseURL, 'light');
  try {
    const task = theirs.page;
    await task.goto(path);
    const timer = task.getByRole('timer');
    await expect(timer).toHaveText(/^(9|10):\d\d$/);
    await expect(task.getByText('Optional. Telling us is never held against you.')).toBeVisible();
    const ask = task.getByRole('button', { name: 'Ask for more time' });
    await hydrated(ask);
    await ask.click();
    await expect(task.getByText('Your interviewer has been asked for more time.')).toBeVisible();
    await expect(panel.getByText('The candidate asked for more time')).toBeVisible({ timeout: 15_000 });
    await panel.getByRole('button', { name: 'Give 10 more minutes' }).click();
    await expect(panel.getByText('The candidate asked for more time')).toHaveCount(0);
    // The page learns it with its next save (every 15 seconds): her time left grows by 10 minutes.
    await expect(timer).toHaveText(/^(19|20):\d\d$/, { timeout: 20_000 });
    await expect(task.getByText('Includes 10 minutes of extra time')).toBeVisible();
    await task.getByLabel('Your answer').fill('Check the issuer’s decline codes first.');
    await task.getByLabel('Which AI did you use, and for what?').fill('None.');
    await task.getByRole('button', { name: 'Submit answer' }).click();
    await expect(task.getByText('Your answer has been sent to your interviewer.')).toBeVisible();
  } finally {
    await theirs.context.close();
  }
  await expect(panel.getByText(/Answered in \d+ min \d+ s · includes 10 minutes of extra time/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(panel.getByText('None.')).toBeVisible();
});
