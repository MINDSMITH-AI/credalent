import { createHash } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import type { Browser, Locator, Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P2-102, a step of J3: during a live Round 1 the interviewer sends the guide's task from the live page and it opens
// on the candidate's interview page, which the candidate keeps open beside the call. The candidate answers there; the
// interviewer sees the answer and the time. A workspace of its own: a Senior Product Manager, Payments job and Round 1
// interviews in progress. Synthetic cast (personas.md).

const NAMES = ['Daniel Novak', 'Huda Al Mansoori'] as const;
type Name = (typeof NAMES)[number];
const SCENARIO =
  'Declines rose 4 points last week on one issuer. With made-up numbers, say what you would check first.';
const OPTIONS = 'Check the issuer mix first\nRetrain the model\nWait a week';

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
  rows<{ status: string; sent_to_page: boolean }>(
    sql`select status, sent_to_page from interviews.live_task_attempt where interview_id = ${id(name)}`,
  );

/** The candidate's interview page link, as the invitation carries it: its token is the only credential. */
async function pageLink(name: Name) {
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '').slice(0, 43);
  await rows(sql`insert into interviews.candidate_links
    (id, workspace_id, interview_id, application_id, round, token_hash, created_at, expires_at)
    select gen_random_uuid(), workspace_id, id, application_id, round,
      ${createHash('sha256').update(token).digest('hex')}, now(), now() + interval '1 day'
    from interviews.interview where id = ${id(name)}`);
  return `/i/${token}`;
}

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+live-challenge-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Live challenge ${stamp}`));
  let jobId: string | undefined;
  for (const candidate of NAMES) {
    const made = await jobWithInterview(
      { workspaceId, creatorUserId },
      { title: 'Senior Product Manager, Payments', candidate, jobId },
    );
    jobId = made.jobId;
    interviewIds.set(candidate, made.interviewId);
  }
  for (const name of NAMES)
    await rows(sql`with debugging as (
        select c.id from jobs.competency c join jobs.rubric_version v on v.id = c.rubric_version_id
        join interviews.interview i on i.rubric_version_id = v.id where i.id = ${id(name)} and c.name = 'Debugging')
      update interviews.interview set status = 'in_progress', scheduled_at = now() - interval '5 minutes', competency_ids = array[(select id from debugging)]
      where id = ${id(name)}`);
  // A task goes to the page only on a yes to live tasks; a spec that needs another answer inserts a newer one.
  for (const name of NAMES)
    await rows(sql`insert into interviews.candidate_consents
      (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
      values (gen_random_uuid(), ${workspaceId}, ${id(name)}, true, true, false, 'interview-consent@1', now() - interval '1 hour')`);
  for (const name of NAMES)
    await rows(sql`insert into interviews.guides (interview_id, workspace_id, status, gaps, prompt_version, created_at)
      select i.id, i.workspace_id, 'ready', jsonb_build_array(jsonb_build_object(
        'competencyId', i.competency_ids[1], 'description', 'How you find a fault.', 'questions', '[]'::jsonb,
        'liveTask', jsonb_build_object('scenario', ${SCENARIO}::text, 'minutes', 10, 'aiPolicy', 'not_allowed',
          'citations', jsonb_build_array(jsonb_build_object('itemId', null, 'quote', 'Fixed the retry storm'))),
        'probe', null)), 'interviews.generateGuide@e2e', now()
      from interviews.interview i where i.id = ${id(name)}`);
});

// The page asks every 5 seconds and the panel follows every 5: each scenario waits on both.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

/** The candidate, with no session, on their interview page; its first ask has landed, so the page counts as open. */
async function candidateOnPage(browser: Browser, baseURL: string | undefined, path: string) {
  const context = await browser.newContext({ ...(baseURL && { baseURL }) });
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
  const asked = page.waitForResponse((response) => response.request().method() === 'POST', { timeout: 20_000 });
  await page.goto(path);
  await asked;
  return { context, page };
}

/** On the live page: previews the guide's task, with the options of a warm-up or other minutes if given. */
async function preview(page: Page, name: Name, over: { options?: string; minutes?: string } = {}) {
  await page.goto(`/app/interviews/${id(name)}/live`);
  const panel = page.getByRole('region', { name: 'Live challenges' });
  const button = panel.getByRole('button', { name: /^Preview task\s?: Debugging$/ });
  await hydrated(button);
  await button.focus();
  await page.keyboard.press('Enter');
  const card = panel.getByRole('region', { name: 'What the candidate will see' });
  await expect(card).toContainText(SCENARIO);
  if (over.minutes) await card.getByLabel('Suggested time (minutes)').fill(over.minutes);
  if (over.options) await card.getByLabel('Multiple-choice warm-up (optional)').fill(over.options);
  return { panel, card, send: card.getByRole('button', { name: 'Send to candidate' }) };
}

const answerFrom = async (task: Page, text: string) => {
  const box: Locator = task.getByLabel('Your answer', { exact: true });
  await hydrated(box);
  await box.fill(text);
  await task.getByRole('button', { name: 'Submit answer' }).click();
  await expect(task.getByText('Your answer has been sent to your interviewer.')).toBeVisible();
};

test('Scenario: Send a task after a preview; it opens on the candidate’s interview page', async ({
  page,
  browser,
  baseURL,
}) => {
  const name: Name = 'Daniel Novak';
  await signIn(page, { email: creator });
  const first = await preview(page, name);
  // The preview stores nothing. Nobody has opened the page yet: the send is refused in words and stores nothing.
  expect(await attempts(name)).toEqual([]);
  await first.send.focus();
  await page.keyboard.press('Enter');
  await expect(first.card.getByText('Send a task once the candidate has opened their interview page.')).toBeVisible();
  expect(await attempts(name)).toEqual([]);

  const path = await pageLink(name);
  const theirs = await candidateOnPage(browser, baseURL, path);
  try {
    const task = theirs.page;
    await expect(task.getByRole('heading', { level: 2, name: 'Your interviewer sent a task' })).toHaveCount(0);
    await first.send.click();
    await expect(first.panel.getByText(/Sent to the candidate/)).toBeVisible();
    expect((await attempts(name)).map((a) => a.sent_to_page)).toEqual([true]);
    // Within 5 seconds of the page's next ask; no link was copied and the page's URL did not change.
    await expect(task.getByRole('heading', { level: 2, name: 'Your interviewer sent a task' })).toBeVisible({
      timeout: 15_000,
    });
    expect(new URL(task.url()).pathname).toBe(path);
    await expect(task.getByText(SCENARIO)).toBeVisible();
    await expect(task.getByText('Suggested time: 10 minutes')).toBeVisible();
    await expect(first.panel.getByText(/^Open · \d+ min in/)).toBeVisible({ timeout: 15_000 });
    // Light and dark, axe clean, with the task open beside the guidelines.
    for (const theme of themes) {
      await task.emulateMedia({ colorScheme: theme });
      await expectAccessible(task);
    }
    await task.emulateMedia({ colorScheme: 'light' });
    await answerFrom(task, 'Check the issuer’s decline codes first.');
    expect(await task.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual([]);
  } finally {
    await theirs.context.close();
  }
  await expect(first.panel.getByText(/^Answered in \d+ min \d+ s$/)).toBeVisible({ timeout: 15_000 });
  await expect(first.panel.getByText('Check the issuer’s decline codes first.')).toBeVisible();
  // Nothing was scored by the answer.
  expect(await rows(sql`select 1 from assessment.result`)).toEqual([]);
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
});

test('Scenario: Extra time is honoured, and multiple choice is a warm-up only', async ({ page, browser, baseURL }) => {
  const name: Name = 'Huda Al Mansoori';
  await rows(sql`insert into interviews.candidate_consents
    (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
    values (gen_random_uuid(), ${workspaceId}, ${id(name)}, true, true, true, 'interview-consent@1', now())`);
  await signIn(page, { email: creator });
  const path = await pageLink(name);
  const theirs = await candidateOnPage(browser, baseURL, path);
  try {
    const task = theirs.page;
    // A warm-up first is refused: it is never a competency's only task.
    const warm = await preview(page, name, { options: OPTIONS });
    await warm.send.click();
    await expect(
      warm.card.getByText('Send a written task on this competency first. A warm-up is never its only task.'),
    ).toBeVisible();
    expect(await attempts(name)).toEqual([]);

    // A written task: 15 minutes suggested, 8 more agreed (50 %, rounded up), without the candidate asking again.
    const written = await preview(page, name, { minutes: '15' });
    await written.send.click();
    await expect(task.getByText('Suggested time: 23 minutes (includes extra time)')).toBeVisible({ timeout: 15_000 });
    await answerFrom(task, 'Check the issuer’s decline codes first.');
    await expect(written.panel.getByText(/^Answered in \d+ min \d+ s · includes 8 minutes of extra time$/)).toBeVisible(
      { timeout: 15_000 },
    );

    // Now the warm-up: options as radios, no answer box, and "not counted" on the interviewer's panel.
    const second = await preview(page, name, { options: OPTIONS });
    await second.send.click();
    const radio = task.getByRole('radio', { name: 'Check the issuer mix first' });
    await expect(radio).toBeVisible({ timeout: 15_000 });
    await expect(task.getByLabel('Your answer', { exact: true })).toHaveCount(0);
    await expect(task.getByText('A warm-up question. It is not counted in your assessment.')).toBeVisible();
    await radio.focus();
    await task.keyboard.press('Space');
    await expect(radio).toBeChecked();
    await task.getByRole('button', { name: 'Submit answer' }).click();
    await expect(task.getByText('Your answer has been sent to your interviewer.')).toBeVisible();
    await expect(second.panel.getByText('Warm-up · not counted')).toBeVisible({ timeout: 15_000 });
    await expect(second.panel.getByText('Check the issuer mix first')).toBeVisible();
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme });
      await expectAccessible(page);
    }
  } finally {
    await theirs.context.close();
  }
});
