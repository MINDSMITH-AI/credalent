import { createDecipheriv, hkdfSync } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import type { Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-199, a step of J3: the invitation carries a signed link to the candidate's interview page, where the time, the
// guidelines and, once they are ticked, the call's link are, with no account. A workspace of its own: a Senior AI
// Engineer job and Round 1 interviews. Synthetic cast (personas.md).

const NAMES = [
  'Daniel Novak',
  'Huda Al Mansoori',
  'Sara Al Qahtani',
  'Arjun Menon',
  'Priya Nair',
  'Omar Al Suwaidi',
  'Meera Pillai',
] as const;
type Name = (typeof NAMES)[number];
const TEAMS = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
const SIGNATURE = /teams\.microsoft|meet\.google|zoom\.us/;

let creator: string;
let creatorUserId: string;
let workspaceId: string;
const interviewIds = new Map<string, string>();

/** Next week's day at `hour` in Dubai (UTC+4, no daylight saving). */
const at = (day: number, hour: number) => {
  const date = new Date(Date.now() + (6 + day) * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${date}T${String(hour - 4).padStart(2, '0')}:00:00.000Z`);
};

type Ctx = Parameters<Parameters<ReturnType<typeof createWorkspaces>['withWorkspace']>[2]>[0];
const unwired = async (): Promise<never> => {
  throw new Error('not wired in this spec');
};
/** Runs `work` as the recruiter. */
async function asRecruiter<T>(
  work: (ctx: Ctx, interviews: ReturnType<typeof createInterviews>) => Promise<T>,
): Promise<T> {
  const pool = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(pool);
    const workspaces = createWorkspaces(pool, audit);
    const interviews = createInterviews(
      workspaces,
      createJobs(workspaces, audit),
      createApprovedRubricReads().approvedRubric,
      findApplication,
      undefined,
      {
        latestAssessment: unwired,
        previewScoreChange: unwired,
        applyScoreChange: unwired,
        recordSummaryEvidence: unwired,
        auditMeetingLink: async () => {},
        auditRescheduled: async () => {},
      },
    );
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) => work(ctx, interviews));
  } finally {
    await pool.$client.end();
  }
}

/** Rows of the spec's workspace, as the app role (row-level security applies). */
const rows = <R extends Record<string, unknown>>(query: SQL) =>
  asRecruiter(async ({ tx }) => [...(await tx.execute<R>(query))]);
const id = (name: Name) => interviewIds.get(name) ?? '';

/** An email's plain text, opened with the e2e server's key as modules/notifications/src/infrastructure/seal.ts seals it. */
function textOf(sealed: string): string {
  const [, iv = '', tag = '', body = ''] = sealed.split('.');
  const key = Buffer.from(
    hkdfSync('sha256', Buffer.from('e2e-only-not-a-secret-e2e-only!!'), '', 'aivera notifications seal v1', 32),
  );
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const json = Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
  return (JSON.parse(json) as { text: string }).text;
}
const invitations = () =>
  rows<{ sealed: string }>(sql`select sealed from notifications.message where template = 'interview-invitation'`);

/** Books `name` at `time`, with the Teams link unless `meeting` is false, and returns the page link a invitation carries. */
const book = (name: Name, time: Date, meeting = true) =>
  asRecruiter(async (ctx, interviews) => {
    const booked = await interviews.scheduleInterview(ctx, {
      interviewId: id(name),
      scheduledAt: time,
      interviewerUserId: creatorUserId,
      ...(meeting && { meetingUrl: TEAMS }),
    });
    if (booked.status !== 'scheduled') throw new Error(`${name} was not booked: ${booked.status}`);
    return `/i/${(await interviews.issueCandidateLink(ctx, id(name))).token}`;
  });

const guidelinesRead = async (name: Name) =>
  (
    await rows<{ n: number }>(sql`select count(*)::int as n from audit.entry
      where subject_id = ${id(name)} and action = 'interview.guidelines_read' and actor_type = 'candidate'`)
  )[0]?.n;

/** The browser asks for no camera, microphone or screen, and keeps nothing: the page stores nothing and tracks nothing. */
async function watchNothingMeasured(page: Page) {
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
}
const nothingMeasured = (page: Page) =>
  page.evaluate(() => ({
    asked: (window as unknown as { asked: string[] }).asked,
    storage: [localStorage.length, sessionStorage.length],
    cookie: document.cookie,
  }));

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+interview-join-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Interview join ${stamp}`));
  let jobId: string | undefined;
  for (const candidate of NAMES) {
    const made = await jobWithInterview(
      { workspaceId, creatorUserId },
      {
        title: 'Senior AI Engineer',
        candidate,
        jobId,
        email: `${candidate.toLowerCase().replaceAll(' ', '.')}+${stamp}@example.com`,
      },
    );
    jobId = made.jobId;
    interviewIds.set(candidate, made.interviewId);
  }
});

test.describe.configure({ mode: 'serial' });

test('Scenario: The invitation carries the interview page link, and the candidate opens the call from it', async ({
  page,
  browser,
  baseURL,
}) => {
  await asRecruiter((ctx, interviews) => interviews.setMeetingLink(ctx, id('Daniel Novak'), TEAMS));
  await signIn(page, { email: creator });
  await page.goto('/app/interviews?show=list');
  await expect(() => page.getByRole('button', { name: 'Schedule Daniel Novak' }).click({ timeout: 1000 })).toPass();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(at(0, 14).toISOString().slice(0, 10));
  await dialog.getByLabel('Time (Asia/Dubai)').fill('14:00');
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  const card = dialog.getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
  await expect(card).toContainText('Open your interview page');
  await expect(card).toContainText(
    'Your interview is a Microsoft Teams call. You can join from your browser. No Teams account is needed.',
  );
  await expect(card).not.toContainText('teams.microsoft.com');
  // Drafted, not sent.
  expect(await invitations()).toEqual([]);
  await card.getByRole('button', { name: 'Send invitation' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sent. The candidate has the invitation, and replies come to you.')).toBeVisible();

  const [email, ...more] = await invitations();
  expect(more).toEqual([]);
  const text = textOf(email?.sealed ?? '');
  expect(text).toContain('Open your interview page:');
  expect(text).not.toMatch(SIGNATURE);
  const path = /\/i\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/.exec(text)?.[0] ?? '';
  expect(path).not.toBe('');
  // The link carries a token and nothing else.
  expect(path).not.toContain(id('Daniel Novak'));
  expect(path).not.toMatch(/daniel|novak|example\.com/i);

  // The candidate, with no session, from the email's link.
  const candidate = await browser.newContext({ ...(baseURL && { baseURL }) });
  try {
    const theirs = await candidate.newPage();
    await watchNothingMeasured(theirs);
    const response = await theirs.goto(path);
    await expect(theirs.getByRole('heading', { level: 1, name: 'Your interview' })).toBeVisible();
    await expect(theirs.getByText('Round 1 for Senior AI Engineer.')).toBeVisible();
    await expect(theirs.getByText('14:00 Gulf time')).toBeVisible();
    await expect(theirs.getByRole('heading', { name: 'Before you join' })).toBeVisible();
    await expect(theirs.locator('body')).not.toContainText('Daniel');
    await expect(theirs.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(theirs.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    expect(response?.headers()['cache-control'] ?? '').toMatch(/no-store|no-cache|private/);
    // SAFETY: the server's answer to the open link holds no meeting link until the guidelines are ticked.
    expect(await response?.text()).not.toMatch(SIGNATURE);
    await expect(theirs.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
    const tick = theirs.getByRole('checkbox', { name: 'I have read the guidelines' });
    await hydrated(tick);
    await tick.check();
    const join = theirs.getByRole('link', { name: 'Join the call in Teams' });
    await expect(join).toBeVisible();
    await expect(join).toHaveAttribute('href', TEAMS);
    await expect(join).toHaveAttribute('target', '_blank');
    await expect(join).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(
      theirs.getByText(
        'The call opens in its own window. Keep this page open beside it: your interviewer may send you a short task here.',
      ),
    ).toBeVisible();
    expect(await guidelinesRead('Daniel Novak')).toBe(1);
    expect(await nothingMeasured(theirs)).toEqual({ asked: [], storage: [0, 0], cookie: '' });
  } finally {
    await candidate.close();
  }
});

for (const [i, theme] of themes.entries())
  test(`Scenario: The guidelines come before the call: by keyboard, kept on reload, axe clean (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    const name: Name = i === 0 ? 'Huda Al Mansoori' : 'Sara Al Qahtani';
    await page.goto(await book(name, at(1 + i, 10)));
    await expect(page.getByRole('heading', { name: 'Before you join' })).toBeVisible();
    await expect(page.getByText('If you can, keep your camera on with your face visible.')).toBeVisible();
    await expect(page.getByText('Please do not record the interview.')).toBeVisible();
    await expectAccessible(page);
    await expect(page.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
    const tick = page.getByRole('checkbox', { name: 'I have read the guidelines' });
    await hydrated(tick);
    // Keyboard: Tab from the top reaches the box, Space ticks it, and the call's link is reached after the consent questions.
    for (let n = 0; n < 5 && !(await tick.evaluate((el) => el === document.activeElement)); n++)
      await page.keyboard.press('Tab');
    await expect(tick).toBeFocused();
    await page.keyboard.press('Space');
    const join = page.getByRole('link', { name: 'Join the call in Teams' });
    await expect(join).toBeVisible();
    await expect(tick).toBeChecked();
    // Focus stays on the box through the tick, so Tab goes on to the next control: the consent questions (AIV-P1-200)
    // sit between the guidelines and the call's link, so the link is reached after them (two radio groups, extra time, Save).
    await expect(tick).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', { name: 'No, notes only' })).toBeFocused();
    for (let n = 0; n < 4; n++) await page.keyboard.press('Tab');
    await expect(join).toBeFocused();
    await expectAccessible(page);
    expect(await guidelinesRead(name)).toBe(1);
    // Kept: a reload shows the tick and the call's link at once, and asks nothing again.
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'I have read the guidelines' })).toBeChecked();
    await expect(page.getByRole('link', { name: 'Join the call in Teams' })).toBeVisible();
    await expectAccessible(page);
    expect(await guidelinesRead(name)).toBe(1);
  });

test('Scenario: On a phone and at 200% zoom the page holds together, with touch-sized actions', async ({
  browser,
  baseURL,
}) => {
  const path = await book('Priya Nair', at(3, 15));
  const phone = await browser.newContext({
    ...(baseURL && { baseURL }),
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const theirs = await phone.newPage();
    await theirs.goto(path);
    const tick = theirs.getByRole('checkbox', { name: 'I have read the guidelines' });
    await hydrated(tick);
    await expectAccessible(theirs);
    await tick.check();
    const join = theirs.getByRole('link', { name: 'Join the call in Teams' });
    await expect(join).toBeVisible();
    for (const target of [theirs.locator('label').filter({ has: tick }), join])
      expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    // No sideways scrolling at 390 px.
    expect(await theirs.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 200% zoom of 1280 by 800: the same CSS pixels as a 640 by 400 window.
    await theirs.setViewportSize({ width: 640, height: 400 });
    await expect(join).toBeVisible();
    expect(await theirs.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectAccessible(theirs);
  } finally {
    await phone.close();
  }
});

test('Scenario: No meeting link yet: the page says so, with no join action even after the tick', async ({ page }) => {
  await page.goto(await book('Arjun Menon', at(2, 9), false));
  await expect(page.getByText('Your interviewer will send the call details.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
  const tick = page.getByRole('checkbox', { name: 'I have read the guidelines' });
  await hydrated(tick);
  await tick.check();
  await expect(tick).toBeChecked();
  await expect(page.getByRole('link', { name: /Join the call/ })).toHaveCount(0);
  await expect(page.getByText('Your interviewer will send the call details.')).toBeVisible();
  await expectAccessible(page);
});

// Moved once: the old link, with the meeting link it led to, closes with the old time.
let movedLink: Promise<string> | undefined;
const rescheduledLink = () =>
  (movedLink ??= (async () => {
    const old = await book('Omar Al Suwaidi', at(4, 11));
    const moved = await asRecruiter((ctx, interviews) =>
      interviews.rescheduleInterview(ctx, {
        interviewId: id('Omar Al Suwaidi'),
        from: at(4, 11),
        scheduledAt: at(4, 13),
      }),
    );
    expect(moved).toEqual({ status: 'scheduled' });
    return old;
  })());

for (const theme of themes)
  test(`Scenario Outline: A link that is no longer open reveals nothing: unknown and rescheduled (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    const closed = 'Ask the person who sent it for a new link.';
    const old = await rescheduledLink();
    const shown: string[] = [];
    for (const path of [old, `/i/${'a'.repeat(43)}`, '/i/not-a-token']) {
      await page.goto(path);
      await expect(page.getByText(closed)).toBeVisible();
      shown.push(await page.locator('body').innerText());
      await expect(page.locator('body')).not.toContainText('Senior AI Engineer');
      await expect(page.locator('body')).not.toContainText('Omar');
      expect(await page.content()).not.toMatch(SIGNATURE);
    }
    // Every closed state answers the same words.
    expect(new Set(shown).size).toBe(1);
    await expectAccessible(page);
  });

// SAFETY: mutation check: dropped the access strings from the (portal) layout's messages -> this test failed (no closed page mid-visit)
test('Scenario: A link closes with its interview once its scorecard is submitted', async ({ page }) => {
  const path = await book('Meera Pillai', at(5, 9));
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Before you join' })).toBeVisible();
  const tick = page.getByRole('checkbox', { name: 'I have read the guidelines' });
  await hydrated(tick);
  await rows(sql`update interviews.interview set status = 'completed' where id = ${id('Meera Pillai')}`);
  // Closed mid-visit: the tick finds it closed, and the page says only what the 404 says, from the portal's own
  // strings (AIV-P1-346).
  await tick.click();
  await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
  await expect(page.getByText('Ask the person who sent it for a new link.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Senior AI Engineer');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Senior AI Engineer');
});
